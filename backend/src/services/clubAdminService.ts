import { formatVolunteerNumber, numberSearch } from './volunteerNumberService';
import { VERIFIED_USER, verifiedIds } from '../utils/verified';
import { verificationOf } from './volunteerVerificationService';
import { districtClubName } from '../utils/sriLanka';
import { ClubType, MembershipStatus, Prisma, StudentVerifyStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { CLOSE_TO_NEXT_LEVEL, addedTotals, levelFor, sinceDate } from './pointsService';
import {
  PortalAccess,
  isCoordinatorOrAbove,
  isDistrictLevel,
  requireDistrictClub,
  requireManagedClub,
  ClubSide,
  clubSideWhere,
  seesClubSides,
} from './portalAccess';
import { getClubDetails } from './clubService';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { cancelUpcomingRsvps } from './participationService';
import { logger } from '../utils/logger';
import { feedStatus } from './feedService';
import { notifyVolunteers } from './notificationService';
import { WITHOUT_CLUB, noClubState } from './noClub';
import { openSchoolClub, requireSchoolAge } from './schoolService';
import { positionsForUser } from './positionService';
import { cleanDomains } from './studentVerificationService';

// Portal side of districts, chapters and volunteers (design: chapter leader journeys 6, 7, 9;
// District Director journeys 4, 5, 7). Every call is scoped by the caller's portal roles.

// ---------- districts (super admin / national team) ----------

export async function createDistrict(access: PortalAccess, input: { name: string }) {
  if (!access.national) throw new ForbiddenError('Only the national team can create districts.');
  const name = input.name.trim();
  const exists = await prisma.district.findUnique({ where: { name } });
  if (exists) throw new ConflictError('A district with this name already exists.');
  // Every district gets its own district club, where Volunteers who aren't students join.
  return prisma.district.create({
    data: { name, clubs: { create: { type: 'DISTRICT', name: districtClubName(name), createdById: access.portalUserId } } },
  });
}

export async function listDistricts(access: PortalAccess) {
  return prisma.district.findMany({
    where: access.national ? {} : { id: { in: access.districtIds } },
    orderBy: { name: 'asc' },
    include: { _count: { select: { clubs: { where: { deletedAt: null } } } } },
  });
}

export async function updateDistrict(
  access: PortalAccess,
  districtId: string,
  input: { name?: string; about?: string; coverUrl?: string; contactEmail?: string; contactPhone?: string },
) {
  const district = await prisma.district.findUnique({ where: { id: districtId } });
  if (!district) throw new NotFoundError('District not found.');
  if (!isDistrictLevel(access, districtId)) throw new ForbiddenError('You can only edit your own district.');
  if (input.name !== undefined && !access.national) {
    throw new ForbiddenError('The district name is set by the national team.');
  }
  return prisma.district.update({ where: { id: districtId }, data: input });
}

// ---------- chapters ----------

/** Club details for the portal. The national team and District Directors also see if the club is active or pending. */
async function clubDetailsFor(access: PortalAccess, clubId: string) {
  const details = await getClubDetails(clubId);
  if (!seesClubSides(access)) return details;
  const { performing } = await prisma.club.findUniqueOrThrow({ where: { id: clubId }, select: { performing: true } });
  return { ...details, performing };
}

export async function listClubs(
  access: PortalAccess,
  filters: { districtId?: string; status?: 'ACTIVE' | 'DEACTIVATED'; type?: ClubType; q?: string },
) {
  const scope: Prisma.ClubWhereInput = access.national
    ? {}
    : { OR: [{ districtId: { in: access.districtIds } }, { id: { in: access.clubIds } }] };
  const clubs = await prisma.club.findMany({
    where: {
      deletedAt: null,
      ...scope,
      ...(filters.districtId ? { districtId: filters.districtId } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.type ? { type: filters.type } : {}),
      ...(filters.q ? { name: { contains: filters.q, mode: 'insensitive' as const } } : {}),
    },
    include: {
      district: { select: { id: true, name: true } },
      _count: { select: { memberships: { where: { status: 'ACTIVE' } } } },
    },
    // Active clubs come first for District Directors and above, so pages that open on a club open on an active one.
    orderBy: [...(seesClubSides(access) ? [{ performing: 'desc' as const }] : []), { name: 'asc' as const }],
  });
  const leaderCounts = await prisma.portalRole.groupBy({
    by: ['scopeId'],
    where: { scope: 'CLUB', scopeId: { in: clubs.map((c) => c.id) }, portalUser: { status: 'ACTIVE' } },
    _count: true,
  });
  const leaders = new Map(leaderCounts.map((l) => [l.scopeId, l._count]));
  return clubs.map((club) => ({
    id: club.id,
    name: club.name,
    type: club.type,
    university: club.university,
    status: club.status,
    shownInApp: club.type === 'DISTRICT' || club.shownInApp,
    ...(seesClubSides(access) ? { performing: club.performing } : {}),
    district: club.district,
    volunteerCount: club._count.memberships,
    leaderCount: leaders.get(club.id) ?? 0,
    // "Needs attention" strip: chapters with no leader.
    needsLeader: (leaders.get(club.id) ?? 0) === 0,
  }));
}

/**
 * How the caller's clubs split into active and pending: open clubs, their districts, and the projects
 * and reports waiting for approval, so nothing in a pending club is missed while its side is closed.
 */
export async function clubSides(access: PortalAccess) {
  if (!seesClubSides(access)) throw new ForbiddenError('Only District Directors and the national team see this.');
  const approves = access.national || access.districtIds.length > 0;
  // A Social Media Manager works for every club, and approves nothing.
  const everywhere = access.national || !approves;
  const mine: Prisma.ClubWhereInput = { deletedAt: null, ...(everywhere ? {} : { districtId: { in: access.districtIds } }) };
  const side = async (key: ClubSide) => {
    const where: Prisma.ClubWhereInput = { AND: [mine, clubSideWhere(key)] };
    const project: Prisma.ProjectWhereInput = {
      deletedAt: null,
      OR: [{ club: { is: where } }, ...(key === 'active' && access.national ? [{ clubId: null }] : [])],
    };
    const [clubs, projects, reports] = await Promise.all([
      prisma.club.findMany({ where: { ...where, status: 'ACTIVE' }, select: { districtId: true } }),
      prisma.project.count({ where: { ...project, status: 'PENDING_REVIEW' } }),
      prisma.projectReport.count({ where: { status: 'WAITING_FOR_REVIEW', project: { ...project, status: 'APPROVED' } } }),
    ]);
    return { clubs: clubs.length, districtIds: [...new Set(clubs.map((c) => c.districtId))], waiting: approves ? projects + reports : 0 };
  };
  const [active, pending] = await Promise.all([side('active'), side('pending')]);
  return { active, pending };
}

export async function createClub(
  access: PortalAccess,
  input: {
    districtId: string;
    type: ClubType;
    name: string;
    university?: string;
    about?: string;
    contactEmail?: string;
    contactPhone?: string;
  },
  /** School clubs: the suggestion this club is created for. */
  suggestionId?: string,
) {
  const district = await prisma.district.findUnique({ where: { id: input.districtId } });
  if (!district) throw new NotFoundError('District not found.');
  if (!isDistrictLevel(access, input.districtId)) {
    throw new ForbiddenError('You can only create chapters in your own district.');
  }
  if (input.type === 'UNIVERSITY' && !input.university) {
    throw new BadRequestError('A university chapter needs the university name.');
  }
  if (input.type === 'SCHOOL') {
    const { clubId, joined } = await openSchoolClub(access, { ...input, createdById: access.portalUserId }, suggestionId);
    // `joined`: students who suggested this school and are now in the club.
    return { ...(await clubDetailsFor(access, clubId)), joined };
  }
  const club = await prisma.club.create({ data: { ...input, createdById: access.portalUserId } });
  logger.info(`Chapter created: ${club.id} by ${access.portalUserId}`);
  return clubDetailsFor(access, club.id);
}

export async function getClub(access: PortalAccess, clubId: string) {
  await requireManagedClub(access, clubId);
  return clubDetailsFor(access, clubId);
}

/** Chapter leaders edit the profile; type and district stay locked unless national. */
export async function updateClub(
  access: PortalAccess,
  clubId: string,
  input: {
    name?: string;
    about?: string;
    coverUrl?: string;
    logoUrl?: string;
    contactEmail?: string;
    contactPhone?: string;
    type?: ClubType;
    university?: string;
    districtId?: string;
    emailDomains?: string[];
  },
) {
  const club = await requireManagedClub(access, clubId);
  const { type, districtId, university, emailDomains, ...profile } = input;
  const locked: Prisma.ClubUpdateInput = {};
  if (emailDomains !== undefined) {
    // A domain verifies students without a leader, so only the District Director and above set it.
    if (!isDistrictLevel(access, club.districtId)) {
      throw new ForbiddenError('University email domains are set by the District Director.');
    }
    locked.emailDomains = cleanDomains(emailDomains);
  }
  if (type !== undefined || districtId !== undefined || university !== undefined) {
    if (!isDistrictLevel(access, club.districtId)) {
      throw new ForbiddenError('Chapter type, university and district are set by the District Director.');
    }
    if (districtId !== undefined && !access.national) {
      throw new ForbiddenError('Only the national team can move a chapter to another district.');
    }
    if (type !== undefined) locked.type = type;
    if (university !== undefined) locked.university = university;
    if (districtId !== undefined) locked.district = { connect: { id: districtId } };
  }
  await prisma.club.update({ where: { id: clubId }, data: { ...profile, ...locked } });
  return clubDetailsFor(access, clubId);
}

/**
 * Super admin shows or hides university and school clubs in the app's club list, one or many at once.
 * Only the list and new joins change: Volunteers, projects and portal access stay as they are.
 */
export async function setClubsShownInApp(access: PortalAccess, input: { clubIds: string[]; shown: boolean }) {
  if (!access.superAdmin) throw new ForbiddenError('Only the super admin can show or hide clubs in the app.');
  const ids = [...new Set(input.clubIds)];
  const clubs = await prisma.club.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: { id: true, name: true, type: true },
    orderBy: { name: 'asc' },
  });
  if (clubs.length !== ids.length) throw new NotFoundError('We couldn’t find one of these clubs. Refresh the page and try again.');
  if (clubs.some((c) => c.type === 'DISTRICT')) throw new BadRequestError('District clubs are always shown in the app.');
  await prisma.club.updateMany({ where: { id: { in: ids } }, data: { shownInApp: input.shown } });
  return { shown: input.shown, clubs: clubs.map(({ id, name }) => ({ id, name })) };
}

