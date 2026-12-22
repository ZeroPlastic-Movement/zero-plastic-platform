import { CAUSES, SKILLS, cleanTags, normalizePhone } from '../utils/discover';
import { useInviteCode } from './inviteService';
import { checkProfileComplete, giveWelcomeBonus } from './gemActivityService';
import { UserStatus, UserTier, VolunteerType } from '@prisma/client';
import * as userRepository from '../repositories/userRepository';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { prisma } from '../config/prisma';

export interface UserProfileDto {
  id: string;
  email: string | null;
  phone: string | null;
  status: UserStatus;
  detailsCompleted: boolean;
  profile: {
    name: string | null;
    nameLocked: boolean;
    birthday: Date | null;
    bio: string | null;
    imageUrl: string | null;
    tier: UserTier;
    volunteerType: VolunteerType | null;
    companyName: string | null;
    skills: string[];
    interests: string[];
    achievements: Array<{ key: string; name: string; description: string | null; earnedAt: Date }>;
  } | null;
}

export interface UserSummaryDto {
  id: string;
  email: string | null;
  phone: string | null;
  status: UserStatus;
  name: string | null;
  tier: UserTier | null;
}

export interface PagedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

type UserWithProfile = NonNullable<Awaited<ReturnType<typeof userRepository.findUserWithProfile>>>;
type UserWithBasicProfile = Awaited<ReturnType<typeof userRepository.listUsers>>['items'][number];

function toProfileDto(user: UserWithProfile): UserProfileDto {
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    status: user.status,
    detailsCompleted: Boolean(user.detailsCompletedAt),
    profile: user.profile
      ? {
          name: user.profile.name,
          nameLocked: Boolean(user.profile.nameLockedAt),
          birthday: user.profile.birthday,
          bio: user.profile.bio,
          imageUrl: user.profile.imageUrl,
          tier: user.profile.tier,
          volunteerType: user.profile.volunteerType,
          companyName: user.profile.companyName,
          skills: user.profile.skills ?? [],
          interests: user.profile.interests ?? [],
          achievements: user.profile.achievements.map((entry) => ({
            key: entry.achievement.key,
            name: entry.achievement.name,
            description: entry.achievement.description,
            earnedAt: entry.earnedAt,
          })),
        }
      : null,
  };
}

function toSummaryDto(user: UserWithBasicProfile): UserSummaryDto {
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    status: user.status,
    name: user.profile?.name ?? null,
    tier: user.profile?.tier ?? null,
  };
}

export async function getProfile(userId: string): Promise<UserProfileDto> {
  const user = await userRepository.findUserWithProfile(userId);
  if (!user) {
    throw new NotFoundError('We couldn’t find this account.');
  }
  return toProfileDto(user);
}

export async function updateProfile(
  userId: string,
  input: {
    name?: string;
    bio?: string;
    imageUrl?: string;
    phone?: string;
    phoneCountry?: string;
    volunteerType?: VolunteerType;
    companyName?: string;
    skills?: string[];
    interests?: string[];
  },
): Promise<UserProfileDto> {
  const existing = await userRepository.findUserWithProfile(userId);
  if (!existing) {
    throw new NotFoundError('We couldn’t find this account.');
  }

  // Email changes need a verification step (not built yet): an unverified email could
  // otherwise be linked to someone else's Google/Apple sign-in.
  const { phone: rawPhone, phoneCountry, skills, interests, ...rest } = input;
  const phone = rawPhone ? normalizePhone(rawPhone, phoneCountry) : undefined;
  const profileFields = {
    ...rest,
    ...(skills ? { skills: cleanTags(skills, SKILLS) } : {}),
    ...(interests ? { interests: cleanTags(interests, CAUSES) } : {}),
    // Company is only kept for corporate Volunteers.
    ...(rest.volunteerType && rest.volunteerType !== 'CORPORATE' ? { companyName: null } : {}),
  };
  if (rest.volunteerType === 'CORPORATE' && !rest.companyName && !existing.profile?.companyName) {
    throw new BadRequestError('Enter your company name.');
  }
  if (profileFields.name !== undefined && existing.profile?.nameLockedAt && profileFields.name !== existing.profile.name) {
    throw new BadRequestError('Your name can\'t be changed because it prints on your certificate.');
  }
  if (phone && phone !== existing.phone) {
    const taken = await userRepository.findUserByPhone(phone);
    if (taken && taken.id !== userId) throw new ConflictError('This mobile number is already used by another account.');
    await userRepository.updatePhone(userId, phone);
  }
  if (Object.keys(profileFields).length > 0) {
    await userRepository.updateProfile(userId, profileFields);
  }
  // "Complete volunteer profile" gems, once everything is filled in.
  if (existing.detailsCompletedAt) await checkProfileComplete(userId);
  return getProfile(userId);
}

