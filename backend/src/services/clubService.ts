import { ClubType, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { CurrentClub, earlierVerification, leaveClub, tellOldClub } from './changeClub';
import { NOW_IN_A_CLUB, noClubState } from './noClub';
import { notifyClubLeaders } from './notificationService';
import { findSchoolClub, requireSchoolAge, saveSuggestion } from './schoolService';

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
    prisma.profile.findUnique({ where: { userId }, select: { independentAt: true, schoolSuggestionId: true, noClubSuspendedAt: true, schoolSuggestion: { select: { name: true } } } }),
  ]);
  const without = noClubState(profile);

  let state: 'INDEPENDENT' | 'SCHOOL_REQUESTED' | 'NONE' | 'ACTIVE' | 'SUSPENDED' | 'PENDING' | 'REJECTED' | 'REMOVED' = 'NONE';
  if (current) state = current.status as 'ACTIVE' | 'SUSPENDED';
  else if (pending) state = 'PENDING';
  else if (without) state = profile?.noClubSuspendedAt ? 'SUSPENDED' : without;
  else if (lastClosed) state = lastClosed.status as 'REJECTED' | 'REMOVED';

  const brief = (m: typeof current) =>
    m && { membershipId: m.id, clubId: m.clubId, clubName: m.club.name, clubType: m.club.type, status: m.status };
  return {
    state,
    current: brief(current),
    pendingRequest: brief(pending),
    // The school a student typed, waiting for its club. They may be in another club meanwhile.
    schoolRequest: profile?.schoolSuggestion ? { name: profile.schoolSuggestion.name } : null,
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

/**
 * Shared checks before a Volunteer picks a club, suggests a school or goes independent. Returns the club
 * they are in now, if any: Volunteers change club themselves, at any time and between any kinds of
 * club (founder, 27 Dec 2026).
 */
async function requireCanChoose(userId: string, clubId?: string): Promise<CurrentClub | null> {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null }, include: { profile: { select: { noClubSuspendedAt: true } } } });
  if (!user) throw new NotFoundError('We couldn’t find this account.');
  if (!user.detailsCompletedAt) throw new BadRequestError('Please fill in your details first.');
  if (user.status === 'BANNED') throw new ForbiddenError("Your account is blocked, so you can't join a club");

  const current = await prisma.clubMembership.findFirst({ where: { userId, status: { in: [...CURRENT] } }, include: { club: { select: { name: true } } } });
  if (current?.status === 'SUSPENDED' || (!current && user.profile?.noClubSuspendedAt)) {
    throw new ForbiddenError("Your account is suspended, so you can't change club");
  }
  if (current && current.clubId === clubId) throw new ConflictError("You're already in this club");

  const pending = await prisma.clubMembership.findFirst({ where: { userId, status: 'PENDING' } });
  if (pending) {
    throw new ConflictError('You already have a join request waiting. Cancel it before you pick another club.');
  }
  return current && { id: current.id, clubId: current.clubId, clubName: current.club.name };
}

/** Take part without a club: any project, any club (founder, 27 Dec 2026). They can still join a club later. */
export async function goIndependent(userId: string) {
  const from = await requireCanChoose(userId);
  await prisma.$transaction(async (tx) => {
    if (from) await leaveClub(tx, userId, from, 'Became an independent Volunteer');
    await tx.profile.update({ where: { userId }, data: { independentAt: new Date(), schoolSuggestionId: null } });
  });
  if (from) await tellOldClub(userId, from, 'is now an independent Volunteer');
  return getMyClubState(userId);
}

/**
 * A school student's school isn't in the list: joins its club when there is one after all, otherwise
 * the name waits in the portal and the student can use the app meanwhile. Someone who is in a club
 * stays in it until the school's club opens.
 */
