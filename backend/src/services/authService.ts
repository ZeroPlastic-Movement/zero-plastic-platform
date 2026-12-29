import crypto from 'crypto';
import { AuthProvider, Prisma, User } from '@prisma/client';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { sendEmail } from '../config/mailer';
import { signAccessToken, signRefreshToken, verifyRefreshToken, hashToken } from '../utils/jwt';
import { verifyAppleIdentityToken, verifyGoogleIdToken } from './identityProviders';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError, TooManyRequestsError, UnauthorizedError } from '../utils/errors';
import { isAppleHiddenEmail, needsEmail } from '../utils/hiddenEmail';
import { logger } from '../utils/logger';
import { autoLink } from './oldAppService';
import { deleteOwnAccount } from './userService';

// Volunteer sign-in for the mobile app: 6-digit email code, Google or Apple.
// The same flow signs up new volunteers and signs in returning ones (design: Onboarding 2-4).

export const CODE_LENGTH = 6;
export const CODE_TTL_MINUTES = 10;
export const CODE_MAX_ATTEMPTS = 5;
export const CODE_RESEND_SECONDS = 60;
export const CODE_MAX_PER_HOUR = 5;
export const REVIEW_MAX_WRONG_PER_HOUR = 10;
const REFRESH_TOKEN_TTL_DAYS = 30;

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface SafeUser {
  id: string;
  email: string | null;
  phone: string | null;
  status: string;
}

export interface SignInResult {
  user: SafeUser;
  tokens: AuthTokens;
  isNewUser: boolean;
  /** True until the volunteer has filled in "Your details" (name, mobile, birthday). */
  needsDetails: boolean;
}

function toSafeUser(user: User): SafeUser {
  return { id: user.id, email: user.email, phone: user.phone, status: user.status };
}

function addMinutes(minutes: number): Date {
  return new Date(Date.now() + minutes * 60 * 1000);
}

