import { GemClaim, GemRejectReason, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { PortalAccess, requireClubOrHeadOffice, requireManagedClub } from './portalAccess';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { TAKES_PART_WITHOUT_CLUB, noClubStateOf, requireNotSuspended } from './noClub';
import { notifyClubLeaders, notifyHeadOffice, notifyVolunteers, withdrawVolunteerAlert } from './notificationService';
import { rewardInviter } from './inviteService';
import { awardEligibility, competitionAwards, giveWelcomeBonus, welcomeBonus } from './gemActivityService';

// Gems / Kindness Quest (plan build step 6; volunteer journey 7, chapter leader journey 8,
// Volunteer profile Gems tab). Volunteers claim, chapter leaders review one by one, DDs only view.
// The head office reviews claims of Volunteers without a club (founder, 27 Dec 2026): their clubId is null.

export const MAX_GEMS = 5;
export const MAX_PHOTOS = 10;
/** A leader can undo an approve or reject for this long (the toast's Undo). */
export const UNDO_MINUTES = 10;
const RESUBMITTABLE: GemRejectReason[] = ['PHOTOS_DONT_SHOW_ACT', 'OTHER'];
const DAY = 24 * 60 * 60 * 1000;

export const REJECT_LABELS: Record<GemRejectReason, string> = {
  PHOTOS_DONT_SHOW_ACT: 'Photos don’t show the act',
  ALREADY_CLAIMED: 'Already claimed before',
  NOT_KINDNESS: 'Not an act of kindness',
  OTHER: 'Other',
};

export type GemActivity = 'COLLECTING' | 'QUIET' | 'STOPPED' | 'NONE';

/** Gem activity bucket from the latest claim: Collecting ≤ 3 months, Quiet 3 to 12, Stopped > 12. */
export function gemActivity(lastClaimAt: Date | null, now = new Date()): GemActivity {
  if (!lastClaimAt) return 'NONE';
  const days = (now.getTime() - lastClaimAt.getTime()) / DAY;
  if (days <= 91) return 'COLLECTING';
  if (days <= 365) return 'QUIET';
  return 'STOPPED';
}

function canResubmit(c: Pick<GemClaim, 'status' | 'rejectReason'>, alreadyResubmitted: boolean) {
  return c.status === 'REJECTED' && !!c.rejectReason && RESUBMITTABLE.includes(c.rejectReason) && !alreadyResubmitted;
}

/**
 * Gems per Volunteer, across every club (gems stay when a Volunteer switches club): approved claims
 * plus gems given by the system. This is the one total shown in the app, on the leaderboard and in
 * the portal. `earnedOnly` leaves out the welcome bonus (recommendation letters: good deeds only).
 */
export async function gemTotals(userIds: string[], { earnedOnly = false } = {}): Promise<Map<string, number>> {
  if (!userIds.length) return new Map();
  return sumGems({ userId: { in: userIds } }, earnedOnly);
}

/** The same total for everyone who has gems (gem leaderboard). */
export const allGemTotals = () => sumGems({}, false);

async function sumGems(who: { userId?: { in: string[] } }, earnedOnly: boolean): Promise<Map<string, number>> {
  const [rows, awards] = await Promise.all([
    prisma.gemClaim.groupBy({
      by: ['userId'],
      where: { ...who, status: 'APPROVED' },
      _sum: { gems: true },
    }),
    prisma.gemAward.groupBy({ by: ['userId'], where: { ...who, ...(earnedOnly ? await competitionAwards() : {}) }, _sum: { gems: true } }),
  ]);
  const totals = new Map(rows.map((r) => [r.userId, r._sum.gems ?? 0]));
  for (const a of awards) totals.set(a.userId, (totals.get(a.userId) ?? 0) + (a._sum.gems ?? 0));
  return totals;
}

/** Most gems a claim can get: its activity's value, or the old 1-to-5 scale for older claims. */
function maxGemsFor(c: { activity: { gems: number } | null }) {
  return c.activity ? c.activity.gems : MAX_GEMS;
}

const claimInclude = { resubmission: { select: { id: true } }, activity: { select: { id: true, name: true, gems: true } } } as const;
type ClaimWithResubmission = Prisma.GemClaimGetPayload<{ include: typeof claimInclude }>;

function claimView(c: ClaimWithResubmission) {
  return {
    id: c.id,
    clubId: c.clubId,
    // The gem activity claimed and the most gems it can give (null for claims sent before the gem table).
    activity: c.activity ? { id: c.activity.id, name: c.activity.name, maxGems: c.activity.gems } : null,
    maxGems: maxGemsFor(c),
    title: c.title,
    description: c.description,
    happenedOn: c.happenedOn,
    locationName: c.locationName,
    latitude: c.latitude,
    longitude: c.longitude,
    photoUrls: c.photoUrls,
    status: c.status,
    gems: c.gems,
    rejectReason: c.rejectReason,
    rejectReasonLabel: c.rejectReason ? REJECT_LABELS[c.rejectReason] : null,
    rejectNote: c.rejectNote,
    canResubmit: canResubmit(c, !!c.resubmission),
    resubmittedFromId: c.resubmittedFromId,
    resubmittedAsId: c.resubmission?.id ?? null,
    reviewedAt: c.reviewedAt,
    createdAt: c.createdAt,
  };
}

// ---------- volunteer app ----------

export async function myGems(userId: string, status?: GemClaim['status']) {
  await giveWelcomeBonus(userId);
  const [claims, total, inReview, awards, welcome] = await Promise.all([
    prisma.gemClaim.findMany({ where: { userId, ...(status ? { status } : {}) }, include: claimInclude, orderBy: { createdAt: 'desc' } }),
    gemTotals([userId]),
    prisma.gemClaim.count({ where: { userId, status: 'WAITING' } }),
    prisma.gemAward.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } }),
    welcomeBonus(userId),
  ]);
  // Gems spent in the rewards marketplace lower what can be spent, never the all-time total.
  const spent = (await prisma.rewardRedemption.aggregate({ where: { userId, status: { in: ['ISSUED', 'USED'] } }, _sum: { gems: true } }))._sum.gems ?? 0;
  // Gems history: every gem earned, newest first (approved claims and invite rewards).
  const history = [
    ...claims
      .filter((c) => c.status === 'APPROVED')
      .map((c) => ({ kind: 'CLAIM' as const, id: c.id, title: c.title, gems: c.gems ?? 0, date: c.reviewedAt ?? c.updatedAt })),
    ...awards.map((a) => ({ kind: a.kind, id: a.id, title: a.reason, gems: a.gems, date: a.createdAt })),
  ].sort((a, b) => b.date.getTime() - a.date.getTime());
  const totalGems = total.get(userId) ?? 0;
  return { totalGems, spentGems: spent, spendableGems: Math.max(0, totalGems - spent), inReview, claims: claims.map(claimView), history, welcomeBonus: welcome };
}

