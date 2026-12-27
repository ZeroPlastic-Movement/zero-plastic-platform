import { ClubType, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { noClubState } from './noClub';
import { notifyClubLeaders } from './notificationService';
import { findSchoolClub, saveSuggestion } from './schoolService';

// Volunteer side of clubs (design: Onboarding 7-15, My Club, My Profile switch/removed).

/** University and school clubs the super admin has hidden. District clubs are always shown. */
const HIDDEN_IN_APP = { type: { not: 'DISTRICT' }, shownInApp: false } satisfies Prisma.ClubWhereInput;

const CURRENT = ['ACTIVE', 'SUSPENDED'] as const;

export interface ClubSummaryDto {
  id: string;
  name: string;
  type: ClubType;
  university: string | null;
  district: { id: string; name: string };
  logoUrl: string | null;
  coverUrl: string | null;
  volunteerCount: number;
}

const summarySelect = {
  id: true,
  name: true,
  type: true,
  university: true,
  logoUrl: true,
  coverUrl: true,
  district: { select: { id: true, name: true } },
  _count: { select: { memberships: { where: { status: 'ACTIVE' as const } } } },
} satisfies Prisma.ClubSelect;

type ClubSummaryRow = Prisma.ClubGetPayload<{ select: typeof summarySelect }>;

function toSummary(club: ClubSummaryRow): ClubSummaryDto {
  return {
    id: club.id,
    name: club.name,
    type: club.type,
    university: club.university,
    district: club.district,
    logoUrl: club.logoUrl,
    coverUrl: club.coverUrl,
    volunteerCount: club._count.memberships,
  };
}

export async function listDistricts() {
  return prisma.district.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } });
}