/** Onboarding step "Your details" (design: Onboarding 5). Can only be done once. */
export async function completeDetails(
  userId: string,
  input: {
    name: string;
    phone: string;
    phoneCountry?: string;
    birthday: Date;
    imageUrl?: string;
    volunteerType?: VolunteerType;
    companyName?: string;
    inviteCode?: string;
    skills?: string[];
    interests?: string[];
  },
): Promise<UserProfileDto> {
  const existing = await userRepository.findUserById(userId);
  if (!existing) {
    throw new NotFoundError('We couldn’t find this account.');
  }
  if (existing.detailsCompletedAt) {
    throw new ConflictError('Your details are already saved. You can change them in your profile.');
  }
  // Any country; numbers without a country code are read as Sri Lankan by default.
  const phone = normalizePhone(input.phone, input.phoneCountry);
  const taken = await userRepository.findUserByPhone(phone);
  if (taken && taken.id !== userId) {
    throw new ConflictError('This mobile number is already used by another account.');
  }
  const { inviteCode, phoneCountry: _country, skills, interests, ...rest } = input;
  const details = {
    ...rest,
    phone,
    ...(skills ? { skills: cleanTags(skills, SKILLS) } : {}),
    ...(interests ? { interests: cleanTags(interests, CAUSES) } : {}),
  };
  // A friend's invite code, if given, is checked before anything is saved.
  if (inviteCode) await useInviteCode(userId, inviteCode);
  await userRepository.completeDetails(userId, details);
  await giveWelcomeBonus(userId);
  await checkProfileComplete(userId);
  logger.info(`Volunteer completed details: ${userId}`);
  return getProfile(userId);
}

export async function listUsers(
  pagination: { page: number; pageSize: number },
  filters: { status?: UserStatus; tier?: UserTier },
): Promise<PagedResult<UserSummaryDto>> {
  const { items, total } = await userRepository.listUsers(pagination, filters);
  return {
    items: items.map(toSummaryDto),
    total,
    page: pagination.page,
    pageSize: pagination.pageSize,
  };
}

export async function searchUsers(
  query: string,
  pagination: { page: number; pageSize: number },
): Promise<PagedResult<UserSummaryDto>> {
  const { items, total } = await userRepository.searchUsers(query, pagination);
  return {
    items: items.map(toSummaryDto),
    total,
    page: pagination.page,
    pageSize: pagination.pageSize,
  };
}

export async function suspendUser(userId: string): Promise<void> {
  const user = await userRepository.findUserById(userId);
  if (!user) {
    throw new NotFoundError('We couldn’t find this account.');
  }
  await userRepository.updateStatus(userId, 'SUSPENDED');
  logger.info(`User suspended: ${userId}`);
}

export async function activateUser(userId: string): Promise<void> {
  const user = await userRepository.findUserById(userId);
  if (!user) {
    throw new NotFoundError('We couldn’t find this account.');
  }
  await userRepository.updateStatus(userId, 'ACTIVE');
  logger.info(`User activated: ${userId}`);
}

/**
 * Manual for now. Automatic progression needs real points/activity data,
 * which doesn't exist yet — that belongs with the future Projects/Attendance module.
 */
export async function setTier(userId: string, tier: UserTier): Promise<void> {
  const user = await userRepository.findUserById(userId);
  if (!user) {
    throw new NotFoundError('We couldn’t find this account.');
  }
  await userRepository.updateTier(userId, tier);
  logger.info(`Tier for user ${userId} set to ${tier}`);
}

export async function deleteUser(userId: string): Promise<void> {
  const user = await userRepository.findUserById(userId);
  if (!user) {
    throw new NotFoundError('We couldn’t find this account.');
  }
  await userRepository.softDeleteUser(userId);
  logger.info(`User soft-deleted: ${userId}`);
}

/**
 * Volunteer deletes their own account from the app (My Profile, "Delete my account"; also an
 * App Store and Play Store rule). Personal details are wiped and sign-in stops for good. Points,
 * attendance and gem records stay, without a name, so chapter totals don't change. Signing in again
 * with the same email starts a new, empty account.
 */
export async function deleteOwnAccount(userId: string, now = new Date()): Promise<void> {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!user) throw new NotFoundError('We couldn’t find this account.');
  await prisma.$transaction([
    prisma.rsvp.deleteMany({ where: { userId, project: { startAt: { gt: now } } } }),
    prisma.clubMembership.updateMany({
      where: { userId, status: { in: ['ACTIVE', 'SUSPENDED'] } },
      data: { status: 'LEFT', decidedAt: now },
    }),
    prisma.clubMembership.updateMany({ where: { userId, status: 'PENDING' }, data: { status: 'CANCELLED', decidedAt: now } }),
    prisma.authIdentity.deleteMany({ where: { userId } }),
    prisma.refreshToken.deleteMany({ where: { userId } }),
    prisma.pushToken.deleteMany({ where: { userId } }),
    prisma.profile.updateMany({
      where: { userId },
      data: { name: 'Deleted Volunteer', imageUrl: null, birthday: null, bio: null, companyName: null, skills: [], interests: [] },
    }),
    prisma.user.update({
      where: { id: userId },
      data: { email: null, phone: null, deletedAt: now, status: 'SUSPENDED', inviteCode: null },
    }),
  ]);
  logger.info(`Volunteer deleted their own account: ${userId}`);
}