export async function myClaim(userId: string, claimId: string) {
  const c = await prisma.gemClaim.findFirst({ where: { id: claimId, userId }, include: claimInclude });
  if (!c) throw new NotFoundError('Claim not found.');
  return claimView(c);
}

export interface ClaimInput {
  activityId?: string;
  title: string;
  description: string;
  happenedOn: string | Date;
  locationName?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  photoUrls: string[];
  resubmitOf?: string;
}

export async function submitClaim(userId: string, input: ClaimInput, now = new Date()) {
  const membership = await prisma.clubMembership.findFirst({ where: { userId, status: { in: ['ACTIVE', 'SUSPENDED', 'PENDING'] } } });
  if (membership ? membership.status === 'PENDING' : !(await noClubStateOf(userId))) throw new ForbiddenError('Join a chapter before you claim gems.');
  if (membership?.status === 'SUSPENDED') throw new ForbiddenError('Your chapter has paused your account. Talk to your chapter leader.');
  if (!membership) await requireNotSuspended(userId);
  const happenedOn = new Date(input.happenedOn);
  if (happenedOn.getTime() > now.getTime() + DAY) throw new BadRequestError('The date can’t be in the future.');
  if (!input.photoUrls.length || input.photoUrls.length > MAX_PHOTOS) throw new BadRequestError(`Add 1 to ${MAX_PHOTOS} photos.`);

  // Which gem activity: one from the gem table, or "Other act of kindness" when none is picked.
  const activity = input.activityId
    ? await prisma.gemActivity.findUnique({ where: { id: input.activityId } })
    : await prisma.gemActivity.findUnique({ where: { key: 'OTHER' } });
  if (input.activityId && (!activity || activity.archivedAt)) throw new NotFoundError('That gem activity isn’t available.');
  if (activity?.kind === 'AUTO') throw new BadRequestError('These gems are given automatically, so there’s no need to claim them.');

  let resubmittedFromId: string | null = null;
  if (input.resubmitOf) {
    const earlier = await prisma.gemClaim.findFirst({ where: { id: input.resubmitOf, userId }, include: claimInclude });
    if (!earlier) throw new NotFoundError('Claim not found.');
    if (!canResubmit(earlier, !!earlier.resubmission)) throw new ConflictError('This claim can’t be resubmitted.');
    resubmittedFromId = earlier.id;
  }
  const claim = await prisma.gemClaim.create({
    data: {
      userId,
      clubId: membership?.clubId ?? null,
      activityId: activity?.id ?? null,
      title: input.title.trim(),
      description: input.description.trim(),
      happenedOn,
      locationName: input.locationName?.trim() || null,
      latitude: input.latitude ?? null,
      longitude: input.longitude ?? null,
      photoUrls: input.photoUrls,
      resubmittedFromId,
    },
    include: claimInclude,
  });
  const who = (await prisma.profile.findUnique({ where: { userId }, select: { name: true } }))?.name ?? 'A volunteer';
  const alert = {
    title: 'New gem claim',
    body: `${who}: ${claim.title}`,
    link: `/gems/review/?id=${claim.id}`,
  };
  await (membership ? notifyClubLeaders(membership.clubId, 'GEM_CLAIM_NEW', alert) : notifyHeadOffice('GEM_CLAIM_NEW', alert));
  return claimView(claim);
}

