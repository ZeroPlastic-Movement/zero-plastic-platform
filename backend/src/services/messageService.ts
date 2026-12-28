import { ClubMessage, MessageAudience, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { COORDINATOR_ACCESS, PortalAccess, requireManagedClub } from './portalAccess';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { everyoneReach, listForEveryone, notifyClubLeaders, notifyPortalUsers, notifyVolunteers, pushToEveryone } from './notificationService';
import { ACTIVE_WITHOUT_CLUB, WITHOUT_CLUB } from './noClub';
import { NATIONAL_ORGANISER } from './projectAccess';

// Chapter messages (requirement from the product owner, 20 Dec 2026):
// - A chapter's leaders message their own Volunteers only: everyone in the chapter, or those
//   going to one of the chapter's projects. Never another chapter.
// - In-app messages go out at once. Push messages wait for the chapter's coordinator or advisor
//   (appointed by the super admin), then go to everyone in the audience.
// - Chapters with neither: their push messages go to the super admin to approve.
// - Independent Volunteers (28 Dec 2026): the head office messages everyone who takes part without a club, or
//   those of them going to one project. `clubId` null with `withoutClub`; no approval, the sender is the head office.
// - Super admins (only) can also message every Volunteer at once (25 Dec 2026): see the end of this file.

export interface MessageInput {
  title: string;
  body: string;
  audience: MessageAudience;
  projectId?: string | null;
  push: boolean;
}

function requireSender(access: PortalAccess, clubId: string) {
  if (!access.clubIds.includes(clubId) && !access.superAdmin) {
    throw new ForbiddenError('Only the chapter’s leaders can message its Volunteers.');
  }
}

async function coordinatorIds(clubId: string) {
  const roles = await prisma.portalRole.findMany({
    where: { scope: 'CLUB', scopeId: clubId, ...COORDINATOR_ACCESS, portalUser: { status: 'ACTIVE' } },
    select: { portalUserId: true },
  });
  return roles.map((r) => r.portalUserId);
}

/** Who approves this chapter's push messages: its coordinators and advisors, else the super admins. */
async function approverIds(clubId: string) {
  const coordinators = await coordinatorIds(clubId);
  if (coordinators.length) return coordinators;
  const admins = await prisma.portalUser.findMany({ where: { isSuperAdmin: true, status: 'ACTIVE' }, select: { id: true } });
  return admins.map((a) => a.id);
}

async function canApprove(access: PortalAccess, clubId: string) {
  if (access.superAdmin) return true;
  return (await coordinatorIds(clubId)).includes(access.portalUserId);
}

/** Null: Volunteers who take part without a club, from the head office. */
type Sender = string | null;

async function requireCanSend(access: PortalAccess, clubId: Sender) {
  if (!clubId) {
    if (!access.national) throw new ForbiddenError('Only the head office can message Independent Volunteers.');
    return null;
  }
  const club = await requireManagedClub(access, clubId);
  requireSender(access, clubId);
  return club;
}

/** The chapter's own active Volunteers, or those of them going to the project. */
async function audienceUserIds(clubId: Sender, audience: MessageAudience, projectId: string | null) {
  const members = clubId
    ? await prisma.clubMembership.findMany({ where: { clubId, status: 'ACTIVE' }, select: { userId: true } })
    : await prisma.profile.findMany({ where: { ...ACTIVE_WITHOUT_CLUB, user: { ...WITHOUT_CLUB, status: 'ACTIVE' } }, select: { userId: true } });
  const ids = members.map((m) => m.userId);
  if (audience === 'ALL') return ids;
  const going = await prisma.rsvp.findMany({ where: { projectId: projectId!, status: 'GOING', userId: { in: ids } }, select: { userId: true } });
  return going.map((r) => r.userId);
}

async function checkAudience(clubId: Sender, input: Pick<MessageInput, 'audience' | 'projectId'>) {
  if (input.audience === 'ALL') return null;
  if (!input.projectId) throw new BadRequestError('Pick the project.');
  const project = await prisma.project.findFirst({ where: { id: input.projectId, deletedAt: null } });
  if (!project) throw new NotFoundError('Project not found.');
  // Independent Volunteers can go to any club's project.
  if (clubId && project.clubId !== clubId) throw new ForbiddenError('You can only message Volunteers going to your own chapter’s projects.');
  if (project.status !== 'APPROVED') throw new BadRequestError('Only approved projects have Volunteers going.');
  return project;
}

export async function audiencePreview(access: PortalAccess, clubId: Sender, audience: MessageAudience, projectId?: string) {
  await requireCanSend(access, clubId);
  await checkAudience(clubId, { audience, projectId });
  return { recipients: (await audienceUserIds(clubId, audience, projectId ?? null)).length };
}

async function deliver(message: ClubMessage, now: Date) {
  const ids = await audienceUserIds(message.clubId, message.audience, message.projectId);
  await notifyVolunteers(ids, message.clubId ? 'CLUB_MESSAGE' : 'MOVEMENT_MESSAGE', { title: message.title, body: message.body, link: `message:${message.id}` }, { push: message.push });
  await prisma.clubMessage.update({ where: { id: message.id }, data: { status: 'SENT', sentAt: now, recipients: ids.length } });
  logger.info(`Club message ${message.id} sent to ${ids.length} Volunteers (push: ${message.push})`);
}

export async function sendMessage(access: PortalAccess, clubId: Sender, input: MessageInput, now = new Date()) {
  const club = await requireCanSend(access, clubId);
  if (club && club.status !== 'ACTIVE') throw new ConflictError('A deactivated chapter can’t send messages.');
  const project = await checkAudience(clubId, input);
  // Coordinators (and the super admin) approve their own push messages.
  const selfApproved = !input.push || !clubId || (await canApprove(access, clubId));
  const message = await prisma.clubMessage.create({
    data: {
      clubId,
      withoutClub: !clubId,
      audience: input.audience,
      projectId: project?.id ?? null,
      title: input.title.trim(),
      body: input.body.trim(),
      push: input.push,
      status: selfApproved ? 'SENT' : 'WAITING_APPROVAL',
      createdById: access.portalUserId,
      ...(input.push && selfApproved ? { reviewedById: access.portalUserId, reviewedAt: now } : {}),
    },
  });
  if (selfApproved || !club) await deliver(message, now);
  else {
    await notifyPortalUsers(await approverIds(club.id), 'MESSAGE_APPROVAL', {
      title: 'Push message to approve',
      body: `${club.name}: “${message.title}”`,
      link: `/messages/?tab=approvals`,
    });
  }
  return messageView(await loadMessage(message.id), access);
}

const include = {
  club: { select: { id: true, name: true } },
  project: { select: { id: true, title: true, startAt: true } },
} satisfies Prisma.ClubMessageInclude;

async function loadMessage(id: string) {
  const m = await prisma.clubMessage.findUnique({ where: { id }, include });
  if (!m) throw new NotFoundError('Message not found.');
  return m;
}

type Loaded = Prisma.ClubMessageGetPayload<{ include: typeof include }>;

async function portalNames(ids: (string | null)[]) {
  const wanted = [...new Set(ids.filter((x): x is string => !!x))];
  const users = wanted.length ? await prisma.portalUser.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } }) : [];
  return new Map(users.map((u) => [u.id, u.name]));
}

