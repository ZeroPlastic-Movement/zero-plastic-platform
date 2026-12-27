import { adultSince, isUnder18, photoForOthers } from '../utils/age';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { PortalAccess, isDistrictLevel, requireManagedClub, ClubSide, clubSideWhere } from './portalAccess';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { awardEligibility, competitionAwards } from './gemActivityService';
import { notifyClubLeaders, notifyDistrictTeam, notifyVolunteers } from './notificationService';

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
  if (!m) throw new BadRequestError('Month must look like 2027-01.');
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  return { gte: new Date(Date.UTC(y, mo, 1) - SL_OFFSET), lt: new Date(Date.UTC(y, mo + 1, 1) - SL_OFFSET) };
}

// ---------- volunteer app: peer nominations ----------

async function myMembership(userId: string) {
  const m = await prisma.clubMembership.findFirst({ where: { userId, status: 'ACTIVE' }, include: { club: { select: { name: true, districtId: true } } } });
  if (!m) throw new ForbiddenError('Join a chapter first.');
  return m;
}

export async function myNomination(userId: string, now = new Date()) {
  const month = monthKey(now);
  const n = await prisma.monthNomination.findUnique({
    where: { month_nominatorId: { month, nominatorId: userId } },
    include: { nominee: { select: { verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } } } },
  });
  return {
    month,
    nomination: n ? { nomineeId: n.nomineeId, name: n.nominee.profile?.name ?? null, photoUrl: n.nominee.profile?.imageUrl ?? null, verified: isVerified(n.nominee), reason: n.reason } : null,
  };
}

/** Volunteers of my chapter to pick from (not me). Anyone can join a school club, so adults don't get a list of the children in it. */
export async function chapterVolunteers(userId: string, q?: string) {
  const m = await myMembership(userId);
  const now = new Date();
  const mine = await prisma.profile.findUnique({ where: { userId }, select: { birthday: true } });
  const rows = await prisma.clubMembership.findMany({
    where: {
      clubId: m.clubId,
      status: 'ACTIVE',
      userId: { not: userId },
      ...(isUnder18(mine?.birthday, now) ? {} : { AND: { user: { profile: { OR: [{ birthday: null }, { birthday: { lte: adultSince(now) } }] } } } }),
      ...(q ? { user: { profile: { name: { contains: q, mode: 'insensitive' as const } } } } : {}),
    },
    include: { user: { select: { verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true, birthday: true } } } } },
    take: 50,
  });
  return rows.map((r) => ({ userId: r.userId, name: r.user.profile?.name ?? 'Volunteer', photoUrl: photoForOthers(r.user.profile, now), verified: isVerified(r.user) }));
}