// ---------- portal ----------

/** Only the chapter's own leaders review claims; District Directors and the national team only view. Without a club, the national team reviews. */
function reviewer(access: PortalAccess, clubId: string | null) {
  if (!clubId) return access.national;
  return access.clubIds.includes(clubId) || access.superAdmin;
}

function requireReviewer(access: PortalAccess, clubId: string | null) {
  if (!reviewer(access, clubId)) throw new ForbiddenError('Only the chapter’s leaders can review gem claims.');
}

async function loadClaim(access: PortalAccess, claimId: string) {
  const claim = await prisma.gemClaim.findUnique({ where: { id: claimId }, include: claimInclude });
  if (!claim) throw new NotFoundError('Claim not found.');
  await requireClubOrHeadOffice(access, claim.clubId);
  return claim;
}

function volunteerName(u: { email: string | null; profile: { name: string | null } | null }) {
  return u.profile?.name ?? u.email ?? 'Volunteer';
}

/** Gems page: metrics, activity bar, claims waiting and the table of gem holders. `clubId` null: Volunteers without a club. */
export async function clubGems(
  access: PortalAccess,
  clubId: string | null,
  query: { q?: string; activity?: GemActivity; page: number; pageSize: number },
  now = new Date(),
) {
  await requireClubOrHeadOffice(access, clubId);
  const club = clubId ? await requireManagedClub(access, clubId) : null;
  const members = clubId ? await clubVolunteers(clubId) : await volunteersWithoutClub();
  const userIds = members.map((m) => m.userId);
  const [totals, claimStats, lastClaims, approved, waiting] = await Promise.all([
    gemTotals(userIds),
    prisma.gemClaim.groupBy({ by: ['userId'], where: { userId: { in: userIds }, status: 'APPROVED' }, _count: { _all: true } }),
    prisma.gemClaim.groupBy({ by: ['userId'], where: { userId: { in: userIds } }, _max: { createdAt: true } }),
    prisma.gemClaim.count({ where: { clubId, status: 'APPROVED' } }),
    prisma.gemClaim.findMany({
      where: { clubId, status: 'WAITING' },
      orderBy: { createdAt: 'asc' },
      include: { user: { select: { email: true, verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } } } },
    }),
  ]);
  const approvedBy = new Map(claimStats.map((r) => [r.userId, r._count._all]));
  const lastBy = new Map(lastClaims.map((r) => [r.userId, r._max.createdAt]));

  const rows = members.map((m) => {
    const lastClaimAt = lastBy.get(m.userId) ?? null;
    return {
      userId: m.userId,
      membershipId: m.id,
      status: m.status,
      name: volunteerName(m.user),
      photoUrl: m.user.profile?.imageUrl ?? null,
      verified: isVerified(m.user),
      gems: totals.get(m.userId) ?? 0,
      claimsApproved: approvedBy.get(m.userId) ?? 0,
      lastClaimAt,
      activity: gemActivity(lastClaimAt, now),
    };
  });
  const activity = { COLLECTING: 0, QUIET: 0, STOPPED: 0, NONE: 0 } as Record<GemActivity, number>;
  for (const r of rows) activity[r.activity]++;

  const q = query.q?.trim().toLowerCase();
  const holders = rows
    .filter((r) => r.gems > 0)
    .filter((r) => !q || r.name.toLowerCase().includes(q))
    .filter((r) => !query.activity || r.activity === query.activity)
    .sort((a, b) => b.gems - a.gems || a.name.localeCompare(b.name));

  return {
    club: club && { id: club.id, name: club.name, districtId: club.districtId },
    canReview: reviewer(access, clubId),
    metrics: {
      totalGems: rows.reduce((s, r) => s + r.gems, 0),
      gemHolders: rows.filter((r) => r.gems > 0).length,
      claimsApproved: approved,
      claimsWaiting: waiting.length,
    },
    activity,
    waiting: waiting.map((c) => ({
      id: c.id,
      title: c.title,
      happenedOn: c.happenedOn,
      createdAt: c.createdAt,
      photoCount: c.photoUrls.length,
      resubmitted: !!c.resubmittedFromId,
      volunteer: { name: volunteerName(c.user), photoUrl: c.user.profile?.imageUrl ?? null, verified: isVerified(c.user) },
    })),
    items: holders.slice((query.page - 1) * query.pageSize, query.page * query.pageSize),
    total: holders.length,
    page: query.page,
    pageSize: query.pageSize,
  };
}

