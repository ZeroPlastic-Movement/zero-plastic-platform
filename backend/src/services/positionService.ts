import { projectRolesForUser } from './committeeService';
import { PositionKind, PositionStatus, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { PortalAccess, isCoordinatorOrAbove, requireCoordinatorClub, requireManagedClub } from './portalAccess';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';
import { notifyVolunteers } from './notificationService';

// Chapter Exco and board (requirement from the product owner, 20 Dec 2026):
// - Each chapter appoints officials for a term: one calendar year, Jan 1 to Dec 31, named by
//   its year ("2027 Exco of <chapter>"). Titles are free (President, Deputy VP, Directors, ...).
// - Officials must be Volunteers of the chapter. They are appointed by the chapter's
//   coordinator or above; a position gives no portal access.
// - A position can be suspended or removed mid-term. Past terms stay as history, and the
//   Volunteer's app shows their current and past positions.

/** The current term: the calendar year in Sri Lanka. */
export function currentTerm(now = new Date()) {
  return new Date(now.getTime() + 330 * 60 * 1000).getUTCFullYear();
}

const withUser = { user: { include: { memberships: verifiedMemberships, profile: true } } } as const;
type PositionWithUser = Prisma.ClubPositionGetPayload<{ include: typeof withUser }>;

function view(p: PositionWithUser) {
  return {
    id: p.id,
    clubId: p.clubId,
    userId: p.userId,
    term: p.term,
    kind: p.kind,
    title: p.title,
    sortOrder: p.sortOrder,
    status: p.status,
    reason: p.reason,
    endedAt: p.endedAt,
    createdAt: p.createdAt,
    name: p.user.profile?.name ?? null,
    photoUrl: p.user.profile?.imageUrl ?? null,
    verified: isVerified(p.user),
    phone: p.user.phone,
    email: p.user.email,
  };
}

export async function listPositions(access: PortalAccess, clubId: string, term?: number) {
  const club = await requireManagedClub(access, clubId);
  const now = currentTerm();
  const wanted = term ?? now;
  const [items, terms] = await Promise.all([
    prisma.clubPosition.findMany({
      where: { clubId, term: wanted },
      include: withUser,
      orderBy: [{ kind: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
    }),
    prisma.clubPosition.findMany({ where: { clubId }, distinct: ['term'], select: { term: true } }),
  ]);
  const termList = [...new Set([now, now + 1, ...terms.map((t) => t.term)])].sort((a, b) => b - a);
  return {
    clubName: club.name,
    term: wanted,
    currentTerm: now,
    terms: termList,
    canManage: await isCoordinatorOrAbove(access, club),
    items: items.map(view),
  };
}

export interface PositionInput {
  userId: string;
  term: number;
  kind: PositionKind;
  title: string;
  sortOrder?: number;
}

function checkTerm(term: number) {
  const now = currentTerm();
  if (term < now - 1 || term > now + 1) {
    throw new BadRequestError(`Pick a term between ${now - 1} and ${now + 1}.`);
  }
}

export async function appointPosition(access: PortalAccess, clubId: string, input: PositionInput) {
  const club = await requireCoordinatorClub(access, clubId);
  checkTerm(input.term);
  const member = await prisma.clubMembership.findFirst({ where: { clubId, userId: input.userId, status: 'ACTIVE' } });
  if (!member) throw new BadRequestError('Officials must be active Volunteers of this chapter.');
  const title = input.title.trim();
  const same = await prisma.clubPosition.findFirst({
    where: { clubId, userId: input.userId, term: input.term, title: { equals: title, mode: 'insensitive' }, status: { not: 'REMOVED' } },
  });
  if (same) throw new ConflictError('This Volunteer already holds that position for the term.');
  const created = await prisma.clubPosition.create({
    data: {
      clubId,
      userId: input.userId,
      term: input.term,
      kind: input.kind,
      title,
      sortOrder: input.sortOrder ?? 0,
      appointedById: access.portalUserId,
    },
    include: withUser,
  });
  await notifyVolunteers([input.userId], 'POSITION_UPDATE', {
    title: `You're ${title} of ${club.name}`,
    body: `Appointed to the ${input.term} ${input.kind === 'EXCO' ? 'Exco' : 'board'}. It shows on your profile.`,
    link: 'profile',
  });
  return view(created);
}

async function requirePosition(access: PortalAccess, positionId: string) {
  const position = await prisma.clubPosition.findUnique({ where: { id: positionId } });
  if (!position) throw new NotFoundError('Position not found.');
  const club = await requireCoordinatorClub(access, position.clubId);
  return { position, club };
}

export async function updatePosition(
  access: PortalAccess,
  positionId: string,
  input: { title?: string; kind?: PositionKind; sortOrder?: number },
) {
  const { position } = await requirePosition(access, positionId);
  if (position.status === 'REMOVED') throw new ConflictError('This position was removed.');
  const updated = await prisma.clubPosition.update({
    where: { id: positionId },
    data: { ...input, title: input.title?.trim(), updatedById: access.portalUserId },
    include: withUser,
  });
  return view(updated);
}

/** Suspend, reinstate or remove an official. A removed position can't come back. */
export async function setPositionStatus(access: PortalAccess, positionId: string, status: PositionStatus, reason?: string) {
  const { position, club } = await requirePosition(access, positionId);
  if (position.status === 'REMOVED') throw new ConflictError('This position was already removed.');
  if (position.status === status) throw new ConflictError('Nothing to change.');
  const updated = await prisma.clubPosition.update({
    where: { id: positionId },
    data: {
      status,
      reason: status === 'ACTIVE' ? null : (reason ?? null),
      endedAt: status === 'REMOVED' ? new Date() : null,
      updatedById: access.portalUserId,
    },
    include: withUser,
  });
  const verb = status === 'ACTIVE' ? 'reinstated as' : status === 'SUSPENDED' ? 'suspended as' : 'no longer';
  await notifyVolunteers([position.userId], 'POSITION_UPDATE', {
    title: `You're ${verb} ${position.title}`,
    body: `${club.name}, ${position.term} term.${reason && status !== 'ACTIVE' ? ` Reason: ${reason}` : ''}`,
    link: 'profile',
  });
  return view(updated);
}

/** Positions shown on a Volunteer's profile (app and portal): current first, then history. */
export async function positionsForUser(userId: string) {
  const rows = await prisma.clubPosition.findMany({
    where: { userId },
    include: { club: { select: { name: true } } },
    orderBy: [{ term: 'desc' }, { sortOrder: 'asc' }],
  });
  const now = currentTerm();
  const item = (p: (typeof rows)[number]) => ({
    id: p.id,
    clubId: p.clubId,
    clubName: p.club.name,
    term: p.term,
    kind: p.kind,
    title: p.title,
    status: p.status,
    reason: p.reason,
  });
  return {
    current: rows.filter((p) => p.term === now && p.status !== 'REMOVED').map(item),
    history: rows.filter((p) => p.term !== now || p.status === 'REMOVED').map(item),
    // Organizing committee roles on projects (the record of what they did).
    projects: await projectRolesForUser(userId),
  };
}