function addDays(days: number): Date {
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function generateCode(): string {
  return crypto.randomInt(0, 10 ** CODE_LENGTH).toString().padStart(CODE_LENGTH, '0');
}

export function codesMatch(code: string, codeHash: string): boolean {
  const a = Buffer.from(hashToken(code));
  const b = Buffer.from(codeHash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** An account joined into another one opens that one. */
async function liveUser(user: User): Promise<User> {
  let u = user;
  while (u.mergedIntoId) u = await prisma.user.findUniqueOrThrow({ where: { id: u.mergedIntoId } });
  return u;
}

async function issueTokens(userId: string): Promise<AuthTokens> {
  const accessToken = signAccessToken({ sub: userId, roles: [] });
  const refreshToken = signRefreshToken({ sub: userId });
  await prisma.refreshToken.create({
    data: { userId, tokenHash: hashToken(refreshToken), expiresAt: addDays(REFRESH_TOKEN_TTL_DAYS) },
  });
  return { accessToken, refreshToken };
}

/**
 * Finds the volunteer for a verified identity, linking it to an existing account
 * with the same verified email, or creating a new account.
 */
async function signInWithIdentity(input: {
  provider: AuthProvider;
  providerUserId: string;
  email: string | null;
  emailVerified: boolean;
  name?: string | null;
}): Promise<SignInResult> {
  const { provider, providerUserId, email, emailVerified, name } = input;
  let isNewUser = false;

  const identity = await prisma.authIdentity.findUnique({
    where: { provider_providerUserId: { provider, providerUserId } },
    include: { user: true },
  });

  let user: User;
  if (identity) {
    user = await liveUser(identity.user);
    await prisma.authIdentity.update({ where: { id: identity.id }, data: { lastUsedAt: new Date() } });
  } else {
    const trustedEmail = email && emailVerified ? email : null;
    const existing = trustedEmail ? await prisma.user.findUnique({ where: { email: trustedEmail } }) : null;
    if (existing) {
      user = await liveUser(existing);
      await prisma.authIdentity.create({
        data: { userId: user.id, provider, providerUserId, email, lastUsedAt: new Date() },
      });
    } else {
      user = await prisma.$transaction(async (tx) => {
        const created = await tx.user.create({ data: { email: trustedEmail } });
        await tx.profile.create({ data: { userId: created.id, name: name?.trim() || null } });
        await tx.authIdentity.create({
          data: { userId: created.id, provider, providerUserId, email, lastUsedAt: new Date() },
        });
        return created;
      });
      isNewUser = true;
      logger.info(`Volunteer signed up via ${provider}: ${user.id}`);
    }
  }

  if (user.deletedAt) {
    throw new ForbiddenError('This account has been deleted.');
  }
  if (user.status === 'BANNED') {
    throw new ForbiddenError('This account has been blocked.');
  }
  // SUSPENDED volunteers can still sign in: the app is view-only for them (design: My Profile 6).

  const updated = await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  const tokens = await issueTokens(user.id);
  return { user: toSafeUser(updated), tokens, isNewUser, needsDetails: !updated.detailsCompletedAt };
}

/** The app store review account (REVIEW_ACCOUNT_EMAIL + REVIEW_ACCOUNT_CODE); off unless both are valid. */
function isReviewAccount(email: string): boolean {
  const { email: reviewEmail, code } = env.reviewAccount;
  return !!reviewEmail && /^\d{6}$/.test(code) && email === reviewEmail;
}

/**
 * Checks the review account's fixed code. Unlike an emailed code it can be used again, so several
 * reviewers can sign in. Wrong tries are capped per hour, so guessing it isn't practical.
 */
async function checkReviewCode(email: string, code: string): Promise<void> {
  // A portal user's email must never open with a fixed code, even if it is set by mistake.
  if (await prisma.portalUser.findUnique({ where: { email }, select: { id: true } })) {
    logger.error('REVIEW_ACCOUNT_EMAIL belongs to a portal user, so review sign-in is refused.');
    throw new BadRequestError(WRONG_CODE);
  }
  const wrongTries = await prisma.emailCode.count({
    where: { email, attempts: { gt: 0 }, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
  });
  if (wrongTries >= REVIEW_MAX_WRONG_PER_HOUR) {
    throw new TooManyRequestsError('Too many wrong tries. Please try again in an hour.');
  }
  if (!codesMatch(code, hashToken(env.reviewAccount.code))) {
    // Recorded as an already used code: it only counts the wrong try.
    const now = new Date();
    await prisma.emailCode.create({
      data: { email, codeHash: hashToken(generateCode()), attempts: 1, expiresAt: now, consumedAt: now },
    });
    throw new BadRequestError(WRONG_CODE);
  }
}

export async function requestEmailCode(rawEmail: string, purpose: 'sign-in' | 'confirmation' = 'sign-in'): Promise<{ resendAfterSeconds: number }> {
  const email = normalizeEmail(rawEmail);
  // Reviewers use the fixed code, so nothing is sent.
  if (isReviewAccount(email)) return { resendAfterSeconds: CODE_RESEND_SECONDS };

  const recent = await prisma.emailCode.findMany({
    where: { email, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  if (recent.length > 0) {
    const secondsSinceLast = (Date.now() - recent[0].createdAt.getTime()) / 1000;
    if (secondsSinceLast < CODE_RESEND_SECONDS) {
      throw new TooManyRequestsError(
        `Please wait ${secondsText(Math.ceil(CODE_RESEND_SECONDS - secondsSinceLast))} before asking for a new code.`,
      );
    }
  }
  if (recent.length >= CODE_MAX_PER_HOUR) {
    throw new TooManyRequestsError('Too many codes requested. Please try again in an hour.');
  }

  const code = generateCode();
  // A new code replaces any earlier one.
  await prisma.emailCode.updateMany({ where: { email, consumedAt: null }, data: { consumedAt: new Date() } });
  await prisma.emailCode.create({
    data: { email, codeHash: hashToken(code), expiresAt: addMinutes(CODE_TTL_MINUTES) },
  });

  await sendEmail(
    email,
    `${code} is your Zero Plastic code`,
    `Your Zero Plastic ${purpose} code is ${code}.\n\nIt expires in ${CODE_TTL_MINUTES} minutes. ` +
      `If you didn't ask for it, you can ignore this email.`,
  );

  return { resendAfterSeconds: CODE_RESEND_SECONDS };
}

// Onboarding 4 (design copy): one message for a wrong or an expired code.
const WRONG_CODE = 'That code is wrong or expired. Check your latest email or send a new code.';

/** Checks the latest code sent to this email and uses it up; throws on a wrong or expired code. */
async function consumeEmailCode(email: string, code: string): Promise<void> {
  const pending = await prisma.emailCode.findFirst({
    where: { email, consumedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  if (!pending || pending.expiresAt < new Date()) {
    throw new BadRequestError(WRONG_CODE);
  }
  // The try is counted before the code is checked, so many tries sent at once can't pass the limit.
  const counted = await prisma.emailCode.updateMany({
    where: { id: pending.id, consumedAt: null, attempts: { lt: CODE_MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  if (!counted.count) throw new TooManyRequestsError('Too many wrong tries. Please ask for a new code.');
  if (!codesMatch(code, pending.codeHash)) throw new BadRequestError(WRONG_CODE);
  const used = await prisma.emailCode.updateMany({ where: { id: pending.id, consumedAt: null }, data: { consumedAt: new Date() } });
  if (!used.count) throw new BadRequestError(WRONG_CODE);
}

export async function verifyEmailCode(rawEmail: string, code: string): Promise<SignInResult> {
  const email = normalizeEmail(rawEmail);
  if (isReviewAccount(email)) await checkReviewCode(email, code);
  else await consumeEmailCode(email, code);
  return signInWithIdentity({ provider: 'EMAIL', providerUserId: email, email, emailVerified: true });
}

/** Only for an account without a normal email: changing a normal one isn't offered. */
async function requireNoEmail(userId: string): Promise<User> {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null } });
  if (!user) throw new NotFoundError('We couldn’t find this account.');
  if (!(await needsEmail(user))) throw new ConflictError('Your account already has an email.');
  return user;
}

/** "Hide My Email" (or no email): sends a code to the normal email the Volunteer wants to add. */
export async function requestOwnEmailCode(userId: string, rawEmail: string): Promise<{ resendAfterSeconds: number }> {
  await requireNoEmail(userId);
  if (isAppleHiddenEmail(rawEmail.trim())) throw new BadRequestError('This is Apple’s hidden address. Enter the email you normally use.');
  return requestEmailCode(rawEmail, 'confirmation');
}

/**
 * Saves the normal email once its code is right. Only a confirmed email is ever saved: it opens the
 * account by email code or Google too, and can link the old app's record. Apple sign-in keeps working,
 * because it goes by Apple's user id.
 */
export async function addOwnEmail(userId: string, rawEmail: string, code: string): Promise<void> {
  const user = await requireNoEmail(userId);
  const email = normalizeEmail(rawEmail);
  if (isAppleHiddenEmail(email)) throw new BadRequestError('This is Apple’s hidden address. Enter the email you normally use.');
  await consumeEmailCode(email, code);
  const taken = () =>
    new ConflictError(
      user.detailsCompletedAt
        ? 'You already have another account with this email. Ask your club’s leaders to help you join the two accounts.'
        : 'You already have an account with this email. Log out, then sign in with this email to open it.',
    );
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) throw taken();
  try {
    await prisma.user.update({ where: { id: userId }, data: { email } });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw taken();
    throw err;
  }
  logger.info(`Volunteer added their email: ${userId}`);
  await autoLink(userId);
}

/**
 * Delete an account from the web, without the app (Google Play rule: a page where people can ask
 * for deletion). The emailed code proves the email; never creates an account. Same deletion as
 * the app's "Delete my account". Answers the same whether or not an account exists.
 */
export async function deleteAccountWithEmailCode(rawEmail: string, code: string): Promise<void> {
  const email = normalizeEmail(rawEmail);
  await consumeEmailCode(email, code);
  const found = await prisma.user.findUnique({ where: { email } });
  const user = found && (await liveUser(found));
  if (user && !user.deletedAt) await deleteOwnAccount(user.id);
}

export async function signInWithGoogle(idToken: string): Promise<SignInResult> {
  const identity = await verifyGoogleIdToken(idToken);
  return signInWithIdentity({ provider: 'GOOGLE', ...identity });
}

/** Apple sends the name only to the app, on first sign-in, so the app passes it along. */
export async function signInWithApple(identityToken: string, name?: string): Promise<SignInResult> {
  const identity = await verifyAppleIdentityToken(identityToken);
  return signInWithIdentity({ provider: 'APPLE', ...identity, name: name ?? null });
}

export async function refreshTokens(rawRefreshToken: string): Promise<AuthTokens> {
  let payload: { sub: string };
  try {
    payload = verifyRefreshToken(rawRefreshToken);
  } catch {
    throw new UnauthorizedError('Invalid or expired refresh token');
  }

  const stored = await prisma.refreshToken.findUnique({ where: { tokenHash: hashToken(rawRefreshToken) } });
  if (!stored || stored.revokedAt || stored.expiresAt < new Date() || stored.userId !== payload.sub) {
    throw new UnauthorizedError('Invalid or expired refresh token');
  }

  await prisma.refreshToken.update({ where: { id: stored.id }, data: { revokedAt: new Date() } });
  // A phone still signed in to an account that was joined into another one moves over by itself.
  const user = await prisma.user.findUnique({ where: { id: payload.sub } });
  return issueTokens(user ? (await liveUser(user)).id : payload.sub);
}

export async function logout(rawRefreshToken: string): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { tokenHash: hashToken(rawRefreshToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

function secondsText(n: number): string {
  return n === 1 ? '1 second' : `${n} seconds`;
}
