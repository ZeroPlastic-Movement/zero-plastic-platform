import { GemActivity, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { notifyVolunteers } from './notificationService';

// The gem table: what good deeds earn gems and how many. The super admin edits it in the portal.
// Changes apply to gems given from then on; gems already given stay as they were.

export const SYSTEM_KEYS = ['WELCOME', 'PROFILE_COMPLETE', 'REFERRAL', 'OTHER'] as const;
export const MAX_ACTIVITY_GEMS = 1000;

export function activityView(a: GemActivity) {
  return {
    id: a.id,
    key: a.key,
    name: a.name,
    description: a.description,
    gems: a.gems,
    kind: a.kind,
    compulsory: a.compulsory,
    sortOrder: a.sortOrder,
    archived: !!a.archivedAt,
    // System activities can be edited (value, wording, compulsory) but not removed.
    removable: !a.key,
  };
}

export async function activityByKey(key: (typeof SYSTEM_KEYS)[number]) {
  return prisma.gemActivity.findUnique({ where: { key } });
}

/** Every activity the super admin manages, including removed ones (for history). */
export async function listActivities(includeArchived = false) {
  const rows = await prisma.gemActivity.findMany({
    where: includeArchived ? {} : { archivedAt: null },
    orderBy: [{ archivedAt: { sort: 'asc', nulls: 'first' } }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  return rows.map(activityView);
}

export interface ActivityInput {
  name?: string;
  description?: string | null;
  gems?: number;
  kind?: 'CLAIM' | 'AUTO';
  compulsory?: boolean;
  sortOrder?: number;
}

export async function createActivity(input: ActivityInput) {
  if (!input.name || input.gems == null) throw new BadRequestError('Add a name and the number of gems.');
  const last = await prisma.gemActivity.aggregate({ _max: { sortOrder: true } });
  try {
    const a = await prisma.gemActivity.create({
      data: {
        name: input.name.trim(),
        description: input.description?.trim() || null,
        gems: input.gems,
        // New activities are always claimed by Volunteers; only built-in ones are automatic.
        kind: 'CLAIM',
        compulsory: input.compulsory ?? false,
        sortOrder: input.sortOrder ?? (last._max.sortOrder ?? 0) + 1,
      },
    });
    return activityView(a);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictError('That activity already exists.');
    throw err;
  }
}

export async function updateActivity(id: string, input: ActivityInput) {
  const a = await prisma.gemActivity.findUnique({ where: { id } });
  if (!a) throw new NotFoundError('Gem activity not found.');
  const updated = await prisma.gemActivity.update({
    where: { id },
    data: {
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
      ...(input.gems !== undefined ? { gems: input.gems } : {}),
      ...(input.compulsory !== undefined ? { compulsory: input.compulsory } : {}),
      ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
    },
  });
  return activityView(updated);
}

/** Remove (archive) an activity: it can't be claimed any more; past gems stay. */
export async function archiveActivity(id: string, archived: boolean, now = new Date()) {
  const a = await prisma.gemActivity.findUnique({ where: { id } });
  if (!a) throw new NotFoundError('Gem activity not found.');
  if (a.key && archived) throw new BadRequestError('Built-in activities can’t be removed. Set them to fewer gems instead.');
  return activityView(await prisma.gemActivity.update({ where: { id }, data: { archivedAt: archived ? now : null } }));
}

/** Activities each Volunteer has completed (approved claim or automatic award). */
async function doneActivityIds(userIds: string[]): Promise<Map<string, Set<string>>> {
  const out = new Map<string, Set<string>>(userIds.map((u) => [u, new Set<string>()]));
  if (!userIds.length) return out;
  const referral = await activityByKey('REFERRAL');
  const [claims, awards] = await Promise.all([
    prisma.gemClaim.findMany({ where: { userId: { in: userIds }, status: 'APPROVED', activityId: { not: null } }, select: { userId: true, activityId: true } }),
    prisma.gemAward.findMany({ where: { userId: { in: userIds } }, select: { userId: true, activityId: true, kind: true } }),
  ]);
  for (const c of claims) out.get(c.userId)?.add(c.activityId!);
  for (const a of awards) {
    if (a.activityId) out.get(a.userId)?.add(a.activityId);
    if (a.kind === 'INVITE' && referral) out.get(a.userId)?.add(referral.id);
  }
  return out;
}

/**
 * Award eligibility: a Volunteer must have done every compulsory gem activity before they can be
 * picked as Volunteer of the month or ask for a recommendation letter.
 */
export async function awardEligibility(userIds: string[]) {
  const compulsory = await prisma.gemActivity.findMany({ where: { compulsory: true, archivedAt: null }, orderBy: { sortOrder: 'asc' } });
  const done = await doneActivityIds(userIds);
  return new Map(
    userIds.map((u) => {
      const missing = compulsory.filter((a) => !done.get(u)?.has(a.id)).map((a) => ({ id: a.id, name: a.name }));
      return [u, { eligible: missing.length === 0, missing }];
    }),
  );
}

/** App "Earn gems" list: every activity, what it gives, how often the Volunteer did it, and eligibility. */
export async function myActivities(userId: string) {
  const [activities, claims, awards, eligibility] = await Promise.all([
    prisma.gemActivity.findMany({ where: { archivedAt: null }, orderBy: { sortOrder: 'asc' } }),
    prisma.gemClaim.groupBy({ by: ['activityId'], where: { userId, status: 'APPROVED' }, _count: true }),
    prisma.gemAward.findMany({ where: { userId }, select: { activityId: true, kind: true } }),
    awardEligibility([userId]),
  ]);
  const counts = new Map<string, number>();
  for (const c of claims) if (c.activityId) counts.set(c.activityId, c._count);
  for (const a of awards) {
    const id = a.activityId ?? (a.kind === 'INVITE' ? activities.find((x) => x.key === 'REFERRAL')?.id : undefined);
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return {
    activities: activities.map((a) => ({ ...activityView(a), timesDone: counts.get(a.id) ?? 0, done: (counts.get(a.id) ?? 0) > 0 })),
    awards: eligibility.get(userId)!,
  };
}

// ---------- automatic activities ----------

/**
 * Welcome bonus: once per Volunteer, after "Your details". Also checked when the app loads the gems,
 * so Volunteers who joined before the offer get it too. Setting it to 0 gems stops the offer.
 */
export async function giveWelcomeBonus(userId: string) {
  const activity = await activityByKey('WELCOME');
  if (!activity || activity.archivedAt || activity.gems <= 0) return;
  if (await prisma.gemAward.findUnique({ where: { userId_activityId: { userId, activityId: activity.id } }, select: { id: true } })) return;
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null, detailsCompletedAt: { not: null } }, select: { id: true } });
  if (!user) return;
  try {
    await prisma.gemAward.create({
      data: { userId, kind: 'ACTIVITY', activityId: activity.id, gems: activity.gems, reason: activity.name },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return; // already given
    throw err;
  }
  logger.info(`Gem activity ${activity.key} for ${userId}`);
  // The Volunteer is in the app right now, so the alert goes in their list without a phone push.
  await notifyVolunteers(
    [userId],
    'GEM_CLAIM_UPDATE',
    { title: `Welcome! You got ${activity.gems} gems`, body: 'A gift for joining. Do good deeds to collect more, and spend your gems on rewards.', link: 'gems' },
    { push: false },
  );
}

/** The Volunteer's welcome bonus and whether the app still has to show the celebration. */
export async function welcomeBonus(userId: string) {
  const award = await prisma.gemAward.findFirst({ where: { userId, activity: { key: 'WELCOME' } }, select: { gems: true, seenAt: true } });
  return award ? { gems: award.gems, showPopup: !award.seenAt } : null;
}

export async function welcomeBonusSeen(userId: string, now = new Date()) {
  await prisma.gemAward.updateMany({ where: { userId, activity: { key: 'WELCOME' }, seenAt: null }, data: { seenAt: now } });
}

/**
 * Awards that count for Volunteer of the month and as good deeds in letters. The welcome bonus is a
 * gift for joining: part of everyone's gem total and the gem leaderboard, but not counted there.
 */
export async function competitionAwards(): Promise<Prisma.GemAwardWhereInput> {
  const welcome = await activityByKey('WELCOME');
  return welcome ? { OR: [{ activityId: null }, { activityId: { not: welcome.id } }] } : {};
}

/** "Complete volunteer profile": name, birthday, phone, photo and at least one skill. Once per Volunteer. */
export async function checkProfileComplete(userId: string) {
  const activity = await activityByKey('PROFILE_COMPLETE');
  if (!activity || activity.archivedAt || activity.gems <= 0) return;
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
  const p = user?.profile;
  if (!user?.phone || !p?.name || !p.birthday || !p.imageUrl || !p.skills?.length) return;
  try {
    await prisma.gemAward.create({
      data: { userId, kind: 'ACTIVITY', activityId: activity.id, gems: activity.gems, reason: activity.name },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return; // already given
    throw err;
  }
  logger.info(`Gem activity ${activity.key} for ${userId}`);
  await notifyVolunteers([userId], 'GEM_CLAIM_UPDATE', {
    title: `You earned ${activity.gems} gems`,
    body: 'Your volunteer profile is complete. Thank you!',
    link: 'gems',
  });
}