/**
 * Super admin marks clubs as active (performing) or pending, one or many at once. It only sorts the
 * super admin's own portal lists: joining, projects and everyone else's view stay as they are.
 */
export async function setClubsPerforming(access: PortalAccess, input: { clubIds: string[]; performing: boolean }) {
  if (!access.superAdmin) throw new ForbiddenError('Only the super admin can make a club active or pending.');
  const ids = [...new Set(input.clubIds)];
  const clubs = await prisma.club.findMany({
    where: { id: { in: ids }, deletedAt: null },
    select: { id: true, name: true, status: true },
    orderBy: { name: 'asc' },
  });
  if (clubs.length !== ids.length) throw new NotFoundError('We couldn’t find one of these clubs. Refresh the page and try again.');
  if (clubs.some((c) => c.status === 'DEACTIVATED')) throw new BadRequestError('Reactivate the deactivated chapter first.');
  await prisma.club.updateMany({ where: { id: { in: ids } }, data: { performing: input.performing } });
  return { performing: input.performing, clubs: clubs.map(({ id, name }) => ({ id, name })) };
}

export type DeactivateVolunteers = 'KEEP' | 'MOVE' | 'LET_PICK';

/**
 * District Director deactivates a chapter: hidden from sign-up. Volunteers either stay
 * (chapter paused), move to another chapter, or are released to pick a new one.
 */
