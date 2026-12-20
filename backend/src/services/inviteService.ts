import { randomInt } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { notifyVolunteers } from './notificationService';

// Invite a friend. Each Volunteer has a code to share (the app opens WhatsApp with a ready
// message). A friend enters it when signing up; once the friend finishes their details, the
// inviter earns gems. One reward per friend, a yearly cap per inviter, and no self-invites.

export const INVITE_GEMS = 2;
export const MAX_REWARDED_INVITES_PER_YEAR = 25;
/** A friend may add a code up to this many days after creating their account. */
export const INVITE_WINDOW_DAYS = 14;

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function newCode() {
  return Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
}

async function codeFor(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { inviteCode: true } });
  if (!user) throw new NotFoundError('User not found');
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

function shareText(code: string) {
  const link = process.env.INVITE_LINK_BASE ? `\n${process.env.INVITE_LINK_BASE.replace(/\/+$/, '')}/${code}` : '';
  return (
    `Join me on the Zero Plastic Movement app! We clean beaches, plant mangroves and earn points for every hour. ` +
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
      select: { id: true, invitedAt: true, detailsCompletedAt: true, profile: { select: { name: true, imageUrl: true } } },
      orderBy: { invitedAt: 'desc' },
    }),
    prisma.gemAward.findMany({ where: { userId, kind: 'INVITE' }, select: { relatedUserId: true, gems: true } }),
  ]);
  const gemsBy = new Map(awards.map((a) => [a.relatedUserId, a.gems]));
  return {
    code,
    shareText: text,
    whatsappUrl: `https://wa.me/?text=${encodeURIComponent(text)}`,
    gemsPerFriend: INVITE_GEMS,
    gemsEarned: awards.reduce((s, a) => s + a.gems, 0),
    friends: friends.map((f) => ({
      name: f.profile?.name ?? null,
      imageUrl: f.profile?.imageUrl ?? null,
      joinedAt: f.invitedAt,
      // Gems come once the friend finishes signing up.
      status: gemsBy.has(f.id) ? 'GEMS_ADDED' : f.detailsCompletedAt ? 'NO_GEMS' : 'SIGNING_UP',
      gems: gemsBy.get(f.id) ?? 0,
    })),
  };
}

/** The new Volunteer enters a friend's code. Allowed once, soon after sign-up. */
export async function useInviteCode(userId: string, rawCode: string, now = new Date()) {
  const code = rawCode.trim().toUpperCase();
  const me = await prisma.user.findUnique({ where: { id: userId } });
  if (!me) throw new NotFoundError('User not found');
  if (me.invitedById) throw new ConflictError('You already added an invite code');
  if (now.getTime() - me.createdAt.getTime() > INVITE_WINDOW_DAYS * 24 * 60 * 60 * 1000) {
    throw new BadRequestError(`Invite codes can only be added in your first ${INVITE_WINDOW_DAYS} days`);
  }
  const inviter = await prisma.user.findUnique({ where: { inviteCode: code } });
  if (!inviter || inviter.deletedAt || inviter.status === 'BANNED') throw new NotFoundError('We couldn’t find that invite code');
  if (inviter.id === userId) throw new BadRequestError('You can’t use your own invite code');
  await prisma.user.update({ where: { id: userId }, data: { invitedById: inviter.id, invitedAt: now } });
  if (me.detailsCompletedAt) await rewardInviter(userId, now);
  return { invitedBy: (await prisma.profile.findUnique({ where: { userId: inviter.id }, select: { name: true } }))?.name ?? null };
}

/** Called when a Volunteer finishes their details (and when a finished one adds a code). */
export async function rewardInviter(friendId: string, now = new Date()) {
  const friend = await prisma.user.findUnique({ where: { id: friendId }, include: { profile: { select: { name: true } } } });
  if (!friend?.invitedById || !friend.detailsCompletedAt) return;
  const inviterId = friend.invitedById;
  const yearStart = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const thisYear = await prisma.gemAward.count({ where: { userId: inviterId, kind: 'INVITE', createdAt: { gte: yearStart } } });
  if (thisYear >= MAX_REWARDED_INVITES_PER_YEAR) return;
  try {
    await prisma.gemAward.create({
      data: { userId: inviterId, kind: 'INVITE', gems: INVITE_GEMS, reason: `Invited ${friend.profile?.name ?? 'a friend'}`, relatedUserId: friendId },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return; // already rewarded
    throw err;
  }
  logger.info(`Invite reward: ${inviterId} for ${friendId}`);
  await notifyVolunteers([inviterId], 'INVITE_GEMS', {
    title: `You earned ${INVITE_GEMS} gems`,
    body: `${friend.profile?.name ?? 'Your friend'} joined Zero Plastic with your invite. Thank you!`,
    link: 'invite',
  });
}
