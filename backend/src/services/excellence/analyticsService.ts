import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { PortalAccess, requireManagedClub, ClubSide } from '../portalAccess';
import { displayStatus, endOf } from '../projectService';
import { ForbiddenError } from '../../utils/errors';
import { configOf, currentFramework, provinceOf, requireAdmin, toNum } from './common';
import { CriterionScore, PillarScore } from './scoring';
import { pipelineStage } from './evaluationService';
import { withheldProjectIds } from './complianceService';
import { expenseTotal, Groups, Stats } from './metrics';

// Results and analytics (ZPERS sections 15, 16 and 24). Official figures use approved
// evaluation results only; projects without one are "Not evaluated", never zero. Averages always
// carry the number of projects behind them.

const DAY = 24 * 60 * 60 * 1000;

export interface Filters {
  clubs?: ClubSide;
  universities?: string[];
  clubId?: string;
  districtId?: string;
  province?: string;
  category?: string;
  reachLevel?: string;
  from?: Date;
  to?: Date;
  year?: number;
  stage?: string;
  evaluatorId?: string;
  classification?: string;
  minScore?: number;
  maxScore?: number;
  followUp?: 'NONE' | 'OPEN' | 'OVERDUE' | 'COMPLETED';
  q?: string;
  sort?: string;
  dir?: 'asc' | 'desc';
  page?: number;
  pageSize?: number;
  /** Only published results (club and district views). */
  publishedOnly?: boolean;
}

const rowInclude = {
  club: { select: { id: true, name: true, university: true, performing: true, status: true, district: { select: { id: true, name: true } } } },
  districts: { select: { district: { select: { id: true, name: true } } } },
  excellence: { select: { status: true, volunteerStats: true, finance: true, groups: true, submittedAt: true, acceptedAt: true } },
  evaluation: {
    select: {
      id: true, stage: true, round: true, createdAt: true, publishedAt: true, currentResultId: true, dueAt: true,
      results: { select: { id: true, finalScore: true, classification: true, pillarResults: true, criterionResults: true, approvedAt: true, round: true, supersededAt: true, referenceNo: true } },
      assignments: { select: { portalUserId: true, status: true, round: true, ratings: { select: { criterionKey: true, rating: true } } } },
    },
  },
  impacts: { select: { id: true, presetKey: true, name: true, unit: true, actual: true, dataType: true, level: true } },
  followUps: { select: { status: true, dueDate: true, verification: true } },
} satisfies Prisma.ProjectInclude;

type Loaded = Prisma.ProjectGetPayload<{ include: typeof rowInclude }>;

export interface Row {
  id: string;
  title: string | null;
  club: { id: string; name: string; university: string | null } | null;
  /** Run by an active club, or a national project. */
  active: boolean;
  district: { id: string; name: string } | null;
  province: string | null;
  category: string | null;
  reachLevel: string | null;
  startAt: Date | null;
  endAt: Date | null;
  year: number | null;
  stage: ReturnType<typeof pipelineStage>;
  reportStatus: string | null;
  evaluationStage: string | null;
  official: boolean;
  published: boolean;
  finalScore: number | null;
  classification: string | null;
  referenceNo: string | null;
  approvedAt: Date | null;
  pillars: PillarScore[] | null;
  criteria: CriterionScore[] | null;
  evaluators: string[];
  withheld: boolean;
  followUp: 'NONE' | 'OPEN' | 'OVERDUE' | 'COMPLETED';
  followUpsDueSoon: number;
  volunteers: { attended: number | null; hours: number | null; activeMembership: number | null };
  finance: { income: number; expenditure: number; approvedBudget: number | null; zeroBudget: boolean };
  turnaroundDays: number | null;
  impacts: Array<{ key: string; name: string; unit: string | null; actual: number | null; dataType: string; level: string; id: string }>;
}

function followUpState(list: Loaded['followUps'], now: Date): Row['followUp'] {
  if (!list.length) return 'NONE';
  if (list.every((f) => f.status === 'COMPLETED')) return 'COMPLETED';
  if (list.some((f) => f.status !== 'COMPLETED' && f.dueDate && f.dueDate < now)) return 'OVERDUE';
  return 'OPEN';
}