export async function deactivateClub(
  access: PortalAccess,
  clubId: string,
  input: { volunteers: DeactivateVolunteers; moveToClubId?: string },
) {
  const club = await requireDistrictClub(access, clubId);
  if (club.status === 'DEACTIVATED') throw new ConflictError('This chapter is already deactivated.');

  let target: { id: string } | null = null;
  if (input.volunteers === 'MOVE') {
    if (!input.moveToClubId || input.moveToClubId === clubId) {
      throw new BadRequestError('Pick another chapter to move the Volunteers to.');
    }
    target = await prisma.club.findFirst({
      where: { id: input.moveToClubId, districtId: club.districtId, status: 'ACTIVE', deletedAt: null },
    });
    if (!target) throw new BadRequestError('Move the Volunteers to an active chapter in this district.');
  }

  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.club.update({ where: { id: clubId }, data: { status: 'DEACTIVATED', deactivatedAt: now } });
    // Open join requests are closed either way.
    await tx.clubMembership.updateMany({
      where: { clubId, status: 'PENDING' },
      data: { status: 'REJECTED', reason: 'This chapter was deactivated', decidedAt: now, decidedById: access.portalUserId },
    });
    // Upcoming projects are cancelled; projects waiting for review go back to the leaders as withdrawn.
    const upcoming = await tx.project.findMany({
      where: { clubId, deletedAt: null, status: 'APPROVED', startAt: { gt: now } },
      select: { id: true },
    });
    for (const p of upcoming) {
      await tx.project.update({
        where: { id: p.id },
        data: { status: 'CANCELLED', cancelledAt: now, cancelReason: 'OTHER', cancelNote: 'This chapter was deactivated' },
      });
      await tx.projectEvent.create({ data: { projectId: p.id, actorId: access.portalUserId, type: 'CANCELLED', data: { reason: 'CHAPTER_DEACTIVATED' } } });
    }
    await tx.project.updateMany({ where: { clubId, deletedAt: null, status: 'PENDING_REVIEW' }, data: { status: 'WITHDRAWN' } });
    if (input.volunteers === 'KEEP') return;

    const members = await tx.clubMembership.findMany({ where: { clubId, status: { in: ['ACTIVE', 'SUSPENDED'] } } });
    for (const m of members) {
      if (input.volunteers === 'MOVE') {
        await tx.clubMembership.update({
          where: { id: m.id },
          data: { status: 'LEFT', endedAt: now, decidedAt: now, decidedById: access.portalUserId, reason: 'Chapter deactivated' },
        });
        await tx.clubMembership.create({
          data: {
            clubId: target!.id,
            userId: m.userId,
            // A suspension carries over with the volunteer.
            status: m.status,
            joinedAt: now,
            previousClubId: clubId,
            decidedById: access.portalUserId,
            decidedAt: now,
          },
        });
      } else {
        await tx.clubMembership.update({
          where: { id: m.id },
          data: { status: 'REMOVED', endedAt: now, decidedAt: now, decidedById: access.portalUserId, reason: 'Chapter deactivated' },
        });
      }
    }
  });
  logger.info(`Chapter ${clubId} deactivated (${input.volunteers}) by ${access.portalUserId}`);
  return clubDetailsFor(access, clubId);
}

