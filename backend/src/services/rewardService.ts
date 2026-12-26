import { randomInt } from 'crypto';
import { Prisma, RedemptionStatus, RewardStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { gemTotals } from './gemService';
import { notifyVolunteers } from './notificationService';
import { PortalAccess } from './portalAccess';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';

// Rewards marketplace: Volunteers spend gems on partner benefits. Spending lowers the spendable
// balance only; the all-time gem total (competition, leaderboards) and volunteer points never change.

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function newCode() {
  let c = '';
  for (let i = 0; i < 8; i++) c += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `${c.slice(0, 4)}-${c.slice(4)}`;
}

const LIVE: RedemptionStatus[] = ['ISSUED', 'USED'];

/** Gems earned, gems spent on rewards, and what is left to spend. */
export async function gemBalance(userId: string, db: Prisma.TransactionClient = prisma) {
  const [earned, spent] = await Promise.all([
    gemTotals([userId]),
    db.rewardRedemption.aggregate({ where: { userId, status: { in: LIVE } }, _sum: { gems: true } }),
  ]);
  const total = earned.get(userId) ?? 0;
  const used = spent._sum.gems ?? 0;
  return { totalGems: total, spentGems: used, spendableGems: Math.max(0, total - used) };
}

const rewardInclude = { partner: { select: { id: true, name: true, logoUrl: true } } } as const;
type RewardRow = Prisma.RewardGetPayload<{ include: typeof rewardInclude }>;

function rewardView(r: RewardRow) {
  return {
    id: r.id,
    title: r.title,
    description: r.description,
    howToUse: r.howToUse,
    imageUrl: r.imageUrl ?? r.partner?.logoUrl ?? null,
    partner: r.partner ? { id: r.partner.id, name: r.partner.name, logoUrl: r.partner.logoUrl } : null,
    gemCost: r.gemCost,
    stock: r.stock,
    perVolunteer: r.perVolunteer,
    validUntil: r.validUntil,
    status: r.status,
  };
}

async function givenOut(rewardIds: string[], userId?: string) {
  if (!rewardIds.length) return new Map<string, number>();
  const rows = await prisma.rewardRedemption.groupBy({
    by: ['rewardId'],
    where: { rewardId: { in: rewardIds }, status: { in: LIVE }, ...(userId ? { userId } : {}) },
    _count: { _all: true },
  });
  return new Map(rows.map((r) => [r.rewardId, r._count._all]));
}

// ---------- Volunteer app ----------

export async function listForVolunteer(userId: string, now = new Date()) {
  const rewards = await prisma.reward.findMany({
    where: { status: 'ACTIVE', OR: [{ validUntil: null }, { validUntil: { gt: now } }] },
    include: rewardInclude,
    orderBy: [{ gemCost: 'asc' }, { title: 'asc' }],
  });
  const ids = rewards.map((r) => r.id);
  const [balance, out, mine] = await Promise.all([gemBalance(userId), givenOut(ids), givenOut(ids, userId)]);
  return {
    ...balance,
    rewards: rewards.map((r) => {
      const left = r.stock === null ? null : Math.max(0, r.stock - (out.get(r.id) ?? 0));
      const got = mine.get(r.id) ?? 0;
      const why =
        left === 0 ? 'All gone' : got >= r.perVolunteer ? 'You already have this reward' : balance.spendableGems < r.gemCost ? `You need ${moreGems(r.gemCost - balance.spendableGems)}` : null;
      return { ...rewardView(r), left, mine: got, canGet: why === null, whyNot: why };
    }),
  };
}

export async function redeem(userId: string, rewardId: string, now = new Date()) {
  const created = await prisma.$transaction(async (tx) => {
    // One spend at a time per Volunteer, so two taps can't spend the same gems twice.
    await tx.$queryRaw`SELECT id FROM "users" WHERE id = ${userId}::uuid FOR UPDATE`;
    const r = await tx.reward.findUnique({ where: { id: rewardId } });
    if (!r || r.status !== 'ACTIVE' || (r.validUntil && r.validUntil <= now)) throw new NotFoundError('This reward isn’t available.');
    // Lock the reward too, so the last one in stock goes to one Volunteer only.
    await tx.$queryRaw`SELECT id FROM "rewards" WHERE id = ${rewardId}::uuid FOR UPDATE`;
    const [out, mine, balance] = await Promise.all([
      tx.rewardRedemption.count({ where: { rewardId, status: { in: LIVE } } }),
      tx.rewardRedemption.count({ where: { rewardId, userId, status: { in: LIVE } } }),
      gemBalance(userId, tx),
    ]);
    if (r.stock !== null && out >= r.stock) throw new ConflictError('This reward is sold out.');
    if (mine >= r.perVolunteer) throw new ConflictError('You already have this reward.');
    if (balance.spendableGems < r.gemCost) throw new ConflictError(`You need ${moreGems(r.gemCost - balance.spendableGems)}.`);
    for (let i = 0; ; i++) {
      try {
        return await tx.rewardRedemption.create({ data: { rewardId, userId, gems: r.gemCost, code: newCode(), createdAt: now } });
      } catch (err) {
        if (i < 3 && err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue;
        throw err;
      }
    }
  });
  return { redemption: await redemptionView(created.id), ...(await gemBalance(userId)) };
}

const redemptionInclude = {
  reward: { include: rewardInclude },
  user: { select: { email: true, verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } } },
} as const;
type RedemptionRow = Prisma.RewardRedemptionGetPayload<{ include: typeof redemptionInclude }>;

function toRedemption(x: RedemptionRow) {
  return {
    id: x.id,
    code: x.code,
    gems: x.gems,
    status: x.status,
    createdAt: x.createdAt,
    usedAt: x.usedAt,
    cancelledAt: x.cancelledAt,
    cancelReason: x.cancelReason,
    reward: rewardView(x.reward),
    volunteer: { name: x.user.profile?.name ?? 'Volunteer', photoUrl: x.user.profile?.imageUrl ?? null, verified: isVerified(x.user), email: x.user.email },
  };
}

async function redemptionView(id: string) {
  const x = await prisma.rewardRedemption.findUniqueOrThrow({ where: { id }, include: redemptionInclude });
  return toRedemption(x);
}

export async function myRedemptions(userId: string) {
  const rows = await prisma.rewardRedemption.findMany({ where: { userId }, include: redemptionInclude, orderBy: { createdAt: 'desc' } });
  return {
    ...(await gemBalance(userId)),
    redemptions: rows.map((x) => {
      const { volunteer: _v, ...rest } = toRedemption(x);
      return rest;
    }),
  };
}

// ---------- super admin ----------

function requireAdmin(access: PortalAccess) {
  if (!access.superAdmin) throw new ForbiddenError('Only the super admin manages rewards.');
}

export interface RewardInput {
  title?: string;
  description?: string;
  howToUse?: string | null;
  imageUrl?: string | null;
  partnerId?: string | null;
  gemCost?: number;
  stock?: number | null;
  perVolunteer?: number;
  validUntil?: string | Date | null;
  status?: RewardStatus;
}

async function checkPartner(partnerId: string | null | undefined) {
  if (!partnerId) return;
  const p = await prisma.partner.findUnique({ where: { id: partnerId } });
  if (!p || p.status !== 'APPROVED') throw new BadRequestError('Pick an approved partner.');
}

export async function adminList(access: PortalAccess) {
  requireAdmin(access);
  const rewards = await prisma.reward.findMany({ where: { status: { not: 'ARCHIVED' } }, include: rewardInclude, orderBy: [{ status: 'asc' }, { createdAt: 'desc' }] });
  const ids = rewards.map((r) => r.id);
  const [out, used] = await Promise.all([
    givenOut(ids),
    prisma.rewardRedemption.groupBy({ by: ['rewardId'], where: { rewardId: { in: ids }, status: 'USED' }, _count: { _all: true } }),
  ]);
  const usedMap = new Map(used.map((u) => [u.rewardId, u._count._all]));
  return rewards.map((r) => ({ ...rewardView(r), given: out.get(r.id) ?? 0, used: usedMap.get(r.id) ?? 0 }));
}

export async function createReward(access: PortalAccess, input: RewardInput) {
  requireAdmin(access);
  await checkPartner(input.partnerId);
  const r = await prisma.reward.create({
    data: {
      title: input.title!.trim(),
      description: input.description!.trim(),
      howToUse: input.howToUse?.trim() || null,
      imageUrl: input.imageUrl || null,
      partnerId: input.partnerId || null,
      gemCost: input.gemCost!,
      stock: input.stock ?? null,
      perVolunteer: input.perVolunteer ?? 1,
      validUntil: input.validUntil ? new Date(input.validUntil) : null,
      status: input.status ?? 'ACTIVE',
      createdById: access.portalUserId,
    },
    include: rewardInclude,
  });
  return rewardView(r);
}

export async function updateReward(access: PortalAccess, id: string, input: RewardInput) {
  requireAdmin(access);
  if (!(await prisma.reward.findUnique({ where: { id } }))) throw new NotFoundError('Reward not found.');
  await checkPartner(input.partnerId);
  const data: Prisma.RewardUncheckedUpdateInput = {};
  if (input.title !== undefined) data.title = input.title.trim();
  if (input.description !== undefined) data.description = input.description.trim();
  if (input.howToUse !== undefined) data.howToUse = input.howToUse?.trim() || null;
  if (input.imageUrl !== undefined) data.imageUrl = input.imageUrl || null;
  if (input.partnerId !== undefined) data.partnerId = input.partnerId || null;
  if (input.gemCost !== undefined) data.gemCost = input.gemCost; // gems already spent stay as they were
  if (input.stock !== undefined) data.stock = input.stock;
  if (input.perVolunteer !== undefined) data.perVolunteer = input.perVolunteer;
  if (input.validUntil !== undefined) data.validUntil = input.validUntil ? new Date(input.validUntil) : null;
  if (input.status !== undefined) data.status = input.status;
  const r = await prisma.reward.update({ where: { id }, data, include: rewardInclude });
  return rewardView(r);
}

export async function adminRedemptions(access: PortalAccess, q: { code?: string; rewardId?: string; status?: RedemptionStatus }) {
  requireAdmin(access);
  const code = q.code?.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  const rows = await prisma.rewardRedemption.findMany({
    where: {
      ...(code ? { code: code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : { contains: code.slice(0, 4) } } : {}),
      ...(q.rewardId ? { rewardId: q.rewardId } : {}),
      ...(q.status ? { status: q.status } : {}),
    },
    include: redemptionInclude,
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  return rows.map(toRedemption);
}

/** The partner accepted the code: mark it used so it can't be used again. */
export async function markUsed(access: PortalAccess, id: string, now = new Date()) {
  requireAdmin(access);
  const x = await prisma.rewardRedemption.findUnique({ where: { id } });
  if (!x) throw new NotFoundError('We couldn’t find that.');
  if (x.status !== 'ISSUED') throw new ConflictError(x.status === 'USED' ? 'Already used' : 'This reward was cancelled');
  await prisma.rewardRedemption.update({ where: { id }, data: { status: 'USED', usedAt: now, handledById: access.portalUserId } });
  return redemptionView(id);
}

/** Cancel an unused reward: the gems go back to the Volunteer. */
export async function cancelRedemption(access: PortalAccess, id: string, reason: string, now = new Date()) {
  requireAdmin(access);
  const x = await prisma.rewardRedemption.findUnique({ where: { id }, include: { reward: true } });
  if (!x) throw new NotFoundError('We couldn’t find that.');
  if (x.status !== 'ISSUED') throw new ConflictError(x.status === 'USED' ? 'Already used, can’t cancel' : 'Already cancelled');
  await prisma.rewardRedemption.update({ where: { id }, data: { status: 'CANCELLED', cancelledAt: now, cancelReason: reason.trim(), handledById: access.portalUserId } });
  await notifyVolunteers([x.userId], 'REWARD_UPDATE', {
    title: 'Reward cancelled, gems returned',
    body: `${x.reward.title}: ${reason.trim()} Your ${x.gems} gems are back.`,
    link: 'rewards',
  });
  return redemptionView(id);
}

function moreGems(n: number): string {
  return n === 1 ? '1 more gem' : `${n} more gems`;
}