/** Nominate someone in my chapter for this month. One nomination a month; it can be changed. */
export async function nominate(userId: string, nomineeId: string, reason: string, now = new Date()) {
  const m = await myMembership(userId);
  if (nomineeId === userId) throw new BadRequestError('You can’t nominate yourself.');
  const nominee = await prisma.clubMembership.findFirst({ where: { userId: nomineeId, clubId: m.clubId, status: 'ACTIVE' } });
  if (!nominee) throw new NotFoundError('Pick a Volunteer from your chapter.');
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

export async function candidates(access: PortalAccess, districtId: string, month: string, limit = 20, side?: ClubSide) {
  if (!isDistrictLevel(access, districtId)) throw new ForbiddenError('Only this district’s District Director or the national team can see candidates.');
  const list = await rank({ districtId, deletedAt: null, ...clubSideWhere(side) }, month);
  // Mark each chapter's own Volunteer of the month (chosen automatically once the month is over).
  const chapterWins = await prisma.chapterMonthAward.findMany({ where: { month, club: { districtId } }, select: { userId: true } });
  const won = new Set(chapterWins.map((w) => w.userId));
  return { month, districtId, weights: WEIGHTS, candidates: list.slice(0, limit).map((c) => ({ ...c, chapterWinner: won.has(c.userId) })) };
}

/** Ranks the Volunteers of some chapters for a month; each part is compared with the best among them. */
async function rank(clubWhere: Prisma.ClubWhereInput, month: string) {
  const range = monthRange(month);
  const members = await prisma.clubMembership.findMany({
    where: { status: 'ACTIVE', club: clubWhere, user: { status: { not: 'BANNED' }, deletedAt: null } },
    include: { club: { select: { name: true } }, user: { select: { verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } } } },
  });
  const ids = members.map((m) => m.userId);
  if (!ids.length) return [];
  const inMonth = { startAt: range };
  const [entries, rsvps, attendances, roles, positions, claims, awards, noms] = await Promise.all([
    prisma.pointsEntry.findMany({ where: { userId: { in: ids }, status: 'ADDED', project: inMonth }, select: { userId: true, minutes: true } }),
    prisma.rsvp.findMany({ where: { userId: { in: ids }, status: 'GOING', project: { ...inMonth, status: 'APPROVED', format: 'IN_PERSON' } }, select: { userId: true, projectId: true, project: { select: { startAt: true, durationMinutes: true } } } }),
    prisma.attendance.findMany({ where: { userId: { in: ids }, project: { ...inMonth, status: { not: 'SUSPENDED' } } }, select: { userId: true, projectId: true } }),
    prisma.projectRole.findMany({ where: { userId: { in: ids }, project: { ...inMonth, status: 'APPROVED' } }, select: { userId: true } }),
    prisma.clubPosition.findMany({ where: { userId: { in: ids }, status: 'ACTIVE', term: Number(month.slice(0, 4)) }, select: { userId: true } }),
    prisma.gemClaim.findMany({ where: { userId: { in: ids }, status: 'APPROVED', reviewedAt: range }, select: { userId: true, gems: true } }),
    prisma.gemAward.findMany({ where: { userId: { in: ids }, createdAt: range, ...(await competitionAwards()) }, select: { userId: true, gems: true } }),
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
        verified: isVerified(m.user),
        chapter: m.club.name,
        score: Math.round(score),
        parts: { ...p, hours: Math.round(p.hours * 10) / 10, reliability: p.reliability === null ? null : Math.round(p.reliability * 100) },
        eligible: e.eligible,
        missing: e.missing.map((x) => x.name),
      };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  return list;
}

// ---------- each chapter's Volunteer of the month (automatic) ----------

function monthLabel(month: string) {
  return new Date(`${month}-15T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

/**
 * After a month ends, the chapter's top-ranked Volunteer who finished the compulsory gem
 * activities becomes its Volunteer of the month. Saved once; the Volunteer and the chapter's leaders
 * are told. Returns the saved award, or null when nobody qualified.
 */
export async function settleChapterMonth(clubId: string, month: string, now = new Date()) {
  if (month >= monthKey(now)) return null; // not over yet
  const saved = await prisma.chapterMonthAward.findUnique({ where: { month_clubId: { month, clubId } } });
  if (saved) return saved;
  const club = await prisma.club.findUnique({ where: { id: clubId }, select: { name: true } });
  if (!club) return null;
  const top = (await rank({ id: clubId }, month)).find((c) => c.eligible);
  if (!top) return null;
  let award;
  try {
    award = await prisma.chapterMonthAward.create({
      data: { month, clubId, userId: top.userId, score: top.score, scores: top.parts as unknown as Prisma.InputJsonValue, createdAt: now },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return prisma.chapterMonthAward.findUnique({ where: { month_clubId: { month, clubId } } });
    }
    throw err;
  }
  await notifyVolunteers([top.userId], 'MONTH_AWARD', {
    title: 'You’re your chapter’s Volunteer of the month!',
    body: `${club.name}, ${monthLabel(month)}. Thank you!`,
    link: 'awards',
  });
  await notifyClubLeaders(clubId, 'MONTH_CHAPTER', {
    title: `Volunteer of the month: ${top.name}`,
    body: `${top.name} is ${club.name}'s Volunteer of the month for ${monthLabel(month)}.`,
    link: `/volunteer-of-the-month/?view=chapter&clubId=${clubId}&month=${month}`,
  });
  return award;
}

/** Portal: a chapter's ranking for a month and its Volunteer of the month (chapter leaders and above). */
export async function chapterMonth(access: PortalAccess, clubId: string, month: string, now = new Date()) {
  const club = await requireManagedClub(access, clubId);
  monthRange(month);
  const list = await rank({ id: clubId }, month);
  const award = await settleChapterMonth(clubId, month, now);
  const winner = award ? (list.find((c) => c.userId === award.userId) ?? (await awardPerson(award.userId))) : null;
  return {
    month,
    club: { id: club.id, name: club.name },
    weights: WEIGHTS,
    ended: month < monthKey(now),
    // Past months: the saved winner. This month: who is leading so far.
    winner: winner ? { ...winner, score: award!.score } : null,
    leading: month >= monthKey(now) ? (list.find((c) => c.eligible) ?? null) : null,
    candidates: list.slice(0, 30),
  };
}