export async function activateClub(access: PortalAccess, clubId: string) {
  const club = await requireDistrictClub(access, clubId);
  if (club.status === 'ACTIVE') throw new ConflictError('This chapter is already active.');
  await prisma.club.update({ where: { id: clubId }, data: { status: 'ACTIVE', deactivatedAt: null } });
  return clubDetailsFor(access, clubId);
}

/**
 * Only for chapters created by mistake. The design allows delete only when the chapter
 * has no projects; projects don't exist yet, so for now: no volunteer has ever joined.
 */
export async function deleteClub(access: PortalAccess, clubId: string, confirmName: string) {
  const club = await requireDistrictClub(access, clubId);
  if (confirmName.trim() !== club.name) throw new BadRequestError('Type the chapter name exactly to confirm.');
  const history = await prisma.clubMembership.count({ where: { clubId, status: { in: ['ACTIVE', 'SUSPENDED', 'LEFT', 'REMOVED'] } } });
  const projectHistory = await prisma.project.count({
    where: { clubId, deletedAt: null, status: { notIn: ['DRAFT', 'REJECTED', 'WITHDRAWN'] } },
  });
  if (history > 0 || projectHistory > 0) throw new ConflictError('This chapter has history, so it can only be deactivated.');

  const now = new Date();
  await prisma.$transaction([
    prisma.clubMembership.updateMany({
      where: { clubId, status: 'PENDING' },
      data: { status: 'REJECTED', reason: 'This chapter was closed', decidedAt: now },
    }),
    prisma.project.updateMany({ where: { clubId, deletedAt: null }, data: { deletedAt: now } }),
    prisma.portalRole.deleteMany({ where: { scope: 'CLUB', scopeId: clubId } }),
    prisma.club.update({ where: { id: clubId }, data: { deletedAt: now, status: 'DEACTIVATED' } }),
  ]);
}

// ---------- volunteers of a chapter ----------

/** Verified or unverified Volunteers only; left out: both. */
function verifiedFilter(verified: boolean | undefined): Prisma.UserWhereInput {
  if (verified === undefined) return {};
  return verified ? { AND: [VERIFIED_USER] } : { NOT: VERIFIED_USER };
}

