import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { earlierVerification } from './changeClub';
import { feedStatus, saveFeedVisibility } from './feedService';
import { gemsForLeaders } from './gemService';
import { NOW_IN_A_CLUB, TAKES_PART_WITHOUT_CLUB, WITHOUT_CLUB, noClubState } from './noClub';
import { notifyClubLeaders, notifyVolunteers } from './notificationService';
import { certificatePdf, pointsForLeaders } from './pointsService';
import { PortalAccess } from './portalAccess';
import { positionsForUser } from './positionService';
import { requireSchoolAge } from './schoolService';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { verificationOf } from './volunteerVerificationService';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';

// Independent Volunteers in the portal (founder, 28 Dec 2026): everyone without a club is one group,
// looked after by the head office (national team and super admins) the way a club's leaders look after
// theirs. It isn't a club record: a club needs a district, and would change club and district numbers.

/** Someone who finished sign-up and hasn't chosen a club becomes independent after this long. */
const CHOOSING_TIME = 24 * 60 * 60 * 1000;

function requireHeadOffice(access: PortalAccess) {
  if (!access.national) throw new ForbiddenError('Only the head office looks after Volunteers without a club.');
}

async function load(access: PortalAccess, userId: string) {
  requireHeadOffice(access);
  const user = await prisma.user.findFirst({
    where: { ...WITHOUT_CLUB, id: userId },
    include: { profile: { include: { interestClub: { select: { name: true } }, schoolSuggestion: { select: { name: true } } } } },
  });
  if (user?.profile) return { ...user, profile: user.profile };
  const m = await prisma.clubMembership.findFirst({ where: { userId, status: { in: ['ACTIVE', 'SUSPENDED'] } }, select: { club: { select: { name: true } } } });
  throw new NotFoundError(m ? `This Volunteer is now in ${m.club.name}. Open them from the Volunteers list.` : 'Volunteer not found.');
}

type Loaded = Awaited<ReturnType<typeof load>>;

function requireTakingPart(user: Loaded) {
  if (user.status === 'BANNED') throw new ConflictError('This Volunteer is blacklisted. Lift the blacklist first.');
  if (!noClubState(user.profile)) throw new ConflictError('Make this Volunteer independent first, or place them in a club.');
}

/** Their page in the portal. The fields have the same names as for a Volunteer in a club. */
export async function getWithoutClub(access: PortalAccess, userId: string) {
  const user = await load(access, userId);
  const p = user.profile;
  const [last, waiting, memberships, verification, positions, feed] = await Promise.all([
    prisma.clubMembership.findFirst({
      where: { userId, status: { in: ['LEFT', 'REMOVED', 'REJECTED'] } },
      orderBy: { updatedAt: 'desc' },
      select: { status: true, reason: true, endedAt: true, club: { select: { name: true } } },
    }),
    prisma.clubMembership.count({ where: { userId, status: 'PENDING' } }),
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { verifiedAt: true, memberships: verifiedMemberships } }),
    verificationOf(userId),
    positionsForUser(userId),
    feedStatus(userId),
  ]);
  const noClub = noClubState(p);
  return {
    userId,
    noClub,
    status: !noClub ? null : p.noClubSuspendedAt ? ('SUSPENDED' as const) : ('ACTIVE' as const),
    suspendedAt: p.noClubSuspendedAt,
    reason: p.noClubSuspendReason,
    schoolName: p.schoolSuggestion?.name ?? null,
    registeredAt: user.createdAt,
    // Someone a club removed or rejected doesn't become independent by themselves.
    lastClub: last && { name: last.club.name, status: last.status, reason: last.reason, endedAt: last.endedAt },
    joinRequestWaiting: waiting > 0,
    name: p.name,
    photoUrl: p.imageUrl,
    verified: isVerified(memberships),
    email: user.email,
    phone: user.phone,
    volunteerType: p.volunteerType,
    companyName: p.companyName,
    interestUniversity: p.interestClub?.name ?? null,
    verification,
    positions,
    feed,
    blacklisted: user.status === 'BANNED',
    blacklistReason: user.blacklistReason,
  };
}