function toRow(p: Loaded, withheld: Set<string>, now: Date): Row {
  const district = p.club?.district ?? p.districts[0]?.district ?? null;
  const e = p.evaluation;
  const result = e?.currentResultId ? e.results.find((r) => r.id === e.currentResultId) ?? null : null;
  const official = !!result && (e?.stage === 'APPROVED' || e?.stage === 'PUBLISHED');
  const stats = (p.excellence?.volunteerStats as Stats) ?? {};
  const finance = (p.excellence?.finance as { approvedBudget?: number; zeroBudget?: boolean }) ?? {};
  const groups = (p.excellence?.groups as Groups) ?? {};
  const income = (groups.income ?? []).reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const expenditure = (groups.expenses ?? []).reduce((s, r) => s + expenseTotal(r), 0);
  const end = endOf(p);
  return {
    id: p.id,
    title: p.title,
    club: p.club ? { id: p.club.id, name: p.club.name, university: p.club.university } : null,
    active: !p.club || (p.club.performing && p.club.status === 'ACTIVE'),
    district,
    province: provinceOf(district?.name),
    category: p.category,
    reachLevel: p.reachLevel,
    startAt: p.startAt,
    endAt: end,
    year: p.startAt ? p.startAt.getUTCFullYear() : null,
    stage: pipelineStage(p.excellence, e, { investigation: withheld.has(p.id), followUpDue: followUpState(p.followUps, now) === 'OVERDUE' }),
    reportStatus: p.excellence?.status ?? null,
    evaluationStage: e?.stage ?? null,
    official,
    published: official && e?.stage === 'PUBLISHED',
    finalScore: official && result ? Number(result.finalScore) : null,
    classification: official && result ? result.classification : null,
    referenceNo: official && result ? result.referenceNo : null,
    approvedAt: official && result ? result.approvedAt : null,
    pillars: official && result ? (result.pillarResults as unknown as PillarScore[]) : null,
    criteria: official && result ? (result.criterionResults as unknown as CriterionScore[]) : null,
    evaluators: e ? [...new Set(e.assignments.filter((a) => a.status !== 'REMOVED').map((a) => a.portalUserId))] : [],
    withheld: withheld.has(p.id),
    followUp: followUpState(p.followUps, now),
    followUpsDueSoon: p.followUps.filter((f) => f.status !== 'COMPLETED' && f.dueDate && f.dueDate >= now && f.dueDate.getTime() - now.getTime() < 14 * DAY).length,
    volunteers: {
      attended: typeof stats.attendedVolunteers === 'number' ? stats.attendedVolunteers : null,
      hours: typeof stats.volunteerHours === 'number' ? stats.volunteerHours : null,
      activeMembership: typeof stats.activeMembership === 'number' ? stats.activeMembership : null,
    },
    finance: { income, expenditure, approvedBudget: typeof finance.approvedBudget === 'number' ? finance.approvedBudget : null, zeroBudget: !!finance.zeroBudget },
    turnaroundDays: official && result && p.excellence?.submittedAt ? Math.round((result.approvedAt.getTime() - p.excellence.submittedAt.getTime()) / DAY) : null,
    impacts: p.impacts.map((i) => ({ id: i.id, key: i.presetKey ?? i.name.trim().toLowerCase(), name: i.name, unit: i.unit, actual: toNum(i.actual), dataType: i.dataType, level: i.level })),
  };
}

/** Projects in scope: ended ones, plus any with an Excellence report or evaluation. */
async function loadRows(where: Prisma.ProjectWhereInput, now = new Date()): Promise<Row[]> {
  const projects = await prisma.project.findMany({
    where: { deletedAt: null, status: { in: ['APPROVED', 'SUSPENDED'] }, ...where },
    include: rowInclude,
    orderBy: { startAt: 'desc' },
  });
  const withheld = await withheldProjectIds();
  return projects.filter((p) => displayStatus(p, now) === 'COMPLETED' || p.excellence || p.evaluation).map((p) => toRow(p, withheld, now));
}