const holderSelect = { id: true, email: true, verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } } satisfies Prisma.UserSelect;

function clubVolunteers(clubId: string) {
  return prisma.clubMembership.findMany({
    where: { clubId, status: { in: ['ACTIVE', 'SUSPENDED'] } },
    select: { id: true, userId: true, status: true, user: { select: holderSelect } },
  });
}

async function volunteersWithoutClub() {
  const users = await prisma.user.findMany({
    where: { deletedAt: null, profile: TAKES_PART_WITHOUT_CLUB, memberships: { none: { status: { in: ['ACTIVE', 'SUSPENDED'] } } } },
    select: holderSelect,
  });
  return users.map((user) => ({ id: null, userId: user.id, status: null, user }));
}

/** Review claim page (or a claim opened from a Volunteer profile). */
export async function getClaim(access: PortalAccess, claimId: string, now = new Date()) {
  const claim = await loadClaim(access, claimId);
  const [user, membership, totals, edits, next, earlier] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: claim.userId }, select: { email: true, phone: true, verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } } }),
    claim.clubId ? prisma.clubMembership.findFirst({ where: { userId: claim.userId, clubId: claim.clubId }, orderBy: { requestedAt: 'desc' }, select: { id: true, status: true } }) : null,
    gemTotals([claim.userId]),
    prisma.gemEdit.findMany({ where: { claimId }, orderBy: { createdAt: 'desc' } }),
    prisma.gemClaim.findFirst({ where: { clubId: claim.clubId, status: 'WAITING', id: { not: claim.id } }, orderBy: { createdAt: 'asc' }, select: { id: true } }),
    claim.resubmittedFromId
      ? prisma.gemClaim.findUnique({ where: { id: claim.resubmittedFromId }, select: { id: true, rejectReason: true, rejectNote: true, reviewedAt: true } })
      : null,
  ]);
  const editorIds = [...new Set([claim.reviewedById, ...edits.map((e) => e.editedById)].filter((x): x is string => !!x))];
  const editors = await prisma.portalUser.findMany({ where: { id: { in: editorIds } }, select: { id: true, name: true } });
  const nameOf = new Map(editors.map((e) => [e.id, e.name]));
  const review = reviewer(access, claim.clubId);
  return {
    ...claimView(claim),
    volunteer: {
      userId: claim.userId,
      membershipId: membership?.id ?? null,
      membershipStatus: membership?.status ?? null,
      name: volunteerName(user),
      email: user.email,
      phone: user.phone,
      photoUrl: user.profile?.imageUrl ?? null,
      verified: isVerified(user),
      totalGems: totals.get(claim.userId) ?? 0,
    },
    reviewedBy: claim.reviewedById ? (nameOf.get(claim.reviewedById) ?? null) : null,
    edits: edits.map((e) => ({ oldGems: e.oldGems, newGems: e.newGems, reason: e.reason, by: nameOf.get(e.editedById) ?? null, at: e.createdAt })),
    earlier: earlier
      ? { id: earlier.id, rejectReasonLabel: earlier.rejectReason ? REJECT_LABELS[earlier.rejectReason] : null, rejectNote: earlier.rejectNote, reviewedAt: earlier.reviewedAt }
      : null,
    canReview: review && claim.status === 'WAITING',
    canEditGems: review && claim.status === 'APPROVED',
    canUndo: review && canUndo(claim, edits.length, now),
    nextWaitingId: next?.id ?? null,
  };
}

