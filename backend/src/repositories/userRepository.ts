import { verifiedMemberships } from '../utils/verified';
import { Prisma, UserStatus, UserTier, VolunteerType } from '@prisma/client';
import { prisma } from '../config/prisma';
import { noClubStateOf } from '../services/noClub';

export interface Pagination {
  page: number;
  pageSize: number;
}

export interface ListUsersFilters {
  status?: UserStatus;
  tier?: UserTier;
}

const NOT_DELETED: Prisma.UserWhereInput = { deletedAt: null };

export async function findUserWithProfile(userId: string) {
  return prisma.user.findFirst({
    where: { id: userId, ...NOT_DELETED },
    include: {
      memberships: verifiedMemberships,
      profile: {
        include: {
          achievements: { include: { achievement: true } },
          interestClub: { select: { id: true, name: true, university: true, logoUrl: true, status: true, deletedAt: true } },
        },
      },
    },
  });
}

export async function findUserById(userId: string) {
  return prisma.user.findFirst({ where: { id: userId, ...NOT_DELETED } });
}

export async function updateProfile(
  userId: string,
  data: { name?: string; bio?: string; imageUrl?: string; volunteerType?: VolunteerType; companyName?: string | null; skills?: string[]; interests?: string[]; interestClubId?: string | null },
) {
  return prisma.profile.update({ where: { userId }, data });
}

export async function findUserByPhone(phone: string) {
  return prisma.user.findUnique({ where: { phone } });
}

export async function updatePhone(userId: string, phone: string) {
  return prisma.user.update({ where: { id: userId }, data: { phone } });
}

/** Has ever been in a club, or was turned down by one. A request they withdrew or still wait for doesn't count. */
export async function hasJoinedClub(userId: string) {
  if (await noClubStateOf(userId)) return true; // taking part without a club: their details are final too
  return !!(await prisma.clubMembership.findFirst({ where: { userId, status: { notIn: ['PENDING', 'CANCELLED'] } }, select: { id: true } }));
}

/** Onboarding "Your details": saves the details and locks the name (it prints on the certificate). */
export async function completeDetails(
  userId: string,
  data: { name: string; phone: string; birthday: Date; imageUrl?: string; volunteerType?: VolunteerType; companyName?: string; skills?: string[]; interests?: string[]; interestClubId?: string | null },
) {
  const now = new Date();
  return prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { phone: data.phone, detailsCompletedAt: now } }),
    prisma.profile.update({
      where: { userId },
      data: {
        name: data.name,
        birthday: data.birthday,
        imageUrl: data.imageUrl,
        nameLockedAt: now,
        volunteerType: data.volunteerType,
        companyName: data.volunteerType === 'CORPORATE' ? data.companyName : null,
        skills: data.skills,
        interests: data.interests,
        interestClubId: data.interestClubId ?? null,
      },
    }),
  ]);
}

export async function updateStatus(userId: string, status: UserStatus) {
  return prisma.user.update({ where: { id: userId }, data: { status } });
}

export async function updateTier(userId: string, tier: UserTier) {
  return prisma.profile.update({ where: { userId }, data: { tier } });
}

export async function softDeleteUser(userId: string) {
  return prisma.user.update({
    where: { id: userId },
    data: { deletedAt: new Date(), status: 'SUSPENDED' },
  });
}

export async function listUsers(pagination: Pagination, filters: ListUsersFilters) {
  const where: Prisma.UserWhereInput = {
    ...NOT_DELETED,
    ...(filters.status ? { status: filters.status } : {}),
    ...(filters.tier ? { profile: { tier: filters.tier } } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.user.findMany({
      where,
      include: { profile: true },
      orderBy: { createdAt: 'desc' },
      skip: (pagination.page - 1) * pagination.pageSize,
      take: pagination.pageSize,
    }),
    prisma.user.count({ where }),
  ]);

  return { items, total };
}

export async function searchUsers(query: string, pagination: Pagination) {
  const where: Prisma.UserWhereInput = {
    ...NOT_DELETED,
    OR: [
      { email: { contains: query, mode: 'insensitive' } },
      { phone: { contains: query, mode: 'insensitive' } },
      { profile: { name: { contains: query, mode: 'insensitive' } } },
    ],
  };

  const [items, total] = await Promise.all([
    prisma.user.findMany({
      where,
      include: { profile: true },
      orderBy: { createdAt: 'desc' },
      skip: (pagination.page - 1) * pagination.pageSize,
      take: pagination.pageSize,
    }),
    prisma.user.count({ where }),
  ]);

  return { items, total };
}