export async function listClubVolunteers(
  access: PortalAccess,
  clubId: string,
  query: { status?: MembershipStatus; verify?: StudentVerifyStatus; verified?: boolean; q?: string; page: number; pageSize: number },
) {
  await requireManagedClub(access, clubId);
  const where: Prisma.ClubMembershipWhereInput = {
    clubId,
    status: query.status ?? { in: ['ACTIVE', 'SUSPENDED'] },
    ...(query.verify ? { verifyStatus: query.verify } : {}),
    user: {
      ...(query.q
        ? {
            OR: [
              { email: { contains: query.q, mode: 'insensitive' as const } },
              { phone: { contains: query.q } },
              ...numberSearch(query.q),
              { profile: { name: { contains: query.q, mode: 'insensitive' as const } } },
            ],
          }
        : {}),
      ...verifiedFilter(query.verified),
    },
  };
  const [items, total, pendingCount] = await Promise.all([
    prisma.clubMembership.findMany({
      where,
      include: { user: { include: { profile: true } } },
      orderBy: query.status === 'PENDING' ? { requestedAt: 'asc' } : { joinedAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.clubMembership.count({ where }),
    prisma.clubMembership.count({ where: { clubId, status: 'PENDING' } }),
  ]);
  // Student IDs sent by Volunteers, waiting for leaders to check.
  const studentIdsWaiting = await prisma.clubMembership.count({
    where: { clubId, status: { in: ['ACTIVE', 'SUSPENDED'] }, verifyStatus: 'WAITING' },
  });
  const previousNames = await clubNames(items.map((m) => m.previousClubId));
  const totals = await addedTotals(items.map((m) => m.userId));
  const closeToNextLevel = await countCloseToNextLevel(clubId);
  return {
    items: items.map((m) => {
      const points = totals.get(m.userId)?.points ?? 0;
      const { level, nextLevel } = levelFor(points);
      return { ...volunteerView(m, previousNames), points, level: level.name, pointsToNextLevel: nextLevel?.pointsToGo ?? null };
    }),
    closeToNextLevel,
    total,
    page: query.page,
    pageSize: query.pageSize,
    // Sidebar badge / approvals strip.
    approvalsWaiting: pendingCount,
    studentIdsWaiting,
  };
}

/** Volunteers without a club (national team only): all of them, or some. */
type NoClubFilter = 'NO_CLUB' | 'INDEPENDENT' | 'SCHOOL_REQUESTED' | 'STILL_CHOOSING' | 'NO_CLUB_SUSPENDED';

const NO_CLUB_FILTERS: Record<NoClubFilter, Prisma.ProfileWhereInput> = {
  NO_CLUB: {},
  INDEPENDENT: { independentAt: { not: null }, noClubSuspendedAt: null },
  SCHOOL_REQUESTED: { schoolSuggestionId: { not: null }, noClubSuspendedAt: null },
  STILL_CHOOSING: { independentAt: null, schoolSuggestionId: null },
  NO_CLUB_SUSPENDED: { noClubSuspendedAt: { not: null } },
};

const isNoClubFilter = (status?: string): status is NoClubFilter => !!status && status in NO_CLUB_FILTERS;

export interface AllVolunteersQuery {
  /** One membership status. Left out: everyone in a club. */
  status?: MembershipStatus | NoClubFilter;
  q?: string;
  /** Only Volunteers of the clubs the super admin marked active. */
  clubs?: ClubSide;
  verified?: boolean;
  page: number;
  pageSize: number;
}

const CURRENT: MembershipStatus[] = ['ACTIVE', 'SUSPENDED'];

/** The memberships a portal user may see: all clubs for the national team, else their own. */
function membershipScope(access: PortalAccess, side?: ClubSide): Prisma.ClubMembershipWhereInput {
  if (access.national) return { club: { deletedAt: null, ...clubSideWhere(side) } };
  return { club: { deletedAt: null, ...clubSideWhere(side), OR: [{ districtId: { in: access.districtIds } }, { id: { in: access.clubIds } }] } };
}

function allVolunteersWhere(access: PortalAccess, query: Pick<AllVolunteersQuery, 'status' | 'q' | 'clubs' | 'verified'>): Prisma.UserWhereInput {
  const inClub = (status: Prisma.ClubMembershipWhereInput['status']): Prisma.UserWhereInput => ({
    memberships: { some: { ...membershipScope(access, query.clubs), status } },
  });
  let shown: Prisma.UserWhereInput;
  if (isNoClubFilter(query.status)) {
    // Their own group, looked after by the head office. No club or district owns them.
    if (!access.national) throw new ForbiddenError('Only the national team can see Volunteers without a club.');
    shown = { ...WITHOUT_CLUB, status: { not: 'BANNED' }, profile: NO_CLUB_FILTERS[query.status] };
  } else {
    shown = inClub(query.status ?? { in: CURRENT });
  }
  return {
    deletedAt: null,
    AND: [
      shown,
      verifiedFilter(query.verified),
      query.q
        ? {
            OR: [
              { email: { contains: query.q, mode: 'insensitive' } },
              { phone: { contains: query.q } },
              ...numberSearch(query.q),
              { profile: { name: { contains: query.q, mode: 'insensitive' } } },
            ],
          }
        : {},
    ],
  };
}

/** Volunteers of every club the caller can see, newest registration first, one row per Volunteer. */
export async function listAllVolunteers(access: PortalAccess, query: AllVolunteersQuery) {
  const where = allVolunteersWhere(access, query);
  const status = query.status && !isNoClubFilter(query.status) ? query.status : { in: CURRENT };
  const [users, total] = await Promise.all([
    prisma.user.findMany({
      where,
      select: {
        id: true,
        email: true,
        phone: true,
        createdAt: true,
        volunteerSince: true,
        volunteerNumber: true,
        profile: { select: { name: true, imageUrl: true, independentAt: true, noClubSuspendedAt: true, schoolSuggestionId: true, schoolSuggestion: { select: { name: true } } } },
        _count: { select: { memberships: { where: { status: { in: ['REMOVED', 'REJECTED'] } } } } },
        memberships: {
          where: { ...membershipScope(access, query.clubs), status },
          select: { id: true, status: true, club: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
      // The id keeps pages steady when two people registered at the same moment.
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
    prisma.user.count({ where }),
  ]);
  const ids = users.map((u) => u.id);
  const [totals, verified] = await Promise.all([addedTotals(ids), verifiedIds(ids)]);
  return {
    items: users.map((u) => {
      const membership = u.memberships[0] ?? null;
      const points = totals.get(u.id)?.points ?? 0;
      return {
        userId: u.id,
        name: u.profile?.name ?? null,
        photoUrl: u.profile?.imageUrl ?? null,
        verified: verified.has(u.id),
        email: u.email,
        phone: u.phone,
        registeredAt: u.createdAt,
        volunteerSince: sinceDate(u),
        volunteerNumber: formatVolunteerNumber(u.volunteerNumber),
        // Null when the Volunteer hasn't picked a club.
        membershipId: membership?.id ?? null,
        status: membership?.status ?? null,
        club: membership?.club ?? null,
        // Why there is no club: independent, or a student whose school has no club yet.
        noClub: membership ? null : noClubState(u.profile),
        noClubSuspended: !membership && !!u.profile?.noClubSuspendedAt,
        // A club removed or rejected them, so they wait for the head office to decide.
        turnedDown: !membership && !noClubState(u.profile) && u._count.memberships > 0,
        schoolName: membership ? null : (u.profile?.schoolSuggestion?.name ?? null),
        points,
        level: levelFor(points).level.name,
      };
    }),
    total,
    page: query.page,
    pageSize: query.pageSize,
  };
}

/** Numbers above the all-clubs list. Asked for once, not with every page. */
export async function allVolunteersSummary(access: PortalAccess, { clubs }: { clubs?: ClubSide } = {}) {
  const active: Prisma.UserWhereInput = allVolunteersWhere(access, { status: 'ACTIVE', clubs });
  const counted = { status: 'ADDED' as const, user: active };
  const [total, activeCount, verified, noClub, entries, bonuses, old] = await Promise.all([
    prisma.user.count({ where: allVolunteersWhere(access, { clubs }) }),
    prisma.user.count({ where: active }),
    prisma.user.count({ where: allVolunteersWhere(access, { clubs, verified: true }) }),
    access.national ? prisma.user.count({ where: allVolunteersWhere(access, { status: 'NO_CLUB' }) }) : null,
    prisma.pointsEntry.groupBy({ by: ['userId'], where: counted, _sum: { points: true } }),
    prisma.bonusPoints.groupBy({ by: ['userId'], where: counted, _sum: { points: true } }),
    prisma.oldAppEntry.groupBy({ by: ['userId'], where: { user: active, duplicate: false, excluded: false }, _sum: { points: true } }),
  ]);
  const points = new Map<string, number>();
  for (const row of [...entries, ...bonuses, ...old]) {
    points.set(row.userId!, (points.get(row.userId!) ?? 0) + Number(row._sum.points ?? 0));
  }
  // Volunteers with no points at all are never close: the first level up is at 500.
  const closeToNextLevel = [...points.values()].filter(isCloseToNextLevel).length;
  return { total, active: activeCount, verified, noClub, closeToNextLevel };
}

function isCloseToNextLevel(points: number) {
  const next = levelFor(points).nextLevel;
  return !!next && next.pointsToGo <= CLOSE_TO_NEXT_LEVEL;
}

/** Volunteers list metric: active Volunteers within CLOSE_TO_NEXT_LEVEL points of their next level. */
async function countCloseToNextLevel(clubId: string) {
  const members = await prisma.clubMembership.findMany({ where: { clubId, status: 'ACTIVE' }, select: { userId: true } });
  const totals = await addedTotals(members.map((m) => m.userId));
  return members.filter((m) => isCloseToNextLevel(totals.get(m.userId)?.points ?? 0)).length;
}

type MembershipWithUser = Prisma.ClubMembershipGetPayload<{ include: { user: { include: { profile: true } } } }>;

async function clubNames(ids: (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((id): id is string => !!id))];
  if (!wanted.length) return new Map();
  const clubs = await prisma.club.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } });
  return new Map(clubs.map((c) => [c.id, c.name]));
}

function volunteerView(m: MembershipWithUser, previousNames: Map<string, string>) {
  return {
    membershipId: m.id,
    userId: m.userId,
    status: m.status,
    name: m.user.profile?.name ?? null,
    photoUrl: m.user.profile?.imageUrl ?? null,
    // Tick on the picture. A student profile gives it only while they are in this club.
    verified: !!m.user.verifiedAt || (CURRENT.includes(m.status) && m.verifyStatus === 'VERIFIED'),
    // Leaders see phone and email (design: Volunteer profile).
    email: m.user.email,
    phone: m.user.phone,
    volunteerNumber: formatVolunteerNumber(m.user.volunteerNumber),
    volunteerType: m.user.profile?.volunteerType ?? null,
    companyName: m.user.profile?.companyName ?? null,
    volunteerSince: sinceDate(m.user),
    joinedAt: m.joinedAt,
    requestedAt: m.requestedAt,
    decidedAt: m.decidedAt,
    faculty: m.faculty,
    studyYear: m.studyYear,
    universityEmail: m.universityEmail,
    // Verified student profile (university chapters).
    verifyStatus: m.verifyStatus,
    verifyMethod: m.verifyMethod,
    studentId: m.studentId,
    verifyAskedAt: m.verifyAskedAt,
    verifiedAt: m.verifiedAt,
    verifyReason: m.verifyReason,
    previousClubId: m.previousClubId,
    previousClubName: m.previousClubId ? (previousNames.get(m.previousClubId) ?? null) : null,
    reason: m.reason,
  };
}

/** One volunteer's membership in a chapter (portal Volunteer profile). */
export async function getClubVolunteer(access: PortalAccess, clubId: string, membershipId: string) {
  const club = await requireManagedClub(access, clubId);
  const m = await prisma.clubMembership.findFirst({
    where: { id: membershipId, clubId },
    include: { user: { include: { profile: { include: { interestClub: { select: { name: true } } } } } } },
  });
  if (!m) throw new NotFoundError('Volunteer not found in this chapter.');
  const names = await clubNames([m.previousClubId]);
  return {
    ...volunteerView(m, names),
    verification: await verificationOf(m.userId),
    interestUniversity: m.user.profile?.interestClub?.name ?? null,
    positions: await positionsForUser(m.userId),
    blacklisted: m.user.status === 'BANNED',
    blacklistReason: m.user.blacklistReason,
    canBlacklist: access.national || isDistrictLevel(access, club.districtId),
    // Manual points: coordinator and above, not the President.
    canAwardPoints: await isCoordinatorOrAbove(access, club),
    // Shown in the app's Feed or not; the same people may change it.
    feed: await feedStatus(m.userId),
    club: { id: club.id, name: club.name, type: club.type, districtId: club.districtId, status: club.status },
  };
}

async function requireMembership(access: PortalAccess, clubId: string, membershipId: string) {
  const club = await requireManagedClub(access, clubId);
  const membership = await prisma.clubMembership.findFirst({ where: { id: membershipId, clubId } });
  if (!membership) throw new NotFoundError('Volunteer not found in this chapter.');
  return { club, membership };
}

function decided(access: PortalAccess, extra: Prisma.ClubMembershipUpdateInput = {}): Prisma.ClubMembershipUpdateInput {
  return { decidedAt: new Date(), decidedById: access.portalUserId, ...extra };
}

/** University join request approved: the volunteer leaves any previous club and joins this one. */
export async function approveRequest(access: PortalAccess, clubId: string, membershipId: string) {
  const { club, membership } = await requireMembership(access, clubId, membershipId);
  if (membership.status !== 'PENDING') throw new ConflictError('This request was already handled.');
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    const current = await tx.clubMembership.findFirst({
      where: { userId: membership.userId, status: { in: ['ACTIVE', 'SUSPENDED'] } },
    });
    if (current?.status === 'SUSPENDED') {
      throw new ConflictError('This Volunteer is suspended in their current club.');
    }
    if (current) {
      await tx.clubMembership.update({ where: { id: current.id }, data: { status: 'LEFT', endedAt: now } });
    }
    await tx.clubMembership.update({
      where: { id: membershipId },
      data: decided(access, { status: 'ACTIVE', joinedAt: now }),
    });
  });
  await notifyVolunteers([membership.userId], 'MEMBERSHIP_UPDATE', {
    title: `Welcome to ${club.name}`,
    body: 'Your join request is approved. You can now RSVP to projects.',
    link: 'club',
  });
}

export async function rejectRequest(access: PortalAccess, clubId: string, membershipId: string, reason: string) {
  const { club, membership } = await requireMembership(access, clubId, membershipId);
  if (membership.status !== 'PENDING') throw new ConflictError('This request was already handled.');
  await prisma.clubMembership.update({
    where: { id: membershipId },
    data: decided(access, { status: 'REJECTED', reason, endedAt: new Date() }),
  });
  await notifyVolunteers([membership.userId], 'MEMBERSHIP_UPDATE', {
    title: `${club.name} didn't approve your request`,
    body: `Reason: ${reason}. You can pick another club in the app.`,
    link: 'club',
  });
}

export async function suspendVolunteer(access: PortalAccess, clubId: string, membershipId: string, reason?: string) {
  const { membership } = await requireMembership(access, clubId, membershipId);
  if (membership.status !== 'ACTIVE') throw new ConflictError('Only active Volunteers can be suspended.');
  await prisma.clubMembership.update({
    where: { id: membershipId },
    data: decided(access, { status: 'SUSPENDED', reason: reason ?? null }),
  });
}

export async function activateVolunteer(access: PortalAccess, clubId: string, membershipId: string) {
  const { membership } = await requireMembership(access, clubId, membershipId);
  if (membership.status !== 'SUSPENDED') throw new ConflictError('This Volunteer isn’t suspended.');
  await prisma.clubMembership.update({
    where: { id: membershipId },
    data: decided(access, { status: 'ACTIVE', reason: null }),
  });
}

/** The volunteer keeps their account, points and gems, and picks a new club next time they open the app. */
export async function removeVolunteer(access: PortalAccess, clubId: string, membershipId: string, reason?: string) {
  const { membership } = await requireMembership(access, clubId, membershipId);
  if (!['ACTIVE', 'SUSPENDED'].includes(membership.status)) {
    throw new ConflictError('This Volunteer isn’t in the chapter.');
  }
  await prisma.clubMembership.update({
    where: { id: membershipId },
    data: decided(access, { status: 'REMOVED', reason: reason ?? null, endedAt: new Date() }),
  });
  await cancelUpcomingRsvps(membership.userId);
}

/** District Director only: move a volunteer to another chapter in the same district. */
export async function moveVolunteer(access: PortalAccess, clubId: string, membershipId: string, toClubId: string) {
  const club = await requireDistrictClub(access, clubId);
  const membership = await prisma.clubMembership.findFirst({ where: { id: membershipId, clubId } });
  if (!membership || !['ACTIVE', 'SUSPENDED'].includes(membership.status)) {
    throw new NotFoundError('Volunteer not found in this chapter.');
  }
  const target = await prisma.club.findFirst({
    where: { id: toClubId, districtId: club.districtId, status: 'ACTIVE', deletedAt: null },
  });
  if (!target || target.id === clubId) {
    throw new BadRequestError('Pick another active chapter in this district.');
  }
  if (target.type === 'SCHOOL') await requireSchoolAge(membership.userId);
  const now = new Date();
  await prisma.$transaction([
    prisma.clubMembership.update({
      where: { id: membershipId },
      data: decided(access, { status: 'LEFT', endedAt: now, reason: `Moved to ${target.name}` }),
    }),
    prisma.clubMembership.create({
      data: {
        clubId: toClubId,
        userId: membership.userId,
        status: membership.status,
        joinedAt: now,
        previousClubId: clubId,
        decidedAt: now,
        decidedById: access.portalUserId,
      },
    }),
  ]);
  // Upcoming RSVPs are cancelled (decided 2026-12-19).
  await cancelUpcomingRsvps(membership.userId, now);
}

// ---------- co-leaders (chapter leader journey 9, Club Settings) ----------
// Portal accounts are created only by the super admin (decided 2026-12-19), so a co-leader
// is added by the email of an existing portal account, with a free-text role.

async function requireLeaderManager(access: PortalAccess, clubId: string) {
  const club = await requireManagedClub(access, clubId);
  if (isDistrictLevel(access, club.districtId)) return club;
  const admin = await prisma.portalRole.findFirst({
    where: { portalUserId: access.portalUserId, scope: 'CLUB', scopeId: clubId, isClubAdmin: true },
  });
  if (!admin) throw new ForbiddenError('Only the club admin can change co-leaders.');
  return club;
}

async function canManageLeaders(access: PortalAccess, club: { id: string; districtId: string }) {
  if (isDistrictLevel(access, club.districtId)) return true;
  const admin = await prisma.portalRole.count({
    where: { portalUserId: access.portalUserId, scope: 'CLUB', scopeId: club.id, isClubAdmin: true },
  });
  return admin > 0;
}

export async function listLeaders(access: PortalAccess, clubId: string) {
  const club = await requireManagedClub(access, clubId);
  const roles = await prisma.portalRole.findMany({
    where: { scope: 'CLUB', scopeId: clubId },
    include: { portalUser: true },
    orderBy: [{ isClubAdmin: 'desc' }, { createdAt: 'asc' }],
  });
  return {
    canManage: await canManageLeaders(access, club),
    leaders: roles.map((r) => ({
      roleId: r.id,
      portalUserId: r.portalUserId,
      name: r.portalUser.name,
      email: r.portalUser.email,
      phone: r.portalUser.phone,
      title: r.title,
      isClubAdmin: r.isClubAdmin,
      isCoordinator: r.isCoordinator,
      isAdvisor: r.isAdvisor,
      accountStatus: r.portalUser.status,
      addedAt: r.createdAt,
    })),
  };
}

export async function addLeader(access: PortalAccess, clubId: string, input: { email: string; title: string }) {
  await requireLeaderManager(access, clubId);
  const user = await prisma.portalUser.findUnique({ where: { email: input.email.trim().toLowerCase() } });
  if (!user || user.status !== 'ACTIVE') {
    throw new NotFoundError('No active portal account uses this email. Ask the super admin to create one first.');
  }
  const exists = await prisma.portalRole.findFirst({ where: { portalUserId: user.id, scope: 'CLUB', scopeId: clubId } });
  if (exists) throw new ConflictError('This person is already a leader of this chapter.');
  await prisma.portalRole.create({
    data: { portalUserId: user.id, scope: 'CLUB', scopeId: clubId, title: input.title.trim(), isClubAdmin: false },
  });
  logger.info(`Co-leader ${user.id} added to chapter ${clubId} by ${access.portalUserId}`);
  return listLeaders(access, clubId);
}

async function requireCoLeaderRole(clubId: string, roleId: string) {
  const role = await prisma.portalRole.findFirst({ where: { id: roleId, scope: 'CLUB', scopeId: clubId } });
  if (!role) throw new NotFoundError('Leader not found in this chapter.');
  // Design: the club admin row has no actions here (the super admin changes it on Portal users).
  if (role.isClubAdmin) throw new ForbiddenError('The club admin is changed by the super admin.');
  if (role.isCoordinator) throw new ForbiddenError('The coordinator is changed by the super admin.');
  if (role.isAdvisor) throw new ForbiddenError('The advisor is changed by the super admin.');
  return role;
}

export async function updateLeader(access: PortalAccess, clubId: string, roleId: string, input: { title: string }) {
  await requireLeaderManager(access, clubId);
  await requireCoLeaderRole(clubId, roleId);
  await prisma.portalRole.update({ where: { id: roleId }, data: { title: input.title.trim() } });
  return listLeaders(access, clubId);
}

/** The person keeps their portal account (and any volunteer account, points and gems). */
export async function removeLeader(access: PortalAccess, clubId: string, roleId: string) {
  await requireLeaderManager(access, clubId);
  await requireCoLeaderRole(clubId, roleId);
  await prisma.portalRole.delete({ where: { id: roleId } });
  logger.info(`Co-leader role ${roleId} removed from chapter ${clubId} by ${access.portalUserId}`);
}