function canUndo(claim: GemClaim, edits: number, now: Date) {
  return claim.status !== 'WAITING' && !!claim.reviewedAt && !edits && now.getTime() - claim.reviewedAt.getTime() <= UNDO_MINUTES * 60 * 1000;
}

async function waitingClaim(access: PortalAccess, claimId: string) {
  const claim = await loadClaim(access, claimId);
  requireReviewer(access, claim.clubId);
  if (claim.status !== 'WAITING') throw new ConflictError('This claim was already reviewed.');
  return claim;
}

export async function approveClaim(access: PortalAccess, claimId: string, requested: number | undefined, now = new Date()) {
  const claim = await waitingClaim(access, claimId);
  // A leader gives the activity's gems, or fewer when only part of it was done.
  const max = maxGemsFor(claim);
  const gems = requested ?? max;
  if (!Number.isInteger(gems) || gems < 1 || gems > max) throw new BadRequestError(`Grant 1 to ${max} gems.`);
  // Guard against two leaders reviewing the same claim at once.
  const res = await prisma.gemClaim.updateMany({
    where: { id: claim.id, status: 'WAITING' },
    data: { status: 'APPROVED', gems, reviewedById: access.portalUserId, reviewedAt: now },
  });
  if (!res.count) throw new ConflictError('This claim was already reviewed.');
  logger.info(`Gem claim ${claim.id} approved with ${gems} gems`);
  await notifyVolunteers([claim.userId], 'GEM_CLAIM_UPDATE', {
    title: `You got ${gems} gem${gems === 1 ? '' : 's'}`,
    body: `Your claim "${claim.title}" is approved.`,
    link: `gem:${claim.id}`,
  });
  // A friend's first verified activity earns the Volunteer who invited them their referral gems.
  await rewardInviter(claim.userId, now);
  return getClaim(access, claim.id, now);
}

export async function rejectClaim(access: PortalAccess, claimId: string, reason: GemRejectReason, note: string | undefined, now = new Date()) {
  const claim = await waitingClaim(access, claimId);
  if (reason === 'OTHER' && !note?.trim()) throw new BadRequestError('Type the reason.');
  const res = await prisma.gemClaim.updateMany({
    where: { id: claim.id, status: 'WAITING' },
    data: { status: 'REJECTED', rejectReason: reason, rejectNote: note?.trim() || null, reviewedById: access.portalUserId, reviewedAt: now },
  });
  if (!res.count) throw new ConflictError('This claim was already reviewed.');
  await notifyVolunteers([claim.userId], 'GEM_CLAIM_UPDATE', {
    title: 'Gem claim not approved',
    body: `Your claim "${claim.title}" wasn't approved. Open it to see why.`,
    link: `gem:${claim.id}`,
  });
  return getClaim(access, claim.id, now);
}

