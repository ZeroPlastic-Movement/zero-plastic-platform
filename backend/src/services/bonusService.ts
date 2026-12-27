import { prisma } from '../config/prisma';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { TAKES_PART_WITHOUT_CLUB } from './noClub';
import { PortalAccess, isDistrictLevel, requireCoordinatorClub } from './portalAccess';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { notifyDistrictTeam, notifyPortalUsers, notifyVolunteers } from './notificationService';
import { addedTotals, issueDueCertificates, levelFor } from './pointsService';

// Manual points (requirement from the product owner, 20 Dec 2026): the chapter's coordinator or
// above (not the President) can give a Volunteer extra points with a reason, e.g. organizers of a
// webinar whose attendees get none. No cap, but more than 100 at once waits for the District
// Director, who is alerted and sees it in a list to approve or reject. District Directors and
// above add any amount at once. A Volunteer without a club gets them from the head office (national
// team and super admins), which is above the District Directors.

export const BONUS_APPROVAL_OVER = 100;

async function addedNotice(userId: string, points: number, reason: string, before: number) {
  await issueDueCertificates([userId]);
  await notifyVolunteers([userId], 'POINTS_ADDED', { title: `${points} points added`, body: reason, link: 'points' });
  const after = (await addedTotals([userId])).get(userId)?.points ?? 0;
  const was = levelFor(before).level;
  const now = levelFor(after).level;
  if (now.min > was.min) {
    await notifyVolunteers([userId], 'LEVEL_UP', {
      title: `You reached ${now.name}`,
      body: now.key === 'CERTIFIED' ? 'Your volunteer certificate is ready to download.' : `You are now a ${now.name}. Keep going!`,
      link: now.key === 'CERTIFIED' ? 'certificate' : 'points',
    });
  }
}

export async function awardBonus(
  access: PortalAccess,
  clubId: string | null,
  input: { userId: string; points: number; reason: string; projectId?: string | null; projectName?: string; projectDate?: Date },
) {
  const club = clubId ? await requireCoordinatorClub(access, clubId) : null;
  if (clubId) {
    const member = await prisma.clubMembership.findFirst({ where: { clubId, userId: input.userId, status: { in: ['ACTIVE', 'SUSPENDED'] } } });
    if (!member) throw new BadRequestError('Points can only be given to this chapter’s Volunteers.');
  } else {
    await requireWithoutClub(access, input.userId);
  }
  // What the points are for, kept with them: the picked project, or a name and date typed by hand.
  let what = { projectName: input.projectName?.trim() ?? null, projectDate: input.projectDate ?? null };
  if (input.projectId) {
    const project = await prisma.project.findFirst({ where: { id: input.projectId, ...(clubId ? { clubId } : {}), deletedAt: null } });
    if (!project) throw new BadRequestError(clubId ? 'Pick one of this chapter’s projects.' : 'Pick a project from the list.');
    if (project.status === 'SUSPENDED') throw new ConflictError('This project is suspended, so no points can be given for it.');
    what = { projectName: project.title, projectDate: project.startAt ? sriLankaDay(project.startAt) : null };
  }
  const needsApproval = !!club && input.points > BONUS_APPROVAL_OVER && !isDistrictLevel(access, club.districtId);
  const before = (await addedTotals([input.userId])).get(input.userId)?.points ?? 0;
  const bonus = await prisma.bonusPoints.create({
    data: {
      userId: input.userId,
      clubId,
      projectId: input.projectId ?? null,
      ...what,
      points: input.points,
      reason: input.reason.trim(),
      status: needsApproval ? 'WAITING_APPROVAL' : 'ADDED',
      createdById: access.portalUserId,
      ...(needsApproval ? {} : { reviewedById: access.portalUserId, reviewedAt: new Date() }),
    },
  });
  if (club && needsApproval) {
    await notifyDistrictTeam(club.districtId, 'BONUS_APPROVAL', {
      title: `${input.points} manual points to approve`,
      body: `${club.name}: ${bonus.reason}`,
      link: '/points-approvals/',
    });
  } else {
    await addedNotice(input.userId, input.points, bonus.reason, before);
  }
  return bonus;
}

/** Head office only, for a Volunteer who takes part without a club. In a club, its own team gives the points. */
async function requireWithoutClub(access: PortalAccess, userId: string) {
  if (!access.national) throw new ForbiddenError('Only the head office gives points to Volunteers without a club.');
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null, profile: TAKES_PART_WITHOUT_CLUB, memberships: { none: { status: { in: ['ACTIVE', 'SUSPENDED'] } } } },
    select: { id: true },
  });
  if (!user) throw new BadRequestError('This Volunteer is in a club, or hasn’t finished signing up.');
}

/** Extra points of a Volunteer without a club, who has no profile page in the portal. */
export async function bonusesWithoutClub(access: PortalAccess, userId: string) {
  await requireWithoutClub(access, userId);
  return (await bonusesForUser(userId)).filter((b) => b.status !== 'DELETED');
}

/** The calendar day in Sri Lanka, as the date column stores it. */
function sriLankaDay(d: Date) {
  return new Date(`${new Date(d.getTime() + 330 * 60 * 1000).toISOString().slice(0, 10)}T00:00:00Z`);
}

const listInclude = {
  user: { select: { email: true, phone: true, verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } } },
  club: { select: { id: true, name: true, districtId: true } },
  project: { select: { id: true, title: true } },
} as const;

