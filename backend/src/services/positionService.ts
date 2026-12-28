import { projectRolesForUser } from './committeeService';
import { ClubType, PositionKind, PositionStatus, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { PortalAccess, isCoordinatorOrAbove, requireCoordinatorClub, requireManagedClub } from './portalAccess';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { notifyVolunteers } from './notificationService';

// Chapter Exco and board (requirement from the product owner, 20 Dec 2026):
// - Each chapter appoints officials for a term: one calendar year, Jan 1 to Dec 31, named by
//   its year ("2027 Exco of <chapter>"). Titles are free (President, Deputy VP, Directors, ...).
// - Officials must be Volunteers of the chapter. They are appointed by the chapter's
//   coordinator or above; a position gives no portal access.
// - A university club's President also appoints, in that club only (26 Dec 2026), and can remove
//   an active position they appointed themselves. Everything else stays with the coordinator.
// - A position can be suspended or removed mid-term. Removing deletes it for good (28 Dec 2026): it's
//   gone from the page and the profile, and only the audit log keeps it. The REMOVED status is for
//   positions that ended because the Volunteer changed club or was blacklisted: they stay in the
//   Volunteer's history, not on the chapter's page. Past terms stay as history, and the
//   Volunteer's app shows their current and past positions.

/** The current term: the calendar year in Sri Lanka. */
export function currentTerm(now = new Date()) {
  return new Date(now.getTime() + 330 * 60 * 1000).getUTCFullYear();
}

const withUser = { user: { include: { memberships: verifiedMemberships, profile: true } } } as const;
type PositionWithUser = Prisma.ClubPositionGetPayload<{ include: typeof withUser }>;

/** A university club's own President. A district club's reach over other chapters doesn't count. */
async function isUniversityPresident(access: PortalAccess, club: { id: string; type: ClubType }) {
  if (club.type !== 'UNIVERSITY') return false;
  const role = await prisma.portalRole.findFirst({
    where: { portalUserId: access.portalUserId, scope: 'CLUB', scopeId: club.id, isClubAdmin: true },
    select: { id: true },
  });
  return !!role;
}

/** What a President may take back: their own appointment, unless the coordinator has suspended it. */
const isOwnActive = (access: PortalAccess, p: { appointedById: string; status: PositionStatus }) =>
  p.appointedById === access.portalUserId && p.status === 'ACTIVE';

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
      where: { clubId, term: wanted, status: { not: 'REMOVED' } },
      include: withUser,
      orderBy: [{ kind: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
    }),
    prisma.clubPosition.findMany({ where: { clubId }, distinct: ['term'], select: { term: true } }),
  ]);
  const canManage = await isCoordinatorOrAbove(access, club);
  const president = !canManage && (await isUniversityPresident(access, club));
  const termList = [...new Set([now, now + 1, ...terms.map((t) => t.term)])].sort((a, b) => b - a);
  return {
    clubName: club.name,
    term: wanted,
    currentTerm: now,
    terms: termList,
    /** Coordinator and above: appoint, suspend, reinstate and remove anyone. */
    canManage,
    canAppoint: canManage || president,
    items: items.map((p) => ({ ...view(p), canRemove: canManage || (president && isOwnActive(access, p)) })),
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
  const club = await requireManagedClub(access, clubId);
  if (!(await isCoordinatorOrAbove(access, club)) && !(await isUniversityPresident(access, club))) {
    throw new ForbiddenError('Only the university club’s President, or the chapter’s coordinator, advisor or District Director, can appoint officials.');
  }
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
  await requireCoordinatorClub(access, position.clubId);
  return { position };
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

/** Suspend, reinstate or remove an official. Removing deletes the position; the audit log keeps who, what and why. */
export async function setPositionStatus(access: PortalAccess, positionId: string, status: PositionStatus, reason?: string) {
  const position = await prisma.clubPosition.findUnique({ where: { id: positionId } });
  if (!position) throw new NotFoundError('Position not found.');
  const club = await requireManagedClub(access, position.clubId);
  if (!(await isCoordinatorOrAbove(access, club))) {
    const ownRemoval = status === 'REMOVED' && isOwnActive(access, position) && (await isUniversityPresident(access, club));
    if (!ownRemoval) {
      throw new ForbiddenError('Only the chapter’s coordinator, its advisor or the District Director can do this. A President can remove officials they appointed themselves.');
    }
  }
  if (position.status === 'REMOVED') throw new ConflictError('This position was already removed.');
  if (position.status === status) throw new ConflictError('Nothing to change.');
  let result: ReturnType<typeof view>;
  if (status === 'REMOVED') {
    const row = await prisma.clubPosition.findUnique({ where: { id: positionId }, include: withUser });
    const { count } = await prisma.clubPosition.deleteMany({ where: { id: positionId } });
    if (!row || !count) throw new NotFoundError('Position not found.');
    result = { ...view(row), status, reason: reason ?? null, endedAt: new Date() };
  } else {
    const updated = await prisma.clubPosition.update({
      where: { id: positionId },
      data: { status, reason: status === 'ACTIVE' ? null : (reason ?? null), endedAt: null, updatedById: access.portalUserId },
      include: withUser,
    });
    result = view(updated);
  }
  const verb = status === 'ACTIVE' ? 'reinstated as' : status === 'SUSPENDED' ? 'suspended as' : 'no longer';
  await notifyVolunteers([position.userId], 'POSITION_UPDATE', {
    title: `You're ${verb} ${position.title}`,
    body: `${club.name}, ${position.term} term.${reason && status !== 'ACTIVE' ? ` Reason: ${reason}` : ''}`,
    link: 'profile',
  });
  return result;
}

/** The titles on a Volunteer's title card: held now, not suspended, Exco before board. */
export async function currentTitles(userId: string) {
  const rows = await prisma.clubPosition.findMany({
    where: { userId, term: currentTerm(), status: 'ACTIVE' },
    include: { club: { select: { name: true } } },
    orderBy: [{ kind: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  return rows.map((p) => ({ title: p.title, clubName: p.club.name, kind: p.kind, term: p.term }));
}

/** Positions shown on a Volunteer's profile (app and portal): current first, then history. */
export async function positionsForUser(userId: string) {
  const rows = await prisma.clubPosition.findMany({
    where: { userId },
    include: { club: { select: { name: true } } },
    orderBy: [{ term: 'desc' }, { kind: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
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