/** The toast's Undo: puts a just-reviewed claim back in the queue. */
export async function undoReview(access: PortalAccess, claimId: string, now = new Date()) {
  const claim = await loadClaim(access, claimId);
  requireReviewer(access, claim.clubId);
  const edits = await prisma.gemEdit.count({ where: { claimId } });
  if (claim.resubmission) throw new ConflictError('The Volunteer already resubmitted this claim.');
  if (!canUndo(claim, edits, now)) throw new ConflictError(`Undo is only possible for ${UNDO_MINUTES} minutes after a review.`);
  await prisma.gemClaim.update({
    where: { id: claim.id },
    data: { status: 'WAITING', gems: null, rejectReason: null, rejectNote: null, reviewedById: null, reviewedAt: null },
  });
  // The review is taken back, so its alert is too.
  await withdrawVolunteerAlert(claim.userId, 'GEM_CLAIM_UPDATE', `gem:${claim.id}`);
  return getClaim(access, claim.id, now);
}

/** Change the gems on a granted claim, with a reason (Volunteer profile, Edit gems). */
export async function editGems(access: PortalAccess, claimId: string, gems: number, reason: string, now = new Date()) {
  const claim = await loadClaim(access, claimId);
  requireReviewer(access, claim.clubId);
  if (claim.status !== 'APPROVED' || claim.gems === null) throw new ConflictError('Only granted claims can be changed.');
  const max = maxGemsFor(claim);
  if (!Number.isInteger(gems) || gems < 1 || gems > max) throw new BadRequestError(`Grant 1 to ${max} gems.`);
  if (gems === claim.gems) throw new BadRequestError('Pick a different number of gems.');
  if (!reason.trim()) throw new BadRequestError('Add a reason.');
  await prisma.$transaction([
    prisma.gemEdit.create({ data: { claimId, oldGems: claim.gems, newGems: gems, reason: reason.trim(), editedById: access.portalUserId, createdAt: now } }),
    prisma.gemClaim.update({ where: { id: claimId }, data: { gems } }),
  ]);
  await notifyVolunteers([claim.userId], 'GEM_CLAIM_UPDATE', {
    title: 'Your gems were changed',
    body: `"${claim.title}" now has ${gems} gem${gems === 1 ? '' : 's'} (was ${claim.gems}). Reason: ${reason.trim()}`,
    link: `gem:${claim.id}`,
  });
  return getClaim(access, claimId, now);
}

/** Volunteer profile, Gems tab: every claim the Volunteer made (in any club), newest first. */
export async function volunteerGems(access: PortalAccess, clubId: string, membershipId: string, now = new Date()) {
  await requireManagedClub(access, clubId);
  const m = await prisma.clubMembership.findFirst({ where: { id: membershipId, clubId } });
  if (!m) throw new NotFoundError('Volunteer not found in this chapter.');
  return gemsForLeaders(access, m.userId, now);
}

/** The Gems tab of a Volunteer's page. The caller has checked that this person may see it. */
export async function gemsForLeaders(access: PortalAccess, userId: string, now = new Date()) {
  const [claims, totals, eligibility] = await Promise.all([
    prisma.gemClaim.findMany({ where: { userId }, include: { ...claimInclude, club: { select: { name: true } } }, orderBy: { createdAt: 'desc' } }),
    gemTotals([userId]),
    awardEligibility([userId]),
  ]);
  const last = claims[0]?.createdAt ?? null;
  return {
    totalGems: totals.get(userId) ?? 0,
    // Compulsory gem activities still to do before awards (Volunteer of the month, letters).
    awards: eligibility.get(userId)!,
    waiting: claims.filter((c) => c.status === 'WAITING').length,
    activity: gemActivity(last, now),
    claims: claims.map((c) => ({
      ...claimView(c),
      clubName: c.club?.name ?? 'Without a club',
      // Claims from another chapter show, but only that chapter's leaders can act on them.
      canReview: reviewer(access, c.clubId) && c.status === 'WAITING',
      canEditGems: reviewer(access, c.clubId) && c.status === 'APPROVED',
    })),
  };
}
