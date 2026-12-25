import { prisma } from '../config/prisma';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { PortalAccess, isDistrictLevel } from './portalAccess';
import { ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { cancelUpcomingRsvps } from './participationService';

// Blacklist (requirement from the product owner, 20 Dec 2026): District Directors and above.
// A blacklisted Volunteer leaves their chapter and any Exco/board position, loses upcoming
// RSVPs, can't join a chapter or RSVP, and can't sign in to the app. District Directors of
// the same district (or the national team) can lift it.

async function currentDistrictId(userId: string) {
  const m = await prisma.clubMembership.findFirst({
    where: { userId, status: { in: ['ACTIVE', 'SUSPENDED', 'PENDING'] } },
    orderBy: { requestedAt: 'desc' },
    include: { club: { select: { districtId: true } } },
  });
  return m?.club.districtId ?? null;
}

function requireDistrict(access: PortalAccess, districtId: string | null) {
  const ok = access.national || (districtId !== null && isDistrictLevel(access, districtId));
  if (!ok) throw new ForbiddenError('Only the District Director or the national team can do this.');
}

export async function blacklistVolunteer(access: PortalAccess, userId: string, reason: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!user) throw new NotFoundError('Volunteer not found.');
  if (user.status === 'BANNED') throw new ConflictError('This Volunteer is already blacklisted.');
  const districtId = await currentDistrictId(userId);
  requireDistrict(access, districtId);
  const now = new Date();
  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: {
        status: 'BANNED',
        blacklistedAt: now,
        blacklistReason: reason,
        blacklistedById: access.portalUserId,
        blacklistDistrictId: districtId,
      },
    }),
    prisma.clubMembership.updateMany({
      where: { userId, status: { in: ['ACTIVE', 'SUSPENDED', 'PENDING'] } },
      data: { status: 'REMOVED', reason: 'Blacklisted', endedAt: now, decidedAt: now, decidedById: access.portalUserId },
    }),
    prisma.clubPosition.updateMany({
      where: { userId, status: { not: 'REMOVED' } },
      data: { status: 'REMOVED', reason: 'Blacklisted', endedAt: now, updatedById: access.portalUserId },
    }),
    // Signs them out of the app: access tokens expire within minutes and can't be refreshed.
    prisma.refreshToken.deleteMany({ where: { userId } }),
  ]);
  await cancelUpcomingRsvps(userId, now);
}

export async function liftBlacklist(access: PortalAccess, userId: string) {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!user) throw new NotFoundError('Volunteer not found.');
  if (user.status !== 'BANNED') throw new ConflictError('This Volunteer is not blacklisted.');
  requireDistrict(access, user.blacklistDistrictId);
  await prisma.user.update({
    where: { id: userId },
    data: { status: 'ACTIVE', blacklistedAt: null, blacklistReason: null, blacklistedById: null, blacklistDistrictId: null },
  });
}

export async function listBlacklist(access: PortalAccess) {
  if (!access.national && !access.districtIds.length) throw new ForbiddenError('Only District Directors and above see the blacklist.');
  const users = await prisma.user.findMany({
    where: {
      status: 'BANNED',
      deletedAt: null,
      ...(access.national ? {} : { blacklistDistrictId: { in: access.districtIds } }),
    },
    include: { memberships: verifiedMemberships, profile: true },
    orderBy: { blacklistedAt: 'desc' },
  });
  const by = await prisma.portalUser.findMany({
    where: { id: { in: users.map((u) => u.blacklistedById).filter((x): x is string => !!x) } },
    select: { id: true, name: true },
  });
  const districts = await prisma.district.findMany({
    where: { id: { in: users.map((u) => u.blacklistDistrictId).filter((x): x is string => !!x) } },
    select: { id: true, name: true },
  });
  return users.map((u) => ({
    userId: u.id,
    name: u.profile?.name ?? null,
    photoUrl: u.profile?.imageUrl ?? null,
    verified: isVerified(u),
    email: u.email,
    phone: u.phone,
    reason: u.blacklistReason,
    blacklistedAt: u.blacklistedAt,
    blacklistedBy: by.find((b) => b.id === u.blacklistedById)?.name ?? null,
    districtName: districts.find((d) => d.id === u.blacklistDistrictId)?.name ?? null,
  }));
}
