import { districtClubReach } from './portalAccess';
import { PortalTokenPurpose, PortalUser } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { sendEmail } from '../config/mailer';
import { hashPassword, verifyPassword } from '../utils/password';
import {
  hashToken,
  randomToken,
  signPortalAccessToken,
  signPortalRefreshToken,
  verifyPortalRefreshToken,
} from '../utils/jwt';
import { BadRequestError, ForbiddenError, TooManyRequestsError, UnauthorizedError } from '../utils/errors';
import { logger } from '../utils/logger';

// Web portal sign-in (chapter leaders, District Directors, super admin).
// Separate from volunteer sign-in: own table, own tokens, email + password.

const MAX_FAILED_LOGINS = 5;
const LOCKOUT_MINUTES = 15;
const REFRESH_TOKEN_TTL_DAYS = 7;
export const SET_PASSWORD_TTL_HOURS = 72;
export const RESET_PASSWORD_TTL_MINUTES = 60;

export interface PortalTokens {
  accessToken: string;
  refreshToken: string;
}

export interface PortalUserDto {
  id: string;
  email: string;
  name: string;
  phone: string | null;
  status: string;
  isSuperAdmin: boolean;
  hasPassword: boolean;
  lastLoginAt: Date | null;
  roles: Array<{ id: string; scope: string; scopeId: string | null; title: string | null; isClubAdmin: boolean; isCoordinator: boolean; isAdvisor: boolean }>;
  /** Chapters run through a district club (its President/Coordinator leads every club in the district). Sign-in and "me" only. */
  managedClubIds?: string[];
}

type PortalUserWithRoles = PortalUser & {
  roles?: Array<{ id: string; scope: string; scopeId: string | null; title: string | null; isClubAdmin: boolean; isCoordinator: boolean; isAdvisor: boolean }>;
};

export function toPortalUserDto(user: PortalUserWithRoles): PortalUserDto {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    phone: user.phone,
    status: user.status,
    isSuperAdmin: user.isSuperAdmin,
    hasPassword: Boolean(user.passwordHash),
    lastLoginAt: user.lastLoginAt,
    roles: (user.roles ?? []).map((r) => ({
      id: r.id,
      scope: r.scope,
      scopeId: r.scopeId,
      title: r.title,
      isClubAdmin: r.isClubAdmin,
      isCoordinator: r.isCoordinator,
      isAdvisor: r.isAdvisor,
    })),
  };
}

function addMinutes(minutes: number): Date {
  return new Date(Date.now() + minutes * 60 * 1000);
}

async function issueTokens(user: PortalUser): Promise<PortalTokens> {
  const accessToken = signPortalAccessToken({ sub: user.id, superAdmin: user.isSuperAdmin });
  const refreshToken = signPortalRefreshToken({ sub: user.id });
  await prisma.portalRefreshToken.create({
    data: {
      portalUserId: user.id,
      tokenHash: hashToken(refreshToken),
      expiresAt: addMinutes(REFRESH_TOKEN_TTL_DAYS * 24 * 60),
    },
  });
  return { accessToken, refreshToken };
}

/** Creates a one-time link and emails it. Used for new accounts and password resets. `mail` replaces the usual text. */
export async function sendPasswordLink(
  user: PortalUser,
  purpose: PortalTokenPurpose,
  mail?: { subject: string; body: (link: string) => string },
): Promise<string> {
  const token = randomToken();
  const ttlMinutes = purpose === 'SET_PASSWORD' ? SET_PASSWORD_TTL_HOURS * 60 : RESET_PASSWORD_TTL_MINUTES;
  // Only the newest link works.
  await prisma.portalPasswordToken.updateMany({
    where: { portalUserId: user.id, usedAt: null },
    data: { usedAt: new Date() },
  });
  await prisma.portalPasswordToken.create({
    data: { portalUserId: user.id, tokenHash: hashToken(token), purpose, expiresAt: addMinutes(ttlMinutes) },
  });

  const link = `${env.portal.url}/set-password?token=${encodeURIComponent(token)}`;
  if (mail) {
    await sendEmail(user.email, mail.subject, mail.body(link));
  } else if (purpose === 'SET_PASSWORD') {
    await sendEmail(
      user.email,
      'Your Zero Plastic portal account',
      `Hi ${user.name},\n\nA Zero Plastic portal account has been created for you. ` +
        `Set your password here (the link works for ${SET_PASSWORD_TTL_HOURS} hours):\n\n${link}\n`,
    );
  } else {
    await sendEmail(
      user.email,
      'Reset your Zero Plastic portal password',
      `Hi ${user.name},\n\nUse this link to set a new password (it works for ${RESET_PASSWORD_TTL_MINUTES} minutes):\n\n` +
        `${link}\n\nIf you didn't ask for this, you can ignore this email.`,
    );
  }
  return link;
}