function messageView(m: Loaded, _access: PortalAccess, names = new Map<string, string>()) {
  return {
    id: m.id,
    club: m.club,
    title: m.title,
    body: m.body,
    audience: m.audience,
    project: m.project,
    push: m.push,
    status: m.status,
    createdBy: names.get(m.createdById) ?? null,
    createdAt: m.createdAt,
    reviewedBy: m.reviewedById ? (names.get(m.reviewedById) ?? null) : null,
    reviewedAt: m.reviewedAt,
    rejectReason: m.rejectReason,
    sentAt: m.sentAt,
    recipients: m.recipients,
  };
}

export async function listClubMessages(access: PortalAccess, clubId: string) {
  await requireManagedClub(access, clubId);
  const items = await prisma.clubMessage.findMany({ where: { clubId }, include, orderBy: { createdAt: 'desc' }, take: 100 });
  const names = await portalNames(items.flatMap((m) => [m.createdById, m.reviewedById]));
  const coordinators = await coordinatorIds(clubId);
  const coordinatorNames = await portalNames(coordinators);
  return {
    canSend: access.clubIds.includes(clubId) || access.superAdmin,
    canApprove: await canApprove(access, clubId),
    coordinators: [...coordinatorNames.values()],
    items: items.map((m) => messageView(m, access, names)),
  };
}