export async function pointsWithoutClub(access: PortalAccess, userId: string) {
  await load(access, userId);
  return pointsForLeaders(userId);
}

export async function gemsWithoutClub(access: PortalAccess, userId: string) {
  await load(access, userId);
  return gemsForLeaders(access, userId);
}

export async function certificateWithoutClub(access: PortalAccess, userId: string) {
  await load(access, userId);
  return certificatePdf(userId);
}

export async function feedWithoutClub(access: PortalAccess, userId: string, input: { show: boolean; reason?: string }) {
  await load(access, userId);
  return saveFeedVisibility(access, userId, input);
}

/** Numbers above the Independent list. */
export async function withoutClubSummary(access: PortalAccess) {
  requireHeadOffice(access);
  const group = { ...WITHOUT_CLUB, status: { not: 'BANNED' } } satisfies Prisma.UserWhereInput;
  const [total, waitingForSchool, suspended, gemClaims] = await Promise.all([
    prisma.user.count({ where: group }),
    prisma.user.count({ where: { ...group, profile: { schoolSuggestionId: { not: null } } } }),
    prisma.user.count({ where: { ...group, profile: { noClubSuspendedAt: { not: null } } } }),
    prisma.gemClaim.count({ where: { clubId: null, status: 'WAITING' } }),
  ]);
  return { total, waitingForSchool, suspended, gemClaims };
}

// ---------- what the head office can do ----------

export async function suspendWithoutClub(access: PortalAccess, userId: string, reason?: string) {
  requireTakingPart(await load(access, userId));
  const { count } = await prisma.profile.updateMany({
    where: { userId, noClubSuspendedAt: null },
    data: { noClubSuspendedAt: new Date(), noClubSuspendReason: reason ?? null, noClubSuspendedById: access.portalUserId },
  });
  if (!count) throw new ConflictError('This Volunteer is already suspended.');
  // The app's own text says "contact your club's leaders", so this says who it is for them.
  await notifyVolunteers([userId], 'MEMBERSHIP_UPDATE', {
    title: 'Your account is suspended',
    body: `${reason ? `Reason: ${reason}. ` : ''}Please contact the ZeroPlastic head office.`,
    link: 'club',
  });
}

export async function activateWithoutClub(access: PortalAccess, userId: string) {
  await load(access, userId);
  const { count } = await prisma.profile.updateMany({
    where: { userId, noClubSuspendedAt: { not: null } },
    data: { noClubSuspendedAt: null, noClubSuspendReason: null, noClubSuspendedById: null },
  });
  if (!count) throw new ConflictError('This Volunteer isn’t suspended.');
  await notifyVolunteers([userId], 'MEMBERSHIP_UPDATE', { title: 'Your account is active again', body: 'You can join projects and claim gems.', link: 'club' });
}

const INDEPENDENT_NOW = {
  title: 'You’re an independent Volunteer',
  body: 'You can join any project now. Want a club? Choose one any time in Profile.',
  link: 'club',
};

/** For someone a club removed or rejected, or who is still choosing. */
export async function makeIndependent(access: PortalAccess, userId: string) {
  const user = await load(access, userId);
  if (user.status === 'BANNED') throw new ConflictError('This Volunteer is blacklisted. Lift the blacklist first.');
  if (noClubState(user.profile)) throw new ConflictError('This Volunteer already takes part without a club.');
  await prisma.$transaction([
    prisma.clubMembership.updateMany({ where: { userId, status: 'PENDING' }, data: { status: 'CANCELLED', endedAt: new Date() } }),
    prisma.profile.update({ where: { userId }, data: { independentAt: new Date() } }),
  ]);
  await notifyVolunteers([userId], 'MEMBERSHIP_UPDATE', INDEPENDENT_NOW);
}