export async function login(rawEmail: string, password: string): Promise<{ user: PortalUserDto; tokens: PortalTokens }> {
  const email = rawEmail.trim().toLowerCase();
  const user = await prisma.portalUser.findUnique({ where: { email }, include: { roles: true } });
  if (!user || !user.passwordHash) {
    throw new UnauthorizedError('Wrong email or password.');
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    throw new TooManyRequestsError('Too many wrong passwords. Try again in 15 minutes or reset your password.');
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    // Added in the database, so wrong passwords sent at the same moment are all counted.
    const { failedLoginAttempts } = await prisma.portalUser.update({
      where: { id: user.id },
      data: { failedLoginAttempts: { increment: 1 } },
      select: { failedLoginAttempts: true },
    });
    if (failedLoginAttempts >= MAX_FAILED_LOGINS) {
      await prisma.portalUser.update({ where: { id: user.id }, data: { lockedUntil: addMinutes(LOCKOUT_MINUTES) } });
    }
    throw new UnauthorizedError('Wrong email or password.');
  }
  if (user.status !== 'ACTIVE') {
    throw new ForbiddenError('This portal account is disabled.');
  }

  const updated = await prisma.portalUser.update({
    where: { id: user.id },
    data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  const tokens = await issueTokens(updated);
  const dto = toPortalUserDto({ ...updated, roles: user.roles });
  return { user: { ...dto, managedClubIds: await districtClubReach(user.roles) }, tokens };
}

export async function refreshTokens(rawRefreshToken: string): Promise<PortalTokens> {
  let payload: { sub: string };
  try {
    payload = verifyPortalRefreshToken(rawRefreshToken);
  } catch {
    throw new UnauthorizedError('Invalid or expired refresh token');
  }
  const stored = await prisma.portalRefreshToken.findUnique({
    where: { tokenHash: hashToken(rawRefreshToken) },
    include: { portalUser: true },
  });
  if (!stored || stored.revokedAt || stored.expiresAt < new Date() || stored.portalUserId !== payload.sub) {
    throw new UnauthorizedError('Invalid or expired refresh token');
  }
  await prisma.portalRefreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
  if (stored.portalUser.status !== 'ACTIVE') {
    throw new ForbiddenError('This portal account is disabled.');
  }
  return issueTokens(stored.portalUser);
}

export async function logout(rawRefreshToken: string): Promise<void> {
  await prisma.portalRefreshToken.updateMany({
    where: { tokenHash: hashToken(rawRefreshToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function getMe(portalUserId: string): Promise<PortalUserDto> {
  const user = await prisma.portalUser.findUnique({ where: { id: portalUserId }, include: { roles: true } });
  if (!user || user.status !== 'ACTIVE') {
    throw new UnauthorizedError('We couldn’t find an active portal account.');
  }
  return { ...toPortalUserDto(user), managedClubIds: await districtClubReach(user.roles) };
}

/** Always answers the same way, so the form can't be used to find out who has an account. */
export async function requestPasswordReset(rawEmail: string): Promise<void> {
  const email = rawEmail.trim().toLowerCase();
  const user = await prisma.portalUser.findUnique({ where: { email } });
  if (!user || user.status !== 'ACTIVE') {
    logger.info('Portal password reset requested for unknown or disabled email');
    return;
  }
  await sendPasswordLink(user, user.passwordHash ? 'RESET_PASSWORD' : 'SET_PASSWORD');
}

/** Used by both "set your password" (new account) and "reset password" links. */
export async function setPasswordWithToken(rawToken: string, newPassword: string): Promise<void> {
  const stored = await prisma.portalPasswordToken.findUnique({
    where: { tokenHash: hashToken(rawToken) },
    include: { portalUser: true },
  });
  if (!stored || stored.usedAt || stored.expiresAt < new Date()) {
    throw new BadRequestError('This link has expired or was already used. Ask for a new one.');
  }
  if (stored.portalUser.status !== 'ACTIVE') {
    throw new ForbiddenError('This portal account is disabled.');
  }

  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction([
    prisma.portalPasswordToken.update({ where: { id: stored.id }, data: { usedAt: new Date() } }),
    prisma.portalUser.update({
      where: { id: stored.portalUserId },
      data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
    }),
    // Signing in again everywhere after a password change.
    prisma.portalRefreshToken.updateMany({
      where: { portalUserId: stored.portalUserId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
  ]);
  logger.info(`Portal password set for ${stored.portalUserId}`);
}