export async function suggestSchool(userId: string, input: { name: string; districtId: string }) {
  const from = await requireCanChoose(userId);
  await requireSchoolAge(userId);
  const club = await findSchoolClub(input.districtId, input.name);
  if (club?.status === 'ACTIVE' && club.shownInApp) {
    await joinClub(userId, club.id, {});
    return { status: 'ACTIVE' as const, club: { id: club.id, name: club.name } };
  }
  const saved = await saveSuggestion(userId, input.districtId, input.name, !!from);
  return { status: 'SCHOOL_REQUESTED' as const, school: saved.name };
}

/**
 * Join a club, or change to it from another one: immediate for every kind of club (university
 * students verify their student profile later, see studentVerificationService). Marks, gems, history
 * and projects they said yes to stay as they are; see changeClub.ts for what a change does.
 */
export async function joinClub(userId: string, clubId: string, input: JoinInput) {
  const club = await prisma.club.findFirst({ where: { id: clubId, deletedAt: null } });
  const hidden = !!club && club.type !== 'DISTRICT' && !club.shownInApp;
  if (!club || club.status !== 'ACTIVE' || hidden) throw new NotFoundError('This club isn’t open for new Volunteers.');

  const from = await requireCanChoose(userId, clubId);
  if (club.type === 'SCHOOL') await requireSchoolAge(userId);

  const isUni = club.type === 'UNIVERSITY';
  if (isUni && (!input.faculty || !input.studyYear)) {
    throw new BadRequestError('Faculty and year of study are needed to join a university club.');
  }
  // Anyone can pick a university club, and anyone up to 18 a school club, whatever they chose under
  // "I am a" before and whatever their email (founder, 27 Dec 2026): picking it says what kind of student they are.
  const student = isUni ? ('UNIVERSITY_STUDENT' as const) : club.type === 'SCHOOL' ? ('SCHOOL_STUDENT' as const) : null;

  const created = await prisma.$transaction(async (tx) => {
    if (from) await leaveClub(tx, userId, from, `Moved to ${club.name}`);
    const membership = await tx.clubMembership.create({
      data: {
        clubId,
        userId,
        status: 'ACTIVE',
        joinedAt: new Date(),
        previousClubId: from?.clubId,
        ...(isUni ? { faculty: input.faculty, studyYear: input.studyYear, universityEmail: input.universityEmail, ...(await earlierVerification(tx, userId, clubId)) } : {}),
      },
    });
    // No longer independent or waiting for a school. A student's own club takes the place of a followed one.
    await tx.profile.updateMany({
      where: { userId },
      data: { ...NOW_IN_A_CLUB, ...(student ? { volunteerType: student, companyName: null, interestClubId: null } : {}) },
    });
    return membership;
  });
  const who = (await prisma.profile.findUnique({ where: { userId }, select: { name: true } }))?.name ?? 'A volunteer';
  await notifyClubLeaders(clubId, 'VOLUNTEER_JOINED', {
    title: 'New volunteer joined',
    body: from ? `${who} moved from ${from.clubName} to ${club.name}.` : `${who} joined ${club.name}.`,
    link: `/volunteers/view/?clubId=${clubId}&id=${created.id}`,
  });
  if (from) await tellOldClub(userId, from, `moved to ${club.name}`);
  return { status: 'ACTIVE' as const, membershipId: created.id, verifyStudent: isUni && created.verifyStatus !== 'VERIFIED' };
}

/** Withdraws an open join request, or the wait for a school's club by someone who is in another club. */
export async function cancelJoinRequest(userId: string): Promise<void> {
  const pending = await prisma.clubMembership.findFirst({ where: { userId, status: 'PENDING' } });
  if (!pending) {
    const inClub = await prisma.clubMembership.count({ where: { userId, status: { in: [...CURRENT] } } });
    const { count } = inClub ? await prisma.profile.updateMany({ where: { userId, schoolSuggestionId: { not: null } }, data: { schoolSuggestionId: null } }) : { count: 0 };
    if (!count) throw new NotFoundError('No join request waiting.');
    return;
  }
  await prisma.clubMembership.update({ where: { id: pending.id }, data: { status: 'CANCELLED', endedAt: new Date() } });
}
