import { AwardConfig, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { PortalAccess } from '../portalAccess';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { configOf, currentFramework, recordEvent, requireAdmin } from './common';
import { criteriaOf } from './scoring';
import { loadRows, Row } from './analyticsService';

// Recognition and award eligibility (ZPERS section 17). Shortlists come from approved,
// published, non-withheld evaluations. An award's selection score is kept separate from the
// official Project Excellence score, and nobody wins until an administrator decides.

export interface AwardInput {
  name: string;
  description?: string | null;
  level: 'PROJECT' | 'CLUB';
  method: 'WEIGHTED' | 'CLUB_AVERAGE' | 'CLUB_IMPROVEMENT';
  periodStart: Date;
  periodEnd: Date;
  categories?: string[];
  criteriaWeights?: Record<string, number>;
  minScore?: number | null;
  minEvidence?: number;
  requireVerifiedImpact?: boolean;
  minProjectCount?: number;
  tieBreak?: 'FINAL_SCORE' | 'IMPACT' | 'EARLIEST' | 'MORE_PROJECTS';
  eligibilityNotes?: string | null;
  approvalNotes?: string | null;
  leaderboardVisible?: boolean;
}

const yearRange = (y: number) => ({ periodStart: new Date(Date.UTC(y, 0, 1)), periodEnd: new Date(Date.UTC(y, 11, 31, 23, 59, 59)) });

/** The standard awards from the specification, with suggested criterion weights. */
export function standardAwards(year: number): AwardInput[] {
  const p = (name: string, weights: Record<string, number>, extra: Partial<AwardInput> = {}): AwardInput => ({ name, level: 'PROJECT', method: 'WEIGHTED', criteriaWeights: weights, minScore: 60, ...yearRange(year), ...extra });
  return [
    p('Best Project of the Year', {}, { minScore: 70, description: 'Highest official Project Excellence score.' }),
    p('Best Environmental Impact Project', { C02: 3, C01: 1, C04: 1 }, { requireVerifiedImpact: true }),
    p('Best Project Leadership', { C06: 3, C05: 1, C08: 1 }),
    p('Best Teamwork', { C07: 3, C06: 1 }),
    p('Best Volunteer Engagement', { C09: 3, C07: 1 }),
    p('Best Sustainable Initiative', { C04: 3, C02: 1 }),
    p('Most Innovative Project', { C13: 3, C02: 1 }),
    p('Best Media and PR Campaign', { C14: 3, C15: 1 }),
    p('Best Social Media Campaign', { C15: 3, C14: 1 }),
    p('Best Managed Project', { C05: 2, C08: 2, C12: 1 }),
    p('Most Resource-Efficient Project', { C11: 3, C12: 1, C02: 1 }),
    p('Best Community Engagement Project', { C10: 2, C03: 1, C09: 1 }),
    { name: 'Most Improved University Club', level: 'CLUB', method: 'CLUB_IMPROVEMENT', minProjectCount: 2, minScore: null, ...yearRange(year), description: 'Biggest rise in average official score compared with the previous period.' },
  ];
}

async function validate(input: Partial<AwardInput>) {
  const keys = new Set(criteriaOf(configOf(await currentFramework())).map((c) => c.key));
  for (const [k, w] of Object.entries(input.criteriaWeights ?? {})) {
    if (!keys.has(k)) throw new BadRequestError(`Unknown criterion ${k}.`);
    if (!(typeof w === 'number' && w > 0)) throw new BadRequestError('Criterion weights must be above 0.');
  }
  if (input.periodStart && input.periodEnd && input.periodEnd <= input.periodStart) throw new BadRequestError('The period must end after it starts.');
  if (input.level === 'PROJECT' && input.method && input.method !== 'WEIGHTED') throw new BadRequestError('Project awards use weighted criteria.');
  if (input.level === 'CLUB' && input.method === 'WEIGHTED') throw new BadRequestError('Club awards use club average or improvement.');
}

function view(a: AwardConfig) {
  return { ...a, minScore: a.minScore === null ? null : Number(a.minScore) };
}

export async function listAwards(access: PortalAccess) {
  const admin = access.national;
  const awards = await prisma.awardConfig.findMany({ where: admin ? {} : { leaderboardVisible: true, archivedAt: null }, orderBy: [{ archivedAt: 'asc' }, { periodStart: 'desc' }, { name: 'asc' }], include: { candidates: { select: { status: true } } } });
  return awards.map((a) => ({ ...view(a), candidates: undefined, shortlisted: a.candidates.length, winners: a.candidates.filter((c) => c.status === 'WINNER').length }));
}

export async function createAward(access: PortalAccess, input: AwardInput) {
  await requireAdmin(access);
  await validate(input);
  const a = await prisma.awardConfig.create({ data: { ...input, criteriaWeights: input.criteriaWeights ?? {}, categories: input.categories ?? [], minScore: input.minScore ?? null, createdById: access.portalUserId } });
  return view(a);
}

export async function addStandardAwards(access: PortalAccess, year: number) {
  await requireAdmin(access);
  const existing = new Set((await prisma.awardConfig.findMany({ where: { periodStart: yearRange(year).periodStart }, select: { name: true } })).map((a) => a.name));
  let created = 0;
  for (const a of standardAwards(year)) {
    if (existing.has(a.name)) continue;
    await prisma.awardConfig.create({ data: { ...a, criteriaWeights: a.criteriaWeights ?? {}, categories: a.categories ?? [], minScore: a.minScore ?? null, createdById: access.portalUserId } });
    created++;
  }
  return { created };
}

export async function updateAward(access: PortalAccess, id: string, input: Partial<AwardInput> & { archived?: boolean }) {
  await requireAdmin(access);
  const a = await prisma.awardConfig.findUnique({ where: { id } });
  if (!a) throw new NotFoundError('Award not found.');
  const { archived, ...rest } = input;
  await validate({ level: a.level, ...rest });
  const updated = await prisma.awardConfig.update({
    where: { id },
    data: { ...rest, ...(rest.minScore !== undefined ? { minScore: rest.minScore } : {}), ...(archived !== undefined ? { archivedAt: archived ? new Date() : null } : {}) },
  });
  return view(updated);
}

function selection(a: AwardConfig, r: Row): number | null {
  const weights = a.criteriaWeights as Record<string, number>;
  const entries = Object.entries(weights);
  if (!entries.length) return r.finalScore;
  let sum = 0;
  let w = 0;
  for (const [k, weight] of entries) {
    const c = r.criteria?.find((x) => x.key === k);
    if (!c || c.rating === null) return null;
    sum += c.rating * weight;
    w += weight;
  }
  // Same 0-100 scale as the official score, but a different number: it only ranks this award.
  return Math.round((sum / w) * 10 * 1000) / 1000;
}

async function eligibleRows(a: AwardConfig, from: Date, to: Date) {
  const rows = (await loadRows({})).filter((r) => r.published && !r.withheld && r.approvedAt && r.startAt && r.startAt >= from && r.startAt <= to);
  const filtered = rows.filter((r) => (!a.categories.length || a.categories.includes(r.category ?? '')) && (a.minScore === null || (r.finalScore ?? 0) >= Number(a.minScore)));
  const ids = filtered.map((r) => r.id);
  const evidence = await prisma.evidenceFile.groupBy({ by: ['projectId'], where: { projectId: { in: ids }, removedAt: null }, _count: true });
  const verified = await prisma.evidenceVerification.findMany({ where: { evaluation: { projectId: { in: ids } }, subject: { startsWith: 'impact:' }, status: 'VERIFIED' }, select: { evaluation: { select: { projectId: true } } } });
  const verifiedProjects = new Set(verified.map((v) => v.evaluation.projectId));
  return filtered.filter((r) => (evidence.find((e) => e.projectId === r.id)?._count ?? 0) >= a.minEvidence && (!a.requireVerifiedImpact || verifiedProjects.has(r.id)));
}

interface Candidate { subjectId: string; selectionScore: number; officialScore: number | null; sampleSize: number; details: Prisma.InputJsonValue; tie: number[] }

function tieKey(a: AwardConfig, r: { finalScore: number | null; impact: number | null; approvedAt: Date | null; sample: number }): number[] {
  switch (a.tieBreak) {
    case 'IMPACT': return [r.impact ?? 0, r.finalScore ?? 0];
    case 'EARLIEST': return [-(r.approvedAt?.getTime() ?? 0)];
    case 'MORE_PROJECTS': return [r.sample, r.finalScore ?? 0];
    default: return [r.finalScore ?? 0, r.impact ?? 0];
  }
}

const avg = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** Builds (or rebuilds) the shortlist. Decided winners are kept; nothing is declared automatically. */
export async function generateShortlist(access: PortalAccess, awardId: string) {
  await requireAdmin(access);
  const a = await prisma.awardConfig.findUnique({ where: { id: awardId }, include: { candidates: true } });
  if (!a) throw new NotFoundError('Award not found.');
  if (a.candidates.some((c) => c.status === 'WINNER')) throw new ConflictError('A winner has been decided. Remove the decision before regenerating the shortlist.');
  const rows = await eligibleRows(a, a.periodStart, a.periodEnd);
  const framework = configOf(await currentFramework());
  const minSample = Math.max(a.minProjectCount, a.level === 'CLUB' ? framework.visibility.minProjectsForRanking : 1);
  let candidates: Candidate[] = [];
  if (a.level === 'PROJECT') {
    candidates = rows
      .map((r) => {
        const s = selection(a, r);
        if (s === null) return null;
        const c: Candidate = {
          subjectId: r.id, selectionScore: s, officialScore: r.finalScore, sampleSize: 1, details: { title: r.title, club: r.club?.name ?? null, classification: r.classification },
          tie: tieKey(a, { finalScore: r.finalScore, impact: r.criteria?.find((x) => x.key === 'C02')?.rating ?? null, approvedAt: r.approvedAt, sample: 1 }),
        };
        return c;
      })
      .filter((x): x is Candidate => !!x);
  } else {
    const byClub = new Map<string, Row[]>();
    for (const r of rows) if (r.club) byClub.set(r.club.id, [...(byClub.get(r.club.id) ?? []), r]);
    let previous = new Map<string, Row[]>();
    if (a.method === 'CLUB_IMPROVEMENT') {
      const span = a.periodEnd.getTime() - a.periodStart.getTime();
      const prevRows = await eligibleRows(a, new Date(a.periodStart.getTime() - span), new Date(a.periodStart.getTime() - 1));
      previous = new Map();
      for (const r of prevRows) if (r.club) previous.set(r.club.id, [...(previous.get(r.club.id) ?? []), r]);
    }
    for (const [clubId, list] of byClub) {
      // Small samples are left out so one project can't make a club "best" or "most improved".
      if (list.length < minSample) continue;
      const now = avg(list.map((r) => r.finalScore!));
      if (a.method === 'CLUB_IMPROVEMENT') {
        const prev = previous.get(clubId) ?? [];
        if (prev.length < minSample) continue;
        const before = avg(prev.map((r) => r.finalScore!));
        candidates.push({ subjectId: clubId, selectionScore: Math.round((now - before) * 1000) / 1000, officialScore: Math.round(now * 100) / 100, sampleSize: list.length, details: { club: list[0].club!.name, previousAverage: Math.round(before * 100) / 100, previousCount: prev.length, currentAverage: Math.round(now * 100) / 100 }, tie: tieKey(a, { finalScore: now, impact: null, approvedAt: null, sample: list.length }) });
      } else {
        candidates.push({ subjectId: clubId, selectionScore: Math.round(now * 1000) / 1000, officialScore: Math.round(now * 100) / 100, sampleSize: list.length, details: { club: list[0].club!.name }, tie: tieKey(a, { finalScore: now, impact: null, approvedAt: null, sample: list.length }) });
      }
    }
  }
  candidates.sort((x, y) => y.selectionScore - x.selectionScore || cmp(y.tie, x.tie));
  await prisma.$transaction(async (tx) => {
    await tx.awardCandidate.deleteMany({ where: { awardId } });
    let rank = 0;
    for (const [i, c] of candidates.entries()) {
      // Equal selection score and tie-break values share a rank.
      if (i === 0 || c.selectionScore !== candidates[i - 1].selectionScore || cmp(c.tie, candidates[i - 1].tie) !== 0) rank = i + 1;
      await tx.awardCandidate.create({ data: { awardId, subjectId: c.subjectId, selectionScore: c.selectionScore, officialScore: c.officialScore, sampleSize: c.sampleSize, rank, details: c.details } });
    }
  });
  return getAward(access, awardId);
}

function cmp(a: number[], b: number[]) {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

export async function getAward(access: PortalAccess, awardId: string) {
  const a = await prisma.awardConfig.findUnique({ where: { id: awardId }, include: { candidates: { orderBy: { rank: 'asc' } } } });
  if (!a) throw new NotFoundError('Award not found.');
  if (!access.national && (!a.leaderboardVisible || a.archivedAt)) throw new ForbiddenError('This leaderboard isn’t shared.');
  const framework = configOf(await currentFramework());
  const list = access.national ? a.candidates : a.candidates.filter((c) => c.status !== 'NOT_SELECTED');
  return {
    ...view(a),
    candidates: list.map((c) => ({
      id: c.id, subjectId: c.subjectId, rank: c.rank, selectionScore: Number(c.selectionScore), officialScore: c.officialScore === null ? null : Number(c.officialScore),
      sampleSize: c.sampleSize, smallSample: a.level === 'CLUB' && c.sampleSize < framework.visibility.minProjectsForRanking, details: c.details, status: c.status, decidedAt: c.decidedAt, note: access.national ? c.note : null,
    })),
  };
}

export async function decideCandidate(access: PortalAccess, candidateId: string, input: { status: 'WINNER' | 'NOT_SELECTED' | 'SHORTLISTED'; note?: string | null }) {
  await requireAdmin(access);
  const c = await prisma.awardCandidate.findUnique({ where: { id: candidateId }, include: { award: true } });
  if (!c) throw new NotFoundError('Candidate not found.');
  await prisma.$transaction(async (tx) => {
    await tx.awardCandidate.update({ where: { id: candidateId }, data: { status: input.status, note: input.note ?? null, decidedById: access.portalUserId, decidedAt: new Date() } });
    if (c.award.level === 'PROJECT') await recordEvent(tx, c.subjectId, access.portalUserId, input.status === 'WINNER' ? 'AWARD_WON' : 'AWARD_DECISION', { award: c.award.name, status: input.status });
  });
  return { id: candidateId, status: input.status };
}