/** The head office's messages to Independent Volunteers. */
export async function listWithoutClubMessages(access: PortalAccess) {
  await requireCanSend(access, null);
  const items = await prisma.clubMessage.findMany({ where: { clubId: null, withoutClub: true }, include, orderBy: { createdAt: 'desc' }, take: 100 });
  const names = await portalNames(items.map((m) => m.createdById));
  return { canSend: true, canApprove: true, coordinators: [], items: items.map((m) => messageView(m, access, names)) };
}

/** Push messages waiting for this person: chapters they coordinate (the super admin sees every chapter). */
export async function approvalsFor(access: PortalAccess) {
  const coordinated = await prisma.portalRole.findMany({
    where: { portalUserId: access.portalUserId, scope: 'CLUB', ...COORDINATOR_ACCESS },
    select: { scopeId: true },
  });
  const where: Prisma.ClubMessageWhereInput = {
    status: 'WAITING_APPROVAL',
    ...(access.superAdmin ? {} : { clubId: { in: coordinated.map((r) => r.scopeId!).filter(Boolean) } }),
  };
  const items = await prisma.clubMessage.findMany({ where, include, orderBy: { createdAt: 'asc' } });
  const names = await portalNames(items.map((m) => m.createdById));
  return Promise.all(
    items.map(async (m) => ({
      ...messageView(m, access, names),
      recipientsNow: m.clubId ? (await audienceUserIds(m.clubId, m.audience, m.projectId)).length : 0,
    })),
  );
}

async function waiting(access: PortalAccess, id: string) {
  const { clubId, ...rest } = await loadMessage(id);
  if (!clubId) throw new NotFoundError('Message not found.');
  const m = { ...rest, clubId };
  if (!(await canApprove(access, m.clubId))) throw new ForbiddenError('Only the chapter’s coordinator can review its push messages.');
  if (m.status !== 'WAITING_APPROVAL') throw new ConflictError('This message was already reviewed.');
  return m;
}

export async function approveMessage(access: PortalAccess, id: string, now = new Date()) {
  const m = await waiting(access, id);
  const res = await prisma.clubMessage.updateMany({
    where: { id, status: 'WAITING_APPROVAL' },
    data: { status: 'SENT', reviewedById: access.portalUserId, reviewedAt: now },
  });
  if (!res.count) throw new ConflictError('This message was already reviewed.');
  await deliver(m, now);
  const sent = await loadMessage(id);
  await notifyClubLeaders(m.clubId, 'MESSAGE_REVIEWED', {
    title: 'Push message approved',
    body: `“${m.title}” went to ${sent.recipients} volunteer${sent.recipients === 1 ? '' : 's'}.`,
    link: `/messages/?clubId=${m.clubId}`,
  });
  return messageView(sent, access, await portalNames([sent.createdById, sent.reviewedById]));
}

export async function rejectMessage(access: PortalAccess, id: string, reason: string, now = new Date()) {
  const m = await waiting(access, id);
  const res = await prisma.clubMessage.updateMany({
    where: { id, status: 'WAITING_APPROVAL' },
    data: { status: 'REJECTED', reviewedById: access.portalUserId, reviewedAt: now, rejectReason: reason.trim() },
  });
  if (!res.count) throw new ConflictError('This message was already reviewed.');
  await notifyClubLeaders(m.clubId, 'MESSAGE_REVIEWED', {
    title: 'Push message not approved',
    body: `“${m.title}”: ${reason.trim()}`,
    link: `/messages/?clubId=${m.clubId}`,
  });
  const done = await loadMessage(id);
  return messageView(done, access, await portalNames([done.createdById, done.reviewedById]));
}

/**
 * Volunteer app: one message in full (from a notification). Only the Volunteers who got it.
 * Opening it marks it read, so a message opened from the phone alert leaves the bell's count too.
 */