/** Places someone in a club, in any district. Like joining it themselves: marks, gems and RSVPs stay. */
export async function placeInClub(access: PortalAccess, userId: string, clubId: string) {
  const user = await load(access, userId);
  if (user.status === 'BANNED') throw new ConflictError('This Volunteer is blacklisted. Lift the blacklist first.');
  const club = await prisma.club.findFirst({ where: { id: clubId, status: 'ACTIVE', deletedAt: null } });
  if (!club) throw new BadRequestError('Pick an open club.');
  if (club.type === 'SCHOOL') await requireSchoolAge(userId);
  const student = club.type === 'UNIVERSITY' ? ('UNIVERSITY_STUDENT' as const) : club.type === 'SCHOOL' ? ('SCHOOL_STUDENT' as const) : null;
  const suspended = !!user.profile.noClubSuspendedAt;
  const now = new Date();
  const membership = await prisma
    .$transaction(async (tx) => {
      await tx.clubMembership.updateMany({ where: { userId, status: 'PENDING' }, data: { status: 'CANCELLED', endedAt: now } });
      const created = await tx.clubMembership.create({
        data: {
          clubId,
          userId,
          status: suspended ? 'SUSPENDED' : 'ACTIVE',
          reason: user.profile.noClubSuspendReason,
          joinedAt: now,
          decidedAt: now,
          decidedById: access.portalUserId,
          ...(club.type === 'UNIVERSITY' ? await earlierVerification(tx, userId, clubId) : {}),
        },
      });
      await tx.profile.update({
        where: { userId },
        data: { ...NOW_IN_A_CLUB, ...(student ? { volunteerType: student, companyName: null, interestClubId: null } : {}) },
      });
      return created;
    })
    .catch((err) => {
      // One current club per Volunteer: they joined one themselves at the same moment.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictError('This Volunteer has just joined a club.');
      throw err;
    });
  const link = `/volunteers/view/?clubId=${clubId}&id=${membership.id}`;
  await Promise.all([
    notifyVolunteers([userId], 'MEMBERSHIP_UPDATE', { title: `Welcome to ${club.name}`, body: 'The ZeroPlastic head office added you to this club. You can change club any time in Profile.', link: 'club' }),
    notifyClubLeaders(clubId, 'VOLUNTEER_JOINED', { title: 'New volunteer joined', body: `The head office added ${user.profile.name ?? 'a Volunteer'} to ${club.name}.`, link }),
  ]);
  return { clubId, membershipId: membership.id };
}

/**
 * Runs with the reminders. Someone who finished sign-up and hasn't chosen a club for a day can take
 * part as an independent Volunteer. Not those with an open request, or whom a club removed or
 * rejected: for them the head office decides.
 */
export async function settleWithoutClub(now = new Date()) {
  const since = new Date(now.getTime() - CHOOSING_TIME);
  await prisma.profile.updateMany({
    where: {
      NOT: TAKES_PART_WITHOUT_CLUB,
      // Also waits a day after their school was dismissed and they were asked to choose again.
      updatedAt: { lt: since },
      user: {
        deletedAt: null,
        status: 'ACTIVE',
        detailsCompletedAt: { lt: since },
        memberships: { none: { status: { in: ['ACTIVE', 'SUSPENDED', 'PENDING', 'REMOVED', 'REJECTED'] } } },
      },
    },
    data: { independentAt: now },
  });
  const rows = await prisma.profile.findMany({ where: { independentAt: now }, select: { userId: true } });
  if (!rows.length) return 0;
  await notifyVolunteers(rows.map((r) => r.userId), 'MEMBERSHIP_UPDATE', INDEPENDENT_NOW, { push: false });
  logger.info(`${rows.length} Volunteer(s) without a club became independent`);
  return rows.length;
}