async function awardPerson(userId: string) {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } } });
  return { userId, name: u?.profile?.name ?? 'Volunteer', photoUrl: u?.profile?.imageUrl ?? null, verified: isVerified(u) };
}

/** Recent chapter winners (portal history and the app). */
export async function listChapterAwards(filter: { clubId?: string; month?: string; userId?: string }) {
  const rows = await prisma.chapterMonthAward.findMany({
    where: { ...(filter.clubId ? { clubId: filter.clubId } : {}), ...(filter.month ? { month: filter.month } : {}), ...(filter.userId ? { userId: filter.userId } : {}) },
    include: { club: { select: { name: true } }, user: { select: { verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } } } },
    orderBy: [{ month: 'desc' }],
    take: 60,
  });
  return rows.map((a) => ({
    id: a.id,
    month: a.month,
    chapter: { id: a.clubId, name: a.club.name },
    userId: a.userId,
    name: a.user.profile?.name ?? 'Volunteer',
    photoUrl: a.user.profile?.imageUrl ?? null,
    verified: isVerified(a.user),
    score: a.score,
  }));
}

/** Early each month: pick every chapter's Volunteer of the month for last month (once per chapter). */
export async function settleAllChapters(now = new Date()) {
  const month = previousMonth(now);
  const sl = new Date(now.getTime() + SL_OFFSET);
  if (sl.getUTCDate() > 7) return 0;
  const doneKey = `chapterMonthDone:${month}`;
  if (await prisma.appSetting.findUnique({ where: { key: doneKey } })) return 0;
  const clubs = await prisma.club.findMany({ where: { deletedAt: null, memberships: { some: { status: 'ACTIVE' } } }, select: { id: true } });
  let n = 0;
  for (const c of clubs) if (await settleChapterMonth(c.id, month, now)) n++;
  await prisma.appSetting.create({ data: { key: doneKey, value: { chapters: clubs.length, winners: n } } }).catch(() => undefined);
  return n;
}

// ---------- awards ----------

function awardView(a: Prisma.MonthAwardGetPayload<{ include: { user: { select: { verifiedAt: true; memberships: typeof verifiedMemberships; profile: { select: { name: true; imageUrl: true } } } }; district: { select: { name: true } } } }>) {
  return {
    id: a.id,
    month: a.month,
    district: { id: a.districtId, name: a.district.name },
    userId: a.userId,
    name: a.user.profile?.name ?? 'Volunteer',
    photoUrl: a.user.profile?.imageUrl ?? null,
    verified: isVerified(a.user),
    note: a.note,
    createdAt: a.createdAt,
  };
}
const awardInclude = { user: { select: { verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } } }, district: { select: { name: true } } } as const;

/** The District Director picks the Volunteer of the month from the candidates. */
export async function chooseWinner(access: PortalAccess, input: { month: string; districtId: string; userId: string; note?: string }, now = new Date()) {
  if (!isDistrictLevel(access, input.districtId)) throw new ForbiddenError('Only this district’s District Director or the national team can choose.');
  monthRange(input.month);
  if (input.month > monthKey(now)) throw new BadRequestError('That month hasn’t started yet.');
  const list = await candidates(access, input.districtId, input.month, 100000);
  const c = list.candidates.find((x) => x.userId === input.userId);
  if (!c) throw new BadRequestError('Pick one of the candidates.');
  if (!c.eligible) throw new ConflictError(`Not eligible yet: still to do ${c.missing.join(', ')}.`);
  let award;
  try {
    award = await prisma.monthAward.create({
      data: { month: input.month, districtId: input.districtId, userId: input.userId, note: input.note?.trim() || null, scores: { score: c.score, ...c.parts } as Prisma.InputJsonValue, approvedById: access.portalUserId, createdAt: now },
      include: awardInclude,
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') throw new ConflictError('This district already has a Volunteer of the month for that month.');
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
  if (!a) throw new NotFoundError('We couldn’t find that.');
  if (!isDistrictLevel(access, a.districtId)) throw new ForbiddenError('Only this district’s District Director or the national team can change it.');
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

/** App: district winners, plus the Volunteer's own chapter winners and any chapter awards they won. */
export async function appAwards(userId: string, month?: string) {
  const own = await prisma.clubMembership.findFirst({ where: { userId, status: 'ACTIVE' }, select: { clubId: true } });
  const [awards, chapterAwards, mine] = await Promise.all([
    listAwards({ month }),
    own ? listChapterAwards({ clubId: own.clubId, month }) : Promise.resolve([]),
    listChapterAwards({ userId }),
  ]);
  return { awards, chapterAwards, myChapterAwards: mine };
}
