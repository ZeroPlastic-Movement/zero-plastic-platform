import { randomInt } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { notifyVolunteers } from './notificationService';

// Invite a friend. Each Volunteer has a code and link to share (WhatsApp, Facebook, Instagram or a
// QR code). A friend enters the code when signing up (or opens the link). Once the friend finishes
// their FIRST VERIFIED ACTIVITY (points added for a project, or an approved gem claim), the inviter
// earns the "Recruit a volunteer" gem activity (25 gems, set in the gem table). One reward per
// friend, a yearly cap per inviter, and no self-invites.

/** Used only if the gem table has no REFERRAL activity. */
export const INVITE_GEMS = 25;
export const MAX_REWARDED_INVITES_PER_YEAR = 25;
/** A friend may add a code up to this many days after creating their account. */
export const INVITE_WINDOW_DAYS = 14;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newCode() {
  return Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
}

async function codeFor(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { inviteCode: true } });
  if (!user) throw new NotFoundError('We couldn’t find this account.');
  if (user.inviteCode) return user.inviteCode;
  for (let i = 0; i < 5; i++) {
    try {
      const updated = await prisma.user.update({ where: { id: userId }, data: { inviteCode: newCode() }, select: { inviteCode: true } });
      return updated.inviteCode!;
    } catch (err) {
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')) throw err;
    }
  }
  throw new Error('Could not make an invite code');
}

async function referralGems() {
  const a = await prisma.gemActivity.findUnique({ where: { key: 'REFERRAL' } });
  if (!a) return INVITE_GEMS;
  return a.archivedAt ? 0 : a.gems;
}

function inviteLink(code: string) {
  return process.env.INVITE_LINK_BASE ? `${process.env.INVITE_LINK_BASE.replace(/\/+$/, '')}/${code}` : null;
}

function shareText(code: string) {
  const link = inviteLink(code) ? `\n${inviteLink(code)}` : '';
  return (
    `Join me on the ZeroPlastic One app! We clean beaches, plant mangroves and earn points for every hour. ` +
    `Use my invite code ${code} when you sign up.${link}`
  );
}

/** "Invite a friend" screen: code, WhatsApp-ready text and the friends who joined. */
export async function myInvite(userId: string) {
  const code = await codeFor(userId);
  const text = shareText(code);
  const [friends, awards] = await Promise.all([
    prisma.user.findMany({
      where: { invitedById: userId },
      select: { id: true, invitedAt: true, detailsCompletedAt: true, verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } },
      orderBy: { invitedAt: 'desc' },
    }),
    prisma.gemAward.findMany({ where: { userId, kind: 'INVITE' }, select: { relatedUserId: true, gems: true } }),
  ]);
  const gemsBy = new Map(awards.map((a) => [a.relatedUserId, a.gems]));
  const link = inviteLink(code);
  return {
    code,
    // The app draws the QR code from this (the link, or just the code until a link is set).
    link,
    qrPayload: link ?? code,
    shareText: text,
    whatsappUrl: `https://wa.me/?text=${encodeURIComponent(text)}`,
    // Facebook shares a link only; Instagram has no share link, so the app uses the phone's share sheet.
    facebookUrl: link ? `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}` : null,
    gemsPerFriend: await referralGems(),
    gemsEarned: awards.reduce((s, a) => s + a.gems, 0),
    friends: friends.map((f) => ({
      name: f.profile?.name ?? null,
      imageUrl: f.profile?.imageUrl ?? null,
      verified: isVerified(f),
      joinedAt: f.invitedAt,
      // Gems come once the friend finishes their first verified activity.
      status: gemsBy.has(f.id) ? 'GEMS_ADDED' : f.detailsCompletedAt ? 'WAITING_FIRST_ACTIVITY' : 'SIGNING_UP',
      gems: gemsBy.get(f.id) ?? 0,
    })),
  };
}

/** Whose code it is. The code of an account joined into another one counts for that one. */
async function inviterOf(code: string) {
  let u = await prisma.user.findUnique({ where: { inviteCode: code } });
  while (u?.mergedIntoId) u = await prisma.user.findUnique({ where: { id: u.mergedIntoId } });
  return u;
}

/** The new Volunteer enters a friend's code. Allowed once, soon after sign-up. */
export async function useInviteCode(userId: string, rawCode: string, now = new Date()) {
  const code = rawCode.trim().toUpperCase();
  const me = await prisma.user.findUnique({ where: { id: userId } });
  if (!me) throw new NotFoundError('We couldn’t find this account.');
  if (me.invitedById) throw new ConflictError('You already added an invite code.');
  if (now.getTime() - me.createdAt.getTime() > INVITE_WINDOW_DAYS * 24 * 60 * 60 * 1000) {
    throw new BadRequestError(`Invite codes can only be added in your first ${INVITE_WINDOW_DAYS} days.`);
  }
  const inviter = await inviterOf(code);
  if (!inviter || inviter.deletedAt || inviter.status === 'BANNED') throw new NotFoundError('We couldn’t find that invite code.');
  if (inviter.id === userId) throw new BadRequestError('You can’t use your own invite code.');
  await prisma.user.update({ where: { id: userId }, data: { invitedById: inviter.id, invitedAt: now } });
  if (me.detailsCompletedAt) await rewardInviter(userId, now);
  return { invitedBy: (await prisma.profile.findUnique({ where: { userId: inviter.id }, select: { name: true } }))?.name ?? null };
}

/** The code is the one they already added, e.g. when "Your details" is saved a second time during sign-up. */
export async function isInvitedWith(userId: string, rawCode: string) {
  const inviter = await inviterOf(rawCode.trim().toUpperCase());
  return !!inviter && !!(await prisma.user.findFirst({ where: { id: userId, invitedById: inviter.id }, select: { id: true } }));
}

/** Has the Volunteer done a verified activity: project points added, or a gem claim approved? */
async function hasVerifiedActivity(userId: string) {
  const [points, claim] = await Promise.all([
    prisma.pointsEntry.findFirst({ where: { userId, status: 'ADDED' }, select: { id: true } }),
    prisma.gemClaim.findFirst({ where: { userId, status: 'APPROVED' }, select: { id: true } }),
  ]);
  return !!points || !!claim;
}

/** Called after a friend's points are added or a gem claim is approved (and when a code is added). */
export async function rewardInviter(friendId: string, now = new Date()) {
  const friend = await prisma.user.findUnique({ where: { id: friendId }, include: { profile: { select: { name: true } } } });
  if (!friend?.invitedById || !friend.detailsCompletedAt) return;
  if (!(await hasVerifiedActivity(friendId))) return;
  const gems = await referralGems();
  if (gems <= 0) return;
  const inviterId = friend.invitedById;
  const yearStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const thisYear = await prisma.gemAward.count({ where: { userId: inviterId, kind: 'INVITE', createdAt: { gte: yearStart } } });
  if (thisYear >= MAX_REWARDED_INVITES_PER_YEAR) return;
  try {
    await prisma.gemAward.create({
      data: { userId: inviterId, kind: 'INVITE', gems, reason: `Recruited ${friend.profile?.name ?? 'a friend'}`, relatedUserId: friendId },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return; // already rewarded
    throw err;
  }
  logger.info(`Invite reward: ${inviterId} for ${friendId}`);
  await notifyVolunteers([inviterId], 'INVITE_GEMS', {
    title: `You earned ${gems} gems`,
    body: `${friend.profile?.name ?? 'Your friend'}, who joined with your invite, finished their first activity. Thank you!`,
    link: 'invite',
  });
}