/** Clubs a volunteer can pick. Deactivated chapters and hidden clubs are left out. */
export async function listJoinableClubs(filters: { type?: ClubType; districtId?: string; q?: string }) {
  const clubs = await prisma.club.findMany({
    where: {
      status: 'ACTIVE',
      deletedAt: null,
      NOT: HIDDEN_IN_APP,
      // School clubs only when asked for: app versions before 2.2.0 don't know them.
      type: filters.type ?? { not: 'SCHOOL' },
      ...(filters.districtId ? { districtId: filters.districtId } : {}),
      ...(filters.q
        ? {
            OR: [
              { name: { contains: filters.q, mode: 'insensitive' as const } },
              { university: { contains: filters.q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    },
    select: summarySelect,
    orderBy: { name: 'asc' },
  });
  return clubs.map(toSummary);
}

/**
 * Everything the app needs to decide what to show: the current club, an open
 * request, or the last rejection/removal (design: Waiting for approval, Rejected, Removed).
 */
export async function getMyClubState(userId: string) {
  const [current, pending, lastClosed, profile] = await Promise.all([
    prisma.clubMembership.findFirst({ where: { userId, status: { in: [...CURRENT] } }, include: { club: true } }),
    prisma.clubMembership.findFirst({ where: { userId, status: 'PENDING' }, include: { club: true } }),
    prisma.clubMembership.findFirst({
      where: { userId, status: { in: ['REJECTED', 'REMOVED'] } },
      orderBy: { updatedAt: 'desc' },
      include: { club: true },
    }),
    prisma.profile.findUnique({ where: { userId }, select: { independentAt: true, schoolSuggestionId: true, schoolSuggestion: { select: { name: true } } } }),
  ]);
  const without = noClubState(profile);

  let state: 'INDEPENDENT' | 'SCHOOL_REQUESTED' | 'NONE' | 'ACTIVE' | 'SUSPENDED' | 'PENDING' | 'REJECTED' | 'REMOVED' = 'NONE';
  if (current) state = current.status as 'ACTIVE' | 'SUSPENDED';
  else if (pending) state = 'PENDING';
  else if (without) state = without;
  else if (lastClosed) state = lastClosed.status as 'REJECTED' | 'REMOVED';

  const brief = (m: typeof current) =>
    m && { membershipId: m.id, clubId: m.clubId, clubName: m.club.name, clubType: m.club.type, status: m.status };
  return {
    state,
    current: brief(current),
    pendingRequest: brief(pending),
    // The school a student typed, waiting for its club.
    schoolRequest: state === 'SCHOOL_REQUESTED' ? { name: profile!.schoolSuggestion!.name } : null,
    // Only shown when the volunteer has no current club.
    lastDecision:
      !current && !pending && !without && lastClosed
        ? { ...brief(lastClosed)!, reason: lastClosed.reason, decidedAt: lastClosed.decidedAt }
        : null,
  };
}

/** Club home ("My Club" tab): club info, leaders to contact and stats. */
export async function getMyClub(userId: string) {
  const membership = await prisma.clubMembership.findFirst({
    where: { userId, status: { in: [...CURRENT] } },
  });
  if (!membership) throw new NotFoundError("You haven't joined a club yet");
  return getClubDetails(membership.clubId);
}

export async function getClubDetails(clubId: string) {
  const club = await prisma.club.findFirst({
    where: { id: clubId, deletedAt: null },
    include: {
      district: { select: { id: true, name: true } },
      _count: { select: { memberships: { where: { status: 'ACTIVE' } } } },
    },
  });
  if (!club) throw new NotFoundError('Club not found.');

  // Projects the club has run or has coming up (approved; live and finished follow the clock).
  const projectCount = await prisma.project.count({
    where: { clubId, status: 'APPROVED' },
  });

  const leaderRoles = await prisma.portalRole.findMany({
    where: { scope: 'CLUB', scopeId: clubId, portalUser: { status: 'ACTIVE' } },
    include: { portalUser: { select: { name: true, email: true, phone: true } } },
    orderBy: [{ isClubAdmin: 'desc' }, { createdAt: 'asc' }],
  });

  return {
    id: club.id,
    name: club.name,
    type: club.type,
    university: club.university,
    // University email domains that verify a student profile by email code.
    emailDomains: club.emailDomains ?? [],
    status: club.status,
    shownInApp: club.type === 'DISTRICT' || club.shownInApp,
    about: club.about,
    coverUrl: club.coverUrl,
    logoUrl: club.logoUrl,
    contactEmail: club.contactEmail,
    contactPhone: club.contactPhone,
    district: club.district,
    stats: { volunteers: club._count.memberships, projects: projectCount },
    leaders: leaderRoles.map((r) => ({
      name: r.portalUser.name,
      title: r.title,
      email: r.portalUser.email,
      phone: r.portalUser.phone,
    })),
  };
}

export interface JoinInput {
  faculty?: string;
  studyYear?: number;
  universityEmail?: string;
}

/** Shared checks before a Volunteer without a club joins one, suggests a school or goes independent. */
async function requireNoClub(userId: string, clubId?: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!user) throw new NotFoundError('We couldn’t find this account.');
  if (!user.detailsCompletedAt) throw new BadRequestError('Please fill in your details first.');
  if (user.status === 'BANNED') throw new ForbiddenError("Your account is blocked, so you can't join a club");

  const current = await prisma.clubMembership.findFirst({ where: { userId, status: { in: [...CURRENT] } } });
  if (current?.status === 'SUSPENDED') {
    throw new ForbiddenError("Your account is suspended, so you can't switch clubs");
  }
  if (current && current.clubId === clubId) throw new ConflictError("You're already in this club");
  if (current) {
    throw new ForbiddenError('Only your club leaders can move you to another club. Please contact them.');
  }

  const pending = await prisma.clubMembership.findFirst({ where: { userId, status: 'PENDING' } });
  if (pending) {
    throw new ConflictError('You already have a join request waiting. Cancel it before you pick another club.');
  }
}

/** Take part without a club: any project, any club (founder, 27 Dec 2026). They can still join a club later. */
export async function goIndependent(userId: string) {
  await requireNoClub(userId);
  await prisma.profile.update({ where: { userId }, data: { independentAt: new Date(), schoolSuggestionId: null } });
  return getMyClubState(userId);
}

/**
 * A school student's school isn't in the list: joins its club when there is one after all, otherwise
 * the name waits in the portal and the student can use the app meanwhile.
 */
export async function suggestSchool(userId: string, input: { name: string; districtId: string }) {
  await requireNoClub(userId);
  const club = await findSchoolClub(input.districtId, input.name);
  if (club?.status === 'ACTIVE' && club.shownInApp) {
    await joinClub(userId, club.id, {});
    return { status: 'ACTIVE' as const, club: { id: club.id, name: club.name } };
  }
  const saved = await saveSuggestion(userId, input.districtId, input.name);
  return { status: 'SCHOOL_REQUESTED' as const, school: saved.name };
}

/**
 * Join a club: immediate for district and university clubs alike (university students verify
 * their student profile later, see studentVerificationService).
 * Volunteers who already have a club can't switch from the app (Nish, 21 Dec 2026): club
 * changes are made in the portal (District Director "move"). Removed Volunteers pick again here.
 */
export async function joinClub(userId: string, clubId: string, input: JoinInput) {
  const club = await prisma.club.findFirst({ where: { id: clubId, deletedAt: null } });
  const hidden = !!club && club.type !== 'DISTRICT' && !club.shownInApp;
  if (!club || club.status !== 'ACTIVE' || hidden) throw new NotFoundError('This club isn’t open for new Volunteers.');

  await requireNoClub(userId, clubId);

  const isUni = club.type === 'UNIVERSITY';
  if (isUni && (!input.faculty || !input.studyYear)) {
    throw new BadRequestError('Faculty and year of study are needed to join a university club.');
  }
  // Anyone can pick a student club, whatever they chose under "I am a" before and whatever their
  // age or email (founder, 27 Dec 2026): picking it says what kind of student they are.
  const student = isUni ? ('UNIVERSITY_STUDENT' as const) : club.type === 'SCHOOL' ? ('SCHOOL_STUDENT' as const) : null;

  // University chapters too join straight away (Nish, 21 Dec 2026): no approval step. The
  // student verifies their profile later, before the certificate or a recommendation letter.
  const [created] = await prisma.$transaction([
    prisma.clubMembership.create({
      data: {
        clubId,
        userId,
        status: 'ACTIVE',
        joinedAt: new Date(),
        ...(isUni ? { faculty: input.faculty, studyYear: input.studyYear, universityEmail: input.universityEmail } : {}),
      },
    }),
    // No longer independent or waiting for a school. A student's own club takes the place of a followed one.
    prisma.profile.updateMany({
      where: { userId },
      data: { independentAt: null, schoolSuggestionId: null, ...(student ? { volunteerType: student, companyName: null, interestClubId: null } : {}) },
    }),
  ]);
  const who = (await prisma.profile.findUnique({ where: { userId }, select: { name: true } }))?.name ?? 'A volunteer';
  await notifyClubLeaders(clubId, 'VOLUNTEER_JOINED', {
    title: 'New volunteer joined',
    body: `${who} joined ${club.name}.`,
    link: `/volunteers/view/?clubId=${clubId}&id=${created.id}`,
  });
  return { status: 'ACTIVE' as const, membershipId: created.id, verifyStudent: isUni };
}

export async function cancelJoinRequest(userId: string): Promise<void> {
  const pending = await prisma.clubMembership.findFirst({ where: { userId, status: 'PENDING' } });
  if (!pending) throw new NotFoundError('No join request waiting.');
  await prisma.clubMembership.update({ where: { id: pending.id }, data: { status: 'CANCELLED', endedAt: new Date() } });
}