export async function myMessage(userId: string, id: string, now = new Date()) {
  const mine = { userId, type: { in: ['CLUB_MESSAGE', 'MOVEMENT_MESSAGE'] }, link: `message:${id}` };
  if (!(await prisma.notification.count({ where: mine }))) throw new NotFoundError('Message not found.');
  const m = await loadMessage(id);
  await prisma.notification.updateMany({ where: { ...mine, readAt: null }, data: { readAt: now } });
  // The app shows club.name as the sender.
  return { id: m.id, club: m.club ?? { id: null, name: NATIONAL_ORGANISER }, title: m.title, body: m.body, project: m.project, sentAt: m.sentAt };
}

// ---------- messages to every Volunteer (super admin only) ----------

export interface MovementMessageInput {
  /** Made by the portal, so pressing Send twice (or a retry on a bad connection) can't send it twice. */
  id: string;
  title: string;
  body: string;
}

function requireSuper(access: PortalAccess) {
  if (!access.superAdmin) throw new ForbiddenError('Only the super admin can message every Volunteer.');
}

type MovementMessage = Pick<ClubMessage, 'id' | 'title' | 'body' | 'createdById' | 'sentAt' | 'recipients' | 'pushPhones' | 'pushAccepted' | 'pushDoneAt'>;

function movementView(m: MovementMessage, names: Map<string, string>) {
  const { createdById, ...rest } = m;
  return { ...rest, createdBy: names.get(createdById) ?? null };
}

const movementSelect = {
  id: true, title: true, body: true, createdById: true, sentAt: true, recipients: true, pushPhones: true, pushAccepted: true, pushDoneAt: true,
} satisfies Prisma.ClubMessageSelect;

/** Messages sent to everyone, and who a new one would reach right now. */
export async function listMovementMessages(access: PortalAccess) {
  requireSuper(access);
  const [items, reach] = await Promise.all([
    prisma.clubMessage.findMany({ where: { clubId: null, withoutClub: false }, select: movementSelect, orderBy: { createdAt: 'desc' }, take: 100 }),
    everyoneReach('MOVEMENT_MESSAGE'),
  ]);
  const names = await portalNames(items.map((m) => m.createdById));
  return { reach, items: items.map((m) => movementView(m, names)) };
}

/** Phone alerts go out after the sender has their answer. Never repeated: a second alert to everyone is worse than a missed one. */
async function pushMovementMessage(m: MovementMessage) {
  try {
    const { phones, accepted } = await pushToEveryone('MOVEMENT_MESSAGE', { title: m.title, body: m.body, link: `message:${m.id}` });
    await prisma.clubMessage.update({ where: { id: m.id }, data: { pushPhones: phones, pushAccepted: accepted, pushDoneAt: new Date() } });
    logger.info(`Message to everyone ${m.id}: ${accepted} of ${phones} phones accepted`);
  } catch (err) {
    logger.error(`Phone alerts for message ${m.id} failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export async function sendMovementMessage(access: PortalAccess, input: MovementMessageInput, now = new Date()) {
  requireSuper(access);
  const names = await portalNames([access.portalUserId]);
  const title = input.title.trim();
  const body = input.body.trim();
  let message: MovementMessage;
  try {
    message = await prisma.$transaction(
      async (tx) => {
        await tx.clubMessage.create({
          data: {
            id: input.id, clubId: null, audience: 'ALL', title, body, push: true, status: 'SENT',
            createdById: access.portalUserId, reviewedById: access.portalUserId, reviewedAt: now, sentAt: now,
          },
        });
        const recipients = await listForEveryone(tx, 'MOVEMENT_MESSAGE', { title, body, link: `message:${input.id}` }, now);
        return tx.clubMessage.update({ where: { id: input.id }, data: { recipients }, select: movementSelect });
      },
      { timeout: 60_000 },
    );
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictError('This message was already sent.');
    throw err;
  }
  logger.info(`Message to everyone ${message.id} listed for ${message.recipients} Volunteers`);
  void pushMovementMessage(message);
  return movementView(message, names);
}