async function view(rows: Awaited<ReturnType<typeof prisma.bonusPoints.findMany<{ include: typeof listInclude }>>>) {
  const people = await prisma.portalUser.findMany({
    where: { id: { in: [...new Set(rows.flatMap((r) => [r.createdById, r.reviewedById]).filter((x): x is string => !!x))] } },
    select: { id: true, name: true },
  });
  const name = (id: string | null) => people.find((p) => p.id === id)?.name ?? null;
  return rows.map((r) => ({
    id: r.id,
    userId: r.userId,
    name: r.user.profile?.name ?? null,
    photoUrl: r.user.profile?.imageUrl ?? null,
    verified: isVerified(r.user),
    phone: r.user.phone,
    club: r.club && { id: r.club.id, name: r.club.name },
    project: r.project,
    projectName: r.projectName ?? r.project?.title ?? null,
    projectDate: r.projectDate,
    points: r.points,
    reason: r.reason,
    status: r.status,
    createdAt: r.createdAt,
    createdBy: name(r.createdById),
    reviewedAt: r.reviewedAt,
    reviewedBy: name(r.reviewedById),
    rejectReason: r.rejectReason,
  }));
}

/** District Director's list: manual points over 100 waiting for approval, plus recent decisions. */
export async function bonusApprovals(access: PortalAccess) {
  if (!access.national && !access.districtIds.length) throw new ForbiddenError('Only District Directors approve manual points.');
  const scope = access.national ? {} : { club: { districtId: { in: access.districtIds } } };
  const [waiting, recent] = await Promise.all([
    prisma.bonusPoints.findMany({ where: { ...scope, status: 'WAITING_APPROVAL' }, include: listInclude, orderBy: { createdAt: 'asc' } }),
    prisma.bonusPoints.findMany({
      where: { ...scope, status: { in: ['ADDED', 'REJECTED'] }, points: { gt: BONUS_APPROVAL_OVER } },
      include: listInclude,
      orderBy: { reviewedAt: 'desc' },
      take: 20,
    }),
  ]);
  return { waiting: await view(waiting), recent: await view(recent) };
}

/** Manual points given to one Volunteer (portal profile). */
export async function bonusesForUser(userId: string) {
  const rows = await prisma.bonusPoints.findMany({ where: { userId }, include: listInclude, orderBy: { createdAt: 'desc' } });
  return view(rows);
}

async function requireWaiting(access: PortalAccess, bonusId: string) {
  const bonus = await prisma.bonusPoints.findUnique({ where: { id: bonusId }, include: { club: true } });
  if (!bonus) throw new NotFoundError('Manual points not found.');
  if (bonus.club ? !isDistrictLevel(access, bonus.club.districtId) : !access.national) throw new ForbiddenError('Only the District Director can review these points.');
  if (bonus.status !== 'WAITING_APPROVAL') throw new ConflictError('These points were already reviewed.');
  return bonus;
}

export async function approveBonus(access: PortalAccess, bonusId: string) {
  const bonus = await requireWaiting(access, bonusId);
  const before = (await addedTotals([bonus.userId])).get(bonus.userId)?.points ?? 0;
  const done = await prisma.bonusPoints.updateMany({
    where: { id: bonusId, status: 'WAITING_APPROVAL' },
    data: { status: 'ADDED', reviewedById: access.portalUserId, reviewedAt: new Date() },
  });
  if (!done.count) throw new ConflictError('These points were already reviewed.');
  await addedNotice(bonus.userId, bonus.points, bonus.reason, before);
  await notifyPortalUsers([bonus.createdById], 'BONUS_REVIEWED', {
    title: `${bonus.points} manual points approved`,
    body: bonus.club ? `${bonus.club.name}: ${bonus.reason}` : bonus.reason,
    link: '/volunteers/',
  });
}

export async function rejectBonus(access: PortalAccess, bonusId: string, reason: string) {
  const bonus = await requireWaiting(access, bonusId);
  const done = await prisma.bonusPoints.updateMany({
    where: { id: bonusId, status: 'WAITING_APPROVAL' },
    data: { status: 'REJECTED', reviewedById: access.portalUserId, reviewedAt: new Date(), rejectReason: reason },
  });
  if (!done.count) throw new ConflictError('These points were already reviewed.');
  await notifyPortalUsers([bonus.createdById], 'BONUS_REVIEWED', {
    title: `${bonus.points} manual points not approved`,
    body: `Reason: ${reason}`,
    link: '/volunteers/',
  });
}

/**
 * Super admin only (the route checks it too): takes away manual points that were added by mistake.
 * The row stays as DELETED, which no total, level, certificate, letter or leaderboard counts.
 */
export async function deleteBonus(access: PortalAccess, bonusId: string, reason: string) {
  if (!access.superAdmin) throw new ForbiddenError('Only the super admin can delete extra points.');
  const bonus = await prisma.bonusPoints.findUnique({ where: { id: bonusId } });
  if (!bonus) throw new NotFoundError('Extra points not found.');
  if (bonus.status === 'DELETED') throw new ConflictError('These points were already deleted.');
  if (bonus.status === 'REJECTED') throw new ConflictError('These points were rejected, so there is nothing to delete.');
  const done = await prisma.bonusPoints.updateMany({
    where: { id: bonusId, status: bonus.status },
    data: { status: 'DELETED', deletedById: access.portalUserId, deletedAt: new Date(), deleteReason: reason },
  });
  if (!done.count) throw new ConflictError('These points just changed. Refresh the page and try again.');
  // Points still waiting for approval, or already taken back by a suspension, were not in the total.
  if (bonus.status === 'ADDED') {
    await notifyVolunteers([bonus.userId], 'POINTS_ADDED', {
      title: `${bonus.points} extra points removed`,
      body: `Reason: ${reason}`,
      link: 'points',
    });
  }
}
