import { isTooYoung } from '../utils/age';
import { isVerified } from '../utils/verified';
import { formatVolunteerNumber, giveNumber } from './volunteerNumberService';
import { autoLink, eraseOldRecords } from './oldAppService';
import { CAUSES, SKILLS, cleanTags, normalizePhone } from '../utils/discover';
import { isInvitedWith, useInviteCode } from './inviteService';
import { checkProfileComplete, giveWelcomeBonus } from './gemActivityService';
import { UserStatus, UserTier, VolunteerType } from '@prisma/client';
import * as userRepository from '../repositories/userRepository';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';
import { NOW_IN_A_CLUB } from './noClub';
import { needsEmail } from '../utils/hiddenEmail';
import { logger } from '../utils/logger';
import { prisma } from '../config/prisma';

export interface UserProfileDto {
  id: string;
  email: string | null;
  /** Hidden by Apple, or missing: the app offers to add a normal email. */
  needsEmail: boolean;
  phone: string | null;
  status: UserStatus;
  detailsCompleted: boolean;
  /** Verified tick on the profile picture. */
  verified: boolean;
  /** Order of joining the movement, e.g. ZP-00024. Null until sign-up is finished. */
  volunteerNumber: string | null;
  profile: {
    name: string | null;
    /** Printed on the certificate instead of `name`, when they chose another one. */
    certificateName: string | null;
    birthday: Date | null;
    bio: string | null;
    imageUrl: string | null;
    tier: UserTier;
    volunteerType: VolunteerType | null;
    companyName: string | null;
    skills: string[];
    interests: string[];
    /** Interest university of a Volunteer who isn't a student. */
    interestClub: { id: string; name: string; university: string | null; logoUrl: string | null } | null;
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

/** A deactivated university club is no longer shown (it has no projects either). */
function interestClubDto(club: NonNullable<UserWithProfile['profile']>['interestClub']) {
  if (!club || club.deletedAt || club.status !== 'ACTIVE') return null;
  return { id: club.id, name: club.name, university: club.university, logoUrl: club.logoUrl };
}

const isStudent = (type: VolunteerType | null | undefined) => type === 'UNIVERSITY_STUDENT' || type === 'SCHOOL_STUDENT';

/** Interest university: an open university club, chosen by a Volunteer who isn't a student, or who is independent. */
async function checkInterestClub(userId: string, clubId: string, type: VolunteerType | null | undefined, independent = false) {
  if (isStudent(type) && !independent) {
    throw new BadRequestError('Students join their own club, so they can’t choose an interest university.');
  }
  const club = await prisma.club.findFirst({
    where: { id: clubId, type: 'UNIVERSITY', status: 'ACTIVE', shownInApp: true, deletedAt: null },
    select: { id: true },
  });
  if (!club) throw new NotFoundError('We couldn’t find this university. Please choose another one.');
  const inUniversityClub = await prisma.clubMembership.count({
    where: { userId, status: { in: ['ACTIVE', 'SUSPENDED'] }, club: { type: 'UNIVERSITY' } },
  });
  if (inUniversityClub) throw new BadRequestError('You’re already in a university club.');
}

async function toProfileDto(user: UserWithProfile): Promise<UserProfileDto> {
  return {
    id: user.id,
    email: user.email,
    needsEmail: await needsEmail(user),
    phone: user.phone,
    status: user.status,
    detailsCompleted: Boolean(user.detailsCompletedAt),
    verified: isVerified(user),
    volunteerNumber: formatVolunteerNumber(user.volunteerNumber),
    profile: user.profile
      ? {
          name: user.profile.name,
          certificateName: user.profile.certificateName ?? null,
          birthday: user.profile.birthday,
          bio: user.profile.bio,
          imageUrl: user.profile.imageUrl,
          tier: user.profile.tier,
          volunteerType: user.profile.volunteerType,
          companyName: user.profile.companyName,
          skills: user.profile.skills ?? [],
          interests: user.profile.interests ?? [],
          interestClub: interestClubDto(user.profile.interestClub),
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
    certificateName?: string | null;
    bio?: string;
    imageUrl?: string;
    phone?: string;
    phoneCountry?: string;
    volunteerType?: VolunteerType;
    companyName?: string;
    skills?: string[];
    interests?: string[];
    interestClubId?: string | null;
  },
): Promise<UserProfileDto> {
  const existing = await userRepository.findUserWithProfile(userId);
  if (!existing) {
    throw new NotFoundError('We couldn’t find this account.');
  }

  // Email changes need a verification step (not built yet): an unverified email could
  // otherwise be linked to someone else's Google/Apple sign-in.
  const { phone: rawPhone, phoneCountry, skills, interests, certificateName, ...rest } = input;
  const phone = rawPhone ? normalizePhone(rawPhone, phoneCountry) : undefined;
  const profileFields = {
    ...rest,
    // Emptied: the certificate prints the profile name again.
    ...(certificateName !== undefined ? { certificateName: certificateName || null } : {}),
    ...(skills ? { skills: cleanTags(skills, SKILLS) } : {}),
    ...(interests ? { interests: cleanTags(interests, CAUSES) } : {}),
    // Company is only kept for corporate Volunteers.
    ...(rest.volunteerType && rest.volunteerType !== 'CORPORATE' ? { companyName: null } : {}),
    // Students have their own club instead.
    ...(isStudent(rest.volunteerType) && !existing.profile?.independentAt && !rest.interestClubId ? { interestClubId: null } : {}),
  };
  if (rest.volunteerType === 'CORPORATE' && !rest.companyName && !existing.profile?.companyName) {
    throw new BadRequestError('Enter your company name.');
  }
  // Saving the profile again with the same university is always fine, even if it was hidden since.
  if (rest.interestClubId && (rest.interestClubId !== existing.profile?.interestClubId || rest.volunteerType)) {
    await checkInterestClub(userId, rest.interestClubId, rest.volunteerType ?? existing.profile?.volunteerType, !!existing.profile?.independentAt);
  }
  if (phone && phone !== existing.phone) {
    if (await userRepository.isPhoneTaken(phone, userId, existing.profile?.birthday)) throw new ConflictError('This mobile number is already used by another account.');
    await userRepository.updatePhone(userId, phone);
  }
  if (Object.keys(profileFields).length > 0) {
    await userRepository.updateProfile(userId, profileFields);
  }
  // A corrected number or name can be what was missing to recognise their old app record.
  if (existing.detailsCompletedAt && (phone || rest.name)) await autoLink(userId);
  // "Complete volunteer profile" gems, once everything is filled in.
  if (existing.detailsCompletedAt) await checkProfileComplete(userId);
  return getProfile(userId);
}

/** Onboarding step "Your details" (design: Onboarding 5). Can be corrected until the Volunteer has joined a club. */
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
    interestClubId?: string | null;
  },
): Promise<UserProfileDto> {
  const existing = await userRepository.findUserById(userId);
  if (!existing) {
    throw new NotFoundError('We couldn’t find this account.');
  }
  if (existing.detailsCompletedAt && (await userRepository.hasJoinedClub(userId))) {
    throw new ConflictError('Your details are already saved. You can change them in your profile.');
  }
  // Someone who signed up before this rule keeps their account.
  if (isTooYoung(input.birthday, new Date())) {
    const before = await prisma.profile.findUnique({ where: { userId }, select: { birthday: true } });
    if (before?.birthday?.getTime() !== input.birthday.getTime()) throw new BadRequestError('ZeroPlastic One is for people aged 13 and over. We’d love to see you when you’re 13!');
  }
  // Any country; numbers without a country code are read as Sri Lankan by default.
  const phone = normalizePhone(input.phone, input.phoneCountry);
  if (await userRepository.isPhoneTaken(phone, userId, input.birthday)) {
    throw new ConflictError('This mobile number is already used by another account.');
  }
  const { inviteCode, phoneCountry: _country, skills, interests, ...rest } = input;
  const details = {
    ...rest,
    phone,
    ...(skills ? { skills: cleanTags(skills, SKILLS) } : {}),
    ...(interests ? { interests: cleanTags(interests, CAUSES) } : {}),
  };
  if (rest.interestClubId) await checkInterestClub(userId, rest.interestClubId, rest.volunteerType);
  // A friend's invite code, if given, is checked before anything is saved.
  if (inviteCode && !(await isInvitedWith(userId, inviteCode))) await useInviteCode(userId, inviteCode);
  await userRepository.completeDetails(userId, details);
  await giveWelcomeBonus(userId);
  await checkProfileComplete(userId);
  await autoLink(userId);
  // After the old record, so someone from the old app gets the number they already have.
  await giveNumber(userId);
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
  // Accounts that were joined into this one lose their personal details too.
  const joined: string[] = [];
  for (let next = [userId]; next.length; ) {
    next = (await prisma.user.findMany({ where: { mergedIntoId: { in: next } }, select: { id: true } })).map((u) => u.id);
    joined.push(...next);
  }
  const gone = { in: joined };
  await prisma.$transaction([
    prisma.authIdentity.deleteMany({ where: { userId: gone } }),
    prisma.refreshToken.deleteMany({ where: { userId: gone } }),
    prisma.pushToken.deleteMany({ where: { userId: gone } }),
    prisma.oldAppRequest.deleteMany({ where: { userId: gone } }),
    prisma.feedThanks.deleteMany({ where: { OR: [{ fromId: gone }, { toId: gone }] } }),
    prisma.feedBlock.deleteMany({ where: { OR: [{ blockerId: gone }, { blockedId: gone }] } }),
    prisma.profile.updateMany({
      where: { userId: gone },
      data: { name: 'Deleted Volunteer', imageUrl: null, birthday: null, bio: null, companyName: null, skills: [], interests: [], interestClubId: null, ...NOW_IN_A_CLUB },
    }),
    prisma.user.updateMany({ where: { id: gone }, data: { email: null, phone: null, inviteCode: null, verifiedNote: null } }),
    prisma.accountMerge.updateMany({ where: { keptUserId: { in: [userId, ...joined] } }, data: { note: 'Deleted', undoReason: null, changes: {} } }),
    prisma.accountMerge.updateMany({ where: { mergedUserId: { in: [userId, ...joined] } }, data: { note: 'Deleted', undoReason: null, changes: {} } }),
    prisma.rsvp.deleteMany({ where: { userId, project: { startAt: { gt: now } } } }),
    prisma.clubMembership.updateMany({
      where: { userId, status: { in: ['ACTIVE', 'SUSPENDED'] } },
      data: { status: 'LEFT', decidedAt: now },
    }),
    prisma.clubMembership.updateMany({ where: { userId, status: 'PENDING' }, data: { status: 'CANCELLED', decidedAt: now } }),
    prisma.authIdentity.deleteMany({ where: { userId } }),
    prisma.refreshToken.deleteMany({ where: { userId } }),
    prisma.pushToken.deleteMany({ where: { userId } }),
    // Their record from the old app loses its personal details too.
    // The email about the new app, sent to their old address. An opt-out stays, so we can respect it.
    prisma.$executeRaw`DELETE FROM "old_app_invites" WHERE "oldVolunteerId" IN (SELECT "id" FROM "old_app_volunteers" WHERE "userId" = ${userId}::uuid)`,
    eraseOldRecords(userId),
    prisma.oldAppRequest.deleteMany({ where: { userId } }),
    prisma.feedThanks.deleteMany({ where: { OR: [{ fromId: userId }, { toId: userId }] } }),
    prisma.feedBlock.deleteMany({ where: { OR: [{ blockerId: userId }, { blockedId: userId }] } }),
    prisma.profile.updateMany({
      where: { userId },
      data: { name: 'Deleted Volunteer', certificateName: null, imageUrl: null, birthday: null, bio: null, companyName: null, skills: [], interests: [], interestClubId: null, ...NOW_IN_A_CLUB },
    }),
    prisma.user.update({
      where: { id: userId },
      data: { email: null, phone: null, deletedAt: now, status: 'SUSPENDED', inviteCode: null, verifiedNote: null },
    }),
  ]);
  logger.info(`Volunteer deleted their own account: ${userId}`);
}
