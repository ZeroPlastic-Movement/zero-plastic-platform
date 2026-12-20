import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { PortalAccess, isDistrictLevel } from './portalAccess';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { awardEligibility } from './gemActivityService';
import { notifyDistrictTeam, notifyVolunteers } from './notificationService';

// Volunteer of the month. Each district's District Director (management) picks one Volunteer a
// month from candidates the system ranks; the national team can pick for any district. Claude's
// choice of scope: one per district, so every district has its own winner.
//
// Candidate score (0 to 100) from the month's verified activity, each part compared with the best in
// the district: participation (project hours) 25, reliability (turned up when "going") 15,
// leadership (committee roles, Exco/board) 15, environmental contribution (gems) 15, peer
// nominations 20, community service (good deeds approved) 10.

const SL_OFFSET = 5.5 * 60 * 60 * 1000;
export const WEIGHTS = { participation: 25, reliability: 15, leadership: 15, environment: 15, peers: 20, community: 10 } as const;

export function monthKey(d = new Date()) {
  const sl = new Date(d.getTime() + SL_OFFSET);
  return `${sl.getUTCFullYear()}-${String(sl.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function previousMonth(d = new Date()) {
  const sl = new Date(d.getTime() + SL_OFFSET);
  return monthKey(new Date(Date.UTC(sl.getUTCFullYear(), sl.getUTCMonth() - 1, 15)));
}

export function monthRange(month: string) {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) throw new BadRequestError('Month must look like 2027-01');
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  return { gte: new Date(Date.UTC(y, mo, 1) - SL_OFFSET), lt: new Date(Date.UTC(y, mo + 1, 1) - SL_OFFSET) };
}

// ---------- volunteer app: peer nominations ----------

async function myMembership(userId: string) {
  const m = await prisma.clubMembership.findFirst({ where: { userId, status: 'ACTIVE' }, include: { club: { select: { name: true, districtId: true } } } });
  if (!m) throw new ForbiddenError('Join a chapter first');
  return m;
}

export async function myNomination(userId: string, now = new Date()) {
  const month = monthKey(now);
  const n = await prisma.monthNomination.findUnique({
    where: { month_nominatorId: { month, nominatorId: userId } },
    include: { nominee: { select: { profile: { select: { name: true, imageUrl: true } } } } },
  });
  return {
    month,
    nomination: n ? { nomineeId: n.nomineeId, name: n.nominee.profile?.name ?? null, photoUrl: n.nominee.profile?.imageUrl ?? null, reason: n.reason } : null,
  };
}

/** Volunteers of my chapter to pick from (not me). */
export async function chapterVolunteers(userId: string, q?: string) {
  const m = await myMembership(userId);
  const rows = await prisma.clubMembership.findMany({
    where: {
      clubId: m.clubId,
      status: 'ACTIVE',
      userId: { not: userId },
      ...(q ? { user: { profile: { name: { contains: q, mode: 'insensitive' as const } } } } : {}),
    },
    include: { user: { select: { profile: { select: { name: true, imageUrl: true } } } } },
    take: 50,
  });
  return rows.map((r) => ({ userId: r.userId, name: r.user.profile?.name ?? 'Volunteer', photoUrl: r.user.profile?.imageUrl ?? null }));
}

/** Nominate someone in my chapter for this month. One nomination a month; it can be changed. */
export async function nominate(userId: string, nomineeId: string, reason: string, now = new Date()) {
  const m = await myMembership(userId);
  if (nomineeId === userId) throw new BadRequestError('You can’t nominate yourself');
  const nominee = await prisma.clubMembership.findFirst({ where: { userId: nomineeId, clubId: m.clubId, status: 'ACTIVE' } });
  if (!nominee) throw new NotFoundError('Pick a Volunteer from your chapter');
  const month = monthKey(now);
  await prisma.monthNomination.upsert({
    where: { month_nominatorId: { month, nominatorId: userId } },
    create: { month, nominatorId: userId, nomineeId, reason: reason.trim() },
    update: { nomineeId, reason: reason.trim() },
  });
  return myNomination(userId, now);
}

// ---------- candidates ----------

export interface CandidateParts {
  hours: number;
  reliability: number | null;
  goingCount: number;
  leadership: number;
  gems: number;
  nominations: number;
  goodDeeds: number;
}

export async function candidates(access: PortalAccess, districtId: string, month: string, limit = 20) {
  if (!isDistrictLevel(access, districtId)) throw new ForbiddenError('Only this district’s District Director or the national team can see candidates');
  const range = monthRange(month);
  const members = await prisma.clubMembership.findMany({
    where: { status: 'ACTIVE', club: { districtId, deletedAt: null }, user: { status: { not: 'BANNED' }, deletedAt: null } },
    include: { club: { select: { name: true } }, user: { select: { profile: { select: { name: true, imageUrl: true } } } } },
  });
  const ids = members.map((m) => m.userId);
  if (!ids.length) return { month, districtId, weights: WEIGHTS, candidates: [] };
  const inMonth = { startAt: range };
  const [entries, rsvps, attendances, roles, positions, claims, awards, noms] = await Promise.all([
    prisma.pointsEntry.findMany({ where: { userId: { in: ids }, status: 'ADDED', project: inMonth }, select: { userId: true, minutes: true } }),
    prisma.rsvp.findMany({ where: { userId: { in: ids }, status: 'GOING', project: { ...inMonth, status: 'APPROVED', format: 'IN_PERSON' } }, select: { userId: true, projectId: true, project: { select: { startAt: true, durationMinutes: true } } } }),
    prisma.attendance.findMany({ where: { userId: { in: ids }, project: inMonth }, select: { userId: true, projectId: true } }),
    prisma.projectRole.findMany({ where: { userId: { in: ids }, project: { ...inMonth, status: 'APPROVED' } }, select: { userId: true } }),
    prisma.clubPosition.findMany({ where: { userId: { in: ids }, status: 'ACTIVE', term: Number(month.slice(0, 4)) }, select: { userId: true } }),
    prisma.gemClaim.findMany({ where: { userId: { in: ids }, status: 'APPROVED', reviewedAt: range }, select: { userId: true, gems: true } }),
    prisma.gemAward.findMany({ where: { userId: { in: ids }, createdAt: range }, select: { userId: true, gems: true } }),
    prisma.monthNomination.findMany({ where: { month, nomineeId: { in: ids } }, select: { nomineeId: true } }),
  ]);
  const now = Date.now();
  const parts = new Map<string, CandidateParts>(ids.map((id) => [id, { hours: 0, reliability: null, goingCount: 0, leadership: 0, gems: 0, nominations: 0, goodDeeds: 0 }]));
  for (const e of entries) parts.get(e.userId)!.hours += e.minutes / 60;
  const came = new Set(attendances.map((a) => `${a.userId}:${a.projectId}`));
  const going = new Map<string, { n: number; came: number }>();
  for (const r of rsvps) {
    const end = r.project.startAt && r.project.durationMinutes ? r.project.startAt.getTime() + r.project.durationMinutes * 60000 : null;
    if (!end || end > now) continue; // only projects that have ended
    const g = going.get(r.userId) ?? { n: 0, came: 0 };
    g.n++;
    if (came.has(`${r.userId}:${r.projectId}`)) g.came++;
    going.set(r.userId, g);
  }
  for (const [id, g] of going) {
    parts.get(id)!.reliability = g.n ? g.came / g.n : null;
    parts.get(id)!.goingCount = g.n;
  }
  for (const r of roles) parts.get(r.userId)!.leadership += 1;
  for (const p of new Set(positions.map((x) => x.userId))) parts.get(p)!.leadership += 1;
  for (const c of claims) {
    parts.get(c.userId)!.gems += c.gems ?? 0;
    parts.get(c.userId)!.goodDeeds += 1;
  }
  for (const a of awards) parts.get(a.userId)!.gems += a.gems;
  for (const n of noms) parts.get(n.nomineeId)!.nominations += 1;

  const max = (k: keyof CandidateParts) => Math.max(0, ...[...parts.values()].map((p) => (p[k] as number | null) ?? 0));
  const top = { hours: max('hours'), leadership: max('leadership'), gems: max('gems'), nominations: max('nominations'), goodDeeds: max('goodDeeds') };
  const share = (v: number, m: number) => (m > 0 ? v / m : 0);
  const eligibility = await awardEligibility(ids);
  const list = members
    .map((m) => {
      const p = parts.get(m.userId)!;
      const score =
        WEIGHTS.participation * share(p.hours, top.hours) +
        WEIGHTS.reliability * (p.reliability ?? 0) +
        WEIGHTS.leadership * share(p.leadership, top.leadership) +
        WEIGHTS.environment * share(p.gems, top.gems) +
        WEIGHTS.peers * share(p.nominations, top.nominations) +
        WEIGHTS.community * share(p.goodDeeds, top.goodDeeds);
      const e = eligibility.get(m.userId)!;
      return {
        userId: m.userId,
        name: m.user.profile?.name ?? 'Volunteer',
        photoUrl: m.user.profile?.imageUrl ?? null,
        chapter: m.club.name,
        score: Math.round(score),
        parts: { ...p, hours: Math.round(p.hours * 10) / 10, reliability: p.reliability === null ? null : Math.round(p.reliability * 100) },
        eligible: e.eligible,
        missing: e.missing.map((x) => x.name),
      };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, limit);
  return { month, districtId, weights: WEIGHTS, candidates: list };
}

// ---------- awards ----------

function awardView(a: Prisma.MonthAwardGetPayload<{ include: { user: { select: { profile: { select: { name: true; imageUrl: true } } } }; district: { select: { name: true } } } }>) {
  return {
    id: a.id,
    month: a.month,
    district: { id: a.districtId, name: a.district.name },
    userId: a.userId,
    name: a.user.profile?.name ?? 'Volunteer',
    photoUrl: a.user.profile?.imageUrl ?? null,
    note: a.note,
    createdAt: a.createdAt,
  };
}
const awardInclude = { user: { select: { profile: { select: { name: true, imageUrl: true } } } }, district: { select: { name: true } } } as const;

/** The District Director picks the Volunteer of the month from the candidates. */
export async function chooseWinner(access: PortalAccess, input: { month: string; districtId: string; userId: string; note?: string }, now = new Date()) {
  if (!isDistrictLevel(access, input.districtId)) throw new ForbiddenError('Only this district’s District Director or the national team can choose');
  monthRange(input.month);
  if (input.month > monthKey(now)) throw new BadRequestError('That month hasn’t started yet');
  const list = await candidates(access, input.districtId, input.month, 1000);
  const c = list.candidates.find((x) => x.userId === input.userId);
  if (!c) throw new BadRequestError('Pick one of the candidates');
  if (!c.eligible) throw new ConflictError(`Not eligible yet: still to do ${c.missing.join(', ')}`);
  let award;
  try {
    award = await prisma.monthAward.create({
      data: { month: input.month, districtId: input.districtId, userId: input.userId, note: input.note?.trim() || null, scores: { score: c.score, ...c.parts } as Prisma.InputJsonValue, approvedById: access.portalUserId, createdAt: now },
      include: awardInclude,
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictError('This district already has a Volunteer of the month for that month');
    throw err;
  }
  const label = new Date(`${input.month}-15T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  await notifyVolunteers([input.userId], 'MONTH_AWARD', {
    title: `You're Volunteer of the month!`,
    body: `${award.district.name}, ${label}.${award.note ? ` ${award.note}` : ''} Thank you!`,
    link: 'awards',
  });
  return awardView(award);
}