const onSide = (r: Row, side?: ClubSide) => !side || r.active === (side === 'active');

export function applyFilters(rows: Row[], f: Filters): Row[] {
  const q = f.q?.trim().toLowerCase();
  return rows.filter((r) => {
    if (f.publishedOnly && !r.published) return false;
    if (f.universities?.length && !f.universities.includes(r.club?.university ?? '')) return false;
    if (f.clubId && r.club?.id !== f.clubId) return false;
    if (!f.clubId && !onSide(r, f.clubs)) return false;
    if (f.districtId && r.district?.id !== f.districtId) return false;
    if (f.province && r.province !== f.province) return false;
    if (f.category && r.category !== f.category) return false;
    if (f.reachLevel && r.reachLevel !== f.reachLevel) return false;
    if (f.from && (!r.startAt || r.startAt < f.from)) return false;
    if (f.to && (!r.startAt || r.startAt > f.to)) return false;
    if (f.year && r.year !== f.year) return false;
    if (f.stage && r.stage.key !== f.stage) return false;
    if (f.evaluatorId && !r.evaluators.includes(f.evaluatorId)) return false;
    if (f.classification && r.classification !== f.classification) return false;
    if (f.minScore !== undefined && (r.finalScore === null || r.finalScore < f.minScore)) return false;
    if (f.maxScore !== undefined && (r.finalScore === null || r.finalScore > f.maxScore)) return false;
    if (f.followUp && r.followUp !== f.followUp) return false;
    if (q && !`${r.title ?? ''} ${r.club?.name ?? ''} ${r.club?.university ?? ''}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 100) / 100 : null);
const median = (xs: number[]) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : Math.round(((s[m - 1] + s[m]) / 2) * 100) / 100;
};

function groupAvg(rows: Row[], key: (r: Row) => string | null) {
  const map = new Map<string, number[]>();
  for (const r of rows) {
    const k = key(r);
    if (!k || r.finalScore === null) continue;
    map.set(k, [...(map.get(k) ?? []), r.finalScore]);
  }
  return [...map.entries()].map(([k, xs]) => ({ key: k, average: avg(xs), count: xs.length })).sort((a, b) => (b.average ?? 0) - (a.average ?? 0));
}

function pillarAverages(rows: Row[]) {
  const map = new Map<string, { name: string; pct: number[] }>();
  for (const r of rows) for (const p of r.pillars ?? []) {
    const e = map.get(p.key) ?? { name: p.name, pct: [] };
    if (p.percent !== null) e.pct.push(p.percent);
    map.set(p.key, e);
  }
  return [...map.entries()].map(([key, v]) => ({ key, name: v.name, averagePercent: avg(v.pct), count: v.pct.length })).sort((a, b) => a.key.localeCompare(b.key));
}

function criterionAverages(rows: Row[]) {
  const map = new Map<string, { name: string; ratings: number[] }>();
  for (const r of rows) for (const c of r.criteria ?? []) {
    const e = map.get(c.key) ?? { name: c.name, ratings: [] };
    if (c.rating !== null) e.ratings.push(c.rating);
    map.set(c.key, e);
  }
  return [...map.entries()].map(([key, v]) => ({ key, name: v.name, averageRating: avg(v.ratings), count: v.ratings.length })).sort((a, b) => a.key.localeCompare(b.key));
}

function impactTotals(rows: Row[], verified?: Set<string>) {
  // Grouped by indicator and unit: values with different units are never added together.
  const map = new Map<string, { name: string; unit: string | null; measured: number; estimated: number; projects: Set<string> }>();
  for (const r of rows) for (const i of r.impacts) {
    if (i.actual === null) continue;
    if (verified && !verified.has(i.id)) continue;
    const k = `${i.key}|${i.unit ?? ''}`;
    const e = map.get(k) ?? { name: i.name, unit: i.unit, measured: 0, estimated: 0, projects: new Set<string>() };
    if (i.dataType === 'MEASURED') e.measured += i.actual;
    else e.estimated += i.actual;
    e.projects.add(r.id);
    map.set(k, e);
  }
  return [...map.values()].map((e) => ({ name: e.name, unit: e.unit, measured: Math.round(e.measured * 100) / 100, estimatedOrReported: Math.round(e.estimated * 100) / 100, projects: e.projects.size })).sort((a, b) => b.projects - a.projects);
}

function byMonth(rows: Row[], date: (r: Row) => Date | null, value: (r: Row) => number | null) {
  const map = new Map<string, number[]>();
  for (const r of rows) {
    const d = date(r);
    const v = value(r);
    if (!d || v === null) continue;
    const k = d.toISOString().slice(0, 7);
    map.set(k, [...(map.get(k) ?? []), v]);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, xs]) => ({ month, average: avg(xs), total: Math.round(xs.reduce((s, x) => s + x, 0) * 100) / 100, count: xs.length }));
}

export async function dashboard(access: PortalAccess, f: Filters, now = new Date()) {
  await requireAdmin(access);
  const all = (await loadRows({}, now)).filter((r) => onSide(r, f.clubs));
  const rows = applyFilters(all, f);
  const official = rows.filter((r) => r.official);
  const scores = official.map((r) => r.finalScore!);
  const framework = configOf(await currentFramework(now));
  const evaluatorIds = [...new Set(rows.flatMap((r) => r.evaluators))];
  const people = await prisma.portalUser.findMany({ where: { id: { in: evaluatorIds } }, select: { id: true, name: true } });

  // Evaluator consistency: how far each evaluator's submitted ratings sit from the final ratings.
  const consistency = new Map<string, { ratings: number[]; deviations: number[]; projects: number }>();
  const evals = await prisma.projectEvaluation.findMany({
    where: { projectId: { in: official.map((r) => r.id) } },
    select: { projectId: true, round: true, assignments: { where: { status: 'SUBMITTED' }, select: { portalUserId: true, round: true, ratings: { select: { criterionKey: true, rating: true } } } } },
  });
  for (const e of evals) {
    const row = official.find((r) => r.id === e.projectId)!;
    const finals = new Map((row.criteria ?? []).map((c) => [c.key, c.rating]));
    for (const a of e.assignments.filter((x) => x.round === e.round)) {
      const c = consistency.get(a.portalUserId) ?? { ratings: [], deviations: [], projects: 0 };
      c.projects++;
      for (const r of a.ratings) {
        if (r.rating === null) continue;
        c.ratings.push(r.rating);
        const fin = finals.get(r.criterionKey);
        if (typeof fin === 'number') c.deviations.push(Math.abs(r.rating - fin));
      }
      consistency.set(a.portalUserId, c);
    }
  }

  const weakest = new Map<string, number>();
  for (const r of official) {
    const sorted = [...(r.criteria ?? [])].filter((c) => c.rating !== null).sort((a, b) => a.rating! / 1 - b.rating! / 1).slice(0, 3);
    for (const c of sorted) weakest.set(c.key, (weakest.get(c.key) ?? 0) + 1);
  }
  const criterionNames = new Map(framework.pillars.flatMap((p) => p.criteria.map((c) => [c.key, c.name])));
  const page = Math.max(1, f.page ?? 1);
  const pageSize = Math.min(100, Math.max(5, f.pageSize ?? 20));
  const sorted = sortRows(rows, f.sort, f.dir);
  return {
    sampleSize: rows.length,
    cards: {
      completedProjects: rows.length,
      awaitingReview: rows.filter((r) => ['SUBMITTED', 'UNDER_REVIEW', 'RESUBMITTED'].includes(r.reportStatus ?? '')).length,
      awaitingClarification: rows.filter((r) => r.reportStatus === 'CLARIFICATION_REQUESTED').length,
      awaitingDiscussion: rows.filter((r) => ['EVIDENCE_VERIFICATION', 'DISCUSSION_SCHEDULED'].includes(r.evaluationStage ?? '')).length,
      inProgress: rows.filter((r) => r.evaluationStage === 'IN_PROGRESS' || r.evaluationStage === 'DISCUSSION_COMPLETED').length,
      pendingModeration: rows.filter((r) => r.evaluationStage === 'PENDING_MODERATION').length,
      awaitingApproval: rows.filter((r) => r.evaluationStage === 'PENDING_APPROVAL').length,
      evaluated: official.length,
      published: official.filter((r) => r.published).length,
      averageScore: avg(scores),
      highestScore: scores.length ? Math.max(...scores) : null,
      requiringImprovement: official.filter((r) => (r.finalScore ?? 100) < 50).length,
      followUpsDue: rows.reduce((s, r) => s + r.followUpsDueSoon, 0),
      followUpsOverdue: rows.filter((r) => r.followUp === 'OVERDUE').length,
      notEvaluated: rows.filter((r) => !r.official).length,
      underInvestigation: rows.filter((r) => r.withheld).length,
    },
    charts: {
      scoreDistribution: [...framework.classifications].sort((a, b) => a.min - b.min).map((b) => ({ key: b.key, name: b.name, count: official.filter((r) => r.classification === b.key).length })),
      histogram: Array.from({ length: 10 }, (_, i) => ({ from: i * 10, to: i * 10 + 9.99, count: scores.filter((s) => s >= i * 10 && (i === 9 ? s <= 100 : s < i * 10 + 10)).length })),
      byUniversity: groupAvg(official, (r) => r.club?.university ?? (r.club ? r.club.name : 'National projects')),
      byCategory: groupAvg(official, (r) => r.category).map((x) => ({ ...x, name: framework.categories.find((c) => c.key === x.key)?.name ?? x.key })),
      byDistrict: groupAvg(official, (r) => r.district?.name ?? null),
      pillars: pillarAverages(official),
      criteria: criterionAverages(official),
      monthlyTrend: byMonth(official, (r) => r.approvedAt, (r) => r.finalScore),
      annualTrend: groupAvg(official, (r) => (r.year ? String(r.year) : null)).sort((a, b) => a.key.localeCompare(b.key)),
      volunteerTrend: byMonth(rows, (r) => r.startAt, (r) => r.volunteers.attended).map((m, i, list) => ({ ...m, hours: byMonth(rows, (r) => r.startAt, (r) => r.volunteers.hours).find((x) => x.month === m.month)?.total ?? null, index: i, of: list.length })),
      impact: impactTotals(rows),
      finance: {
        projectsWithBudget: rows.filter((r) => r.finance.approvedBudget).length,
        averageUtilization: avg(rows.filter((r) => r.finance.approvedBudget).map((r) => Math.round((r.finance.expenditure / r.finance.approvedBudget!) * 10000) / 100)),
        totalExpenditure: rows.reduce((s, r) => s + r.finance.expenditure, 0),
        zeroBudgetProjects: rows.filter((r) => r.finance.zeroBudget || (r.finance.income === 0 && r.finance.expenditure === 0)).length,
      },
      pendingByStage: Object.entries(
        rows.reduce<Record<string, number>>((acc, r) => {
          if (!r.official && r.stage.key !== 'NOT_STARTED') acc[r.stage.label] = (acc[r.stage.label] ?? 0) + 1;
          return acc;
        }, {}),
      ).map(([label, count]) => ({ label, count })),
      turnaround: { averageDays: avg(official.map((r) => r.turnaroundDays).filter((x): x is number => x !== null)), count: official.filter((r) => r.turnaroundDays !== null).length },
      evaluatorConsistency: [...consistency.entries()].map(([id, c]) => ({
        id, name: people.find((p) => p.id === id)?.name ?? 'Evaluator', projects: c.projects, averageRating: avg(c.ratings), averageDeviation: avg(c.deviations),
      })),
      improvementAreas: [...weakest.entries()].sort((a, b) => b[1] - a[1]).map(([key, count]) => ({ key, name: criterionNames.get(key) ?? key, count })),
    },
    rows: sorted.slice((page - 1) * pageSize, page * pageSize).map(listRow),
    page,
    pageSize,
    total: rows.length,
    options: {
      universities: [...new Set(all.map((r) => r.club?.university).filter((x): x is string => !!x))].sort(),
      clubs: [...new Map(all.filter((r) => r.club).map((r) => [r.club!.id, { id: r.club!.id, name: r.club!.name }])).values()].sort((a, b) => a.name.localeCompare(b.name)),
      districts: [...new Map(all.filter((r) => r.district).map((r) => [r.district!.id, r.district!])).values()].sort((a, b) => a.name.localeCompare(b.name)),
      years: [...new Set(all.map((r) => r.year).filter((x): x is number => !!x))].sort(),
      evaluators: people,
    },
  };
}

function sortRows(rows: Row[], sort = 'startAt', dir: 'asc' | 'desc' = 'desc') {
  const k = (r: Row): string | number => {
    switch (sort) {
      case 'score': return r.finalScore ?? -1;
      case 'title': return (r.title ?? '').toLowerCase();
      case 'club': return (r.club?.name ?? '').toLowerCase();
      case 'stage': return r.stage.label;
      default: return r.startAt?.getTime() ?? 0;
    }
  };
  return [...rows].sort((a, b) => {
    const x = k(a);
    const y = k(b);
    const c = x < y ? -1 : x > y ? 1 : 0;
    return dir === 'asc' ? c : -c;
  });
}

function listRow(r: Row) {
  return {
    id: r.id, title: r.title, club: r.club, district: r.district, province: r.province, category: r.category, reachLevel: r.reachLevel, startAt: r.startAt,
    stage: r.stage, finalScore: r.finalScore, classification: r.classification, published: r.published, withheld: r.withheld, followUp: r.followUp,
    referenceNo: r.referenceNo,
  };
}

/** Projects a club or district leader can see, with their (published) results. */
export async function projectList(access: PortalAccess, f: Filters, now = new Date()) {
  const where: Prisma.ProjectWhereInput = access.national
    ? {}
    : { OR: [{ clubId: { in: access.clubIds } }, { club: { districtId: { in: access.districtIds } } }, { id: { in: access.projectIds } }, { isNational: true, districts: { some: { districtId: { in: access.districtIds } } } }] };
  const rows = applyFilters(await loadRows(where, now), f);
  // Before publication, only the national team sees scores.
  const safe = rows.map((r) => (access.national || r.published ? r : { ...r, finalScore: null, classification: null, referenceNo: null }));
  const page = Math.max(1, f.page ?? 1);
  const pageSize = Math.min(100, Math.max(5, f.pageSize ?? 20));
  return { rows: sortRows(safe, f.sort, f.dir).slice((page - 1) * pageSize, page * pageSize).map(listRow), total: rows.length, page, pageSize };
}

/** Club performance section (ZPERS section 16): published results only. */
export async function clubPerformance(access: PortalAccess, clubId: string, now = new Date()) {
  await requireManagedClub(access, clubId);
  const framework = configOf(await currentFramework(now));
  const rows = await loadRows({ clubId }, now);
  const published = rows.filter((r) => r.published && !r.withheld).sort((a, b) => (a.approvedAt?.getTime() ?? 0) - (b.approvedAt?.getTime() ?? 0));
  const scores = published.map((r) => r.finalScore!);
  const crit = criterionAverages(published).filter((c) => c.averageRating !== null);
  const sortedCrit = [...crit].sort((a, b) => (b.averageRating ?? 0) - (a.averageRating ?? 0));
  const count = (k: string) => published.filter((r) => r.classification === k).length;

  const evalIds = await prisma.projectEvaluation.findMany({ where: { projectId: { in: published.map((r) => r.id) } }, select: { id: true, projectId: true } });
  const verifications = await prisma.evidenceVerification.findMany({ where: { evaluationId: { in: evalIds.map((e) => e.id) } }, orderBy: { createdAt: 'asc' } });
  const latest = new Map<string, string>();
  for (const v of verifications) latest.set(`${v.evaluationId}|${v.subject}`, v.status);
  const verifiedImpactIds = new Set<string>();
  let verifiedHours = 0;
  for (const r of published) {
    const ev = evalIds.find((e) => e.projectId === r.id);
    if (!ev) continue;
    for (const i of r.impacts) if (latest.get(`${ev.id}|impact:${i.id}`) === 'VERIFIED') verifiedImpactIds.add(i.id);
    if (latest.get(`${ev.id}|volunteers:hours`) === 'VERIFIED' || latest.get(`${ev.id}|attendance:records`) === 'VERIFIED') verifiedHours += r.volunteers.hours ?? 0;
  }
  const followUps = await prisma.followUpCommitment.findMany({ where: { project: { clubId } }, select: { status: true } });

  let national: null | { averageScore: number | null; count: number; pillars: ReturnType<typeof pillarAverages> } = null;
  if (framework.visibility.clubSeesNationalAverage || access.national) {
    const allPublished = (await loadRows({}, now)).filter((r) => r.published && !r.withheld);
    // Anonymised: only averages, never other clubs' names or scores.
    national = { averageScore: avg(allPublished.map((r) => r.finalScore!)), count: allPublished.length, pillars: pillarAverages(allPublished) };
  }
  return {
    clubId,
    completedProjects: rows.filter((r) => r.endAt && r.endAt <= now).length,
    evaluatedProjects: published.length,
    averageScore: avg(scores),
    medianScore: median(scores),
    highestScore: scores.length ? Math.max(...scores) : null,
    latest: published.length ? { projectId: published[published.length - 1].id, title: published[published.length - 1].title, score: published[published.length - 1].finalScore, classification: published[published.length - 1].classification } : null,
    classifications: framework.classifications.map((b) => ({ key: b.key, name: b.name, count: count(b.key) })),
    requiringImprovement: published.filter((r) => (r.finalScore ?? 100) < 50).length,
    pillars: pillarAverages(published),
    strongest: sortedCrit.slice(0, 3),
    weakest: sortedCrit.slice(-3).reverse(),
    trend: published.map((r) => ({ projectId: r.id, title: r.title, date: r.approvedAt, score: r.finalScore, classification: r.classification })),
    verifiedVolunteerHours: Math.round(verifiedHours * 100) / 100,
    verifiedImpact: impactTotals(published, verifiedImpactIds),
    followUpCompletion: { completed: followUps.filter((f) => f.status === 'COMPLETED').length, total: followUps.length, percent: followUps.length ? Math.round((followUps.filter((f) => f.status === 'COMPLETED').length / followUps.length) * 100) : null },
    national,
    projects: rows.map(listRow).map((r) => (r.published ? r : { ...r, finalScore: null, classification: null })),
  };
}

// ---------- exports ----------

function cell(v: unknown): string {
  if (v === null || v === undefined) return '';
  const s = v instanceof Date ? v.toISOString().slice(0, 10) : String(v);
  // Neutralise spreadsheet formulas in user text.
  const safe = /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function csv(header: string[], lines: unknown[][]) {
  return '\uFEFF' + [header, ...lines].map((l) => l.map(cell).join(',')).join('\r\n');
}

export const EXPORTS = ['evaluations', 'universities', 'criteria', 'classifications', 'volunteers', 'impacts', 'status', 'followups', 'awards'] as const;
export type ExportKind = (typeof EXPORTS)[number];

export async function exportCsv(access: PortalAccess, kind: ExportKind, f: Filters, now = new Date()) {
  await requireAdmin(access);
  const rows = applyFilters(await loadRows({}, now), f);
  const official = rows.filter((r) => r.official);
  const date = now.toISOString().slice(0, 10);
  const framework = configOf(await currentFramework(now));
  let out: string;
  switch (kind) {
    case 'evaluations':
      out = csv(['Reference', 'Project', 'Club', 'University', 'District', 'Province', 'Category', 'Scope', 'Start', 'Score', 'Classification', 'Published', 'Withheld', ...framework.pillars.map((p) => `${p.name} %`)],
        official.map((r) => [r.referenceNo, r.title, r.club?.name, r.club?.university, r.district?.name, r.province, r.category, r.reachLevel, r.startAt, r.finalScore, r.classification, r.published ? 'Yes' : 'No', r.withheld ? 'Yes' : 'No', ...framework.pillars.map((p) => r.pillars?.find((x) => x.key === p.key)?.percent ?? '')]));
      break;
    case 'universities':
      out = csv(['University or club', 'Evaluated projects', 'Average score'], groupAvg(official, (r) => r.club?.university ?? r.club?.name ?? 'National projects').map((g) => [g.key, g.count, g.average]));
      break;
    case 'criteria': {
      const keys = framework.pillars.flatMap((p) => p.criteria);
      out = csv(['Reference', 'Project', 'Club', ...keys.map((c) => `${c.key} ${c.name} (rating)`), ...keys.map((c) => `${c.key} weighted /${c.maxMarks}`)],
        official.map((r) => [r.referenceNo, r.title, r.club?.name, ...keys.map((c) => r.criteria?.find((x) => x.key === c.key)?.rating ?? ''), ...keys.map((c) => r.criteria?.find((x) => x.key === c.key)?.weighted ?? '')]));
      break;
    }
    case 'classifications':
      out = csv(['Classification', 'Projects'], framework.classifications.map((b) => [b.name, official.filter((r) => r.classification === b.key).length]));
      break;
    case 'volunteers':
      out = csv(['Project', 'Club', 'Start', 'Volunteers attended', 'Volunteer hours', 'Active club Volunteers'], rows.map((r) => [r.title, r.club?.name, r.startAt, r.volunteers.attended, r.volunteers.hours, r.volunteers.activeMembership]));
      break;
    case 'impacts':
      out = csv(['Project', 'Club', 'Indicator', 'Unit', 'Actual', 'Data type', 'Level'], rows.flatMap((r) => r.impacts.map((i) => [r.title, r.club?.name, i.name, i.unit, i.actual, i.dataType, i.level])));
      break;
    case 'status':
      out = csv(['Project', 'Club', 'Report status', 'Evaluation stage', 'Overall stage', 'Under investigation', 'Follow-up'], rows.map((r) => [r.title, r.club?.name, r.reportStatus ?? 'Not started', r.evaluationStage ?? '', r.stage.label, r.withheld ? 'Yes' : 'No', r.followUp]));
      break;
    case 'followups': {
      const list = await prisma.followUpCommitment.findMany({ where: { projectId: { in: rows.map((r) => r.id) } }, include: { project: { select: { title: true, club: { select: { name: true } } } } }, orderBy: { dueDate: 'asc' } });
      out = csv(['Project', 'Club', 'Activity', 'Responsible', 'Due', 'Review day', 'Status', 'Verification', 'Overdue'], list.map((x) => [x.project.title, x.project.club?.name, x.activity, x.responsible, x.dueDate, x.reviewDay, x.status, x.verification, x.dueDate && x.dueDate < now && x.status !== 'COMPLETED' ? 'Yes' : 'No']));
      break;
    }
    case 'awards': {
      const cands = await prisma.awardCandidate.findMany({ include: { award: { select: { name: true, level: true } } }, orderBy: [{ awardId: 'asc' }, { rank: 'asc' }] });
      const projects = await prisma.project.findMany({ where: { id: { in: cands.map((c) => c.subjectId) } }, select: { id: true, title: true } });
      const clubs = await prisma.club.findMany({ where: { id: { in: cands.map((c) => c.subjectId) } }, select: { id: true, name: true } });
      out = csv(['Award', 'Rank', 'Project or club', 'Selection score', 'Official score', 'Projects behind it', 'Status'],
        cands.map((c) => [c.award.name, c.rank, projects.find((p) => p.id === c.subjectId)?.title ?? clubs.find((x) => x.id === c.subjectId)?.name, Number(c.selectionScore), c.officialScore ? Number(c.officialScore) : '', c.sampleSize, c.status]));
      break;
    }
    default:
      throw new ForbiddenError('Unknown export.');
  }
  return { filename: `excellence-${kind}-${date}.csv`, csv: out };
}

export { loadRows };