/** Undo a choice (for example, picked by mistake). */
export async function removeWinner(access: PortalAccess, awardId: string) {
  const a = await prisma.monthAward.findUnique({ where: { id: awardId } });
  if (!a) throw new NotFoundError('Not found');
  if (!isDistrictLevel(access, a.districtId)) throw new ForbiddenError('Only this district’s District Director or the national team can change it');
  await prisma.monthAward.delete({ where: { id: awardId } });
  return { removed: true };
}

export async function listAwards(filter: { districtId?: string; month?: string }) {
  const rows = await prisma.monthAward.findMany({
    where: { ...(filter.districtId ? { districtId: filter.districtId } : {}), ...(filter.month ? { month: filter.month } : {}) },
    include: awardInclude,
    orderBy: [{ month: 'desc' }, { district: { name: 'asc' } }],
    take: 300,
  });
  return rows.map(awardView);
}

/** First days of a month: tell District Directors last month's candidates are ready (once). */
export async function remindDistrictDirectors(now = new Date()) {
  const month = previousMonth(now);
  const sl = new Date(now.getTime() + SL_OFFSET);
  if (sl.getUTCDate() > 7) return 0;
  const link = `/volunteer-of-the-month/?month=${month}`;
  let sent = 0;
  const districts = await prisma.district.findMany({ select: { id: true, name: true } });
  const done = await prisma.monthAward.findMany({ where: { month }, select: { districtId: true } });
  const chosen = new Set(done.map((d) => d.districtId));
  for (const d of districts) {
    if (chosen.has(d.id)) continue;
    const dLink = `${link}&districtId=${d.id}`;
    if (await prisma.notification.findFirst({ where: { type: 'MONTH_CANDIDATES', link: dLink } })) continue;
    await notifyDistrictTeam(d.id, 'MONTH_CANDIDATES', {
      title: 'Pick your Volunteer of the month',
      body: `Candidates for ${d.name} are ready for ${month}.`,
      link: dLink,
    });
    sent++;
  }
  return sent;
}
