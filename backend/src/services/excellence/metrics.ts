import { ratio } from './common';

// Figures worked out from the Excellence report. They help evaluators; they never set a rating.
// Every rate states its denominator, and a zero or missing denominator gives null, which the
// portal shows as "Not available".

export interface TeamRow { id: string; userId?: string | null; name: string; position?: string; responsibility?: string; contribution?: string; hours?: number | null }
export interface StakeholderRow { id: string; name: string; category: string; involvement?: string; financial?: number | null; nonFinancial?: string; responsibilities?: string; outcomes?: string; continued?: string; evidenceIds?: string[]; partnerId?: string | null }
export interface MediaRow { id: string; organization: string; type: string; date?: string | null; title?: string; url?: string; reach?: number | null; evidenceIds?: string[]; description?: string }
export interface SocialRow {
  id: string; platform: string; contentType?: string; stage?: 'PRE' | 'DURING' | 'POST'; date?: string | null; url?: string;
  reach?: number | null; impressions?: number | null; views?: number | null; reactions?: number | null; comments?: number | null;
  shares?: number | null; saves?: number | null; clicks?: number | null; source?: 'ANALYTICS' | 'ESTIMATE'; evidenceIds?: string[];
}
export interface IncomeRow { id: string; source: string; category: string; amount: number; date?: string | null; evidenceIds?: string[]; remarks?: string }
export interface ExpenseRow { id: string; category: string; description?: string; quantity?: number | null; unitCost?: number | null; total?: number | null; supplier?: string; date?: string | null; evidenceIds?: string[]; remarks?: string }
export interface InKindRow { id: string; source: string; description?: string; estimatedValue?: number | null; evidenceIds?: string[] }

export interface Groups {
  team?: TeamRow[];
  stakeholders?: StakeholderRow[];
  media?: MediaRow[];
  social?: SocialRow[];
  income?: IncomeRow[];
  expenses?: ExpenseRow[];
  inKind?: InKindRow[];
}

export interface FinanceFields { zeroBudget?: boolean; proposedBudget?: number | null; approvedBudget?: number | null; outstanding?: number | null }
export type Stats = Record<string, number | null | undefined>;

export const INCOME_CATEGORIES = ['Sponsorship', 'Club contribution', 'Participant contributions', 'Donations', 'Other income'];
export const EXPENSE_CATEGORIES = ['Materials', 'Transport', 'Food and refreshments', 'Printing and branding', 'Venue', 'Equipment', 'Waste handling', 'Other'];

const n = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const has = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

/** Section E rates. */
export function volunteerMetrics(s: Stats) {
  const attended = has(s.attendedVolunteers) ? s.attendedVolunteers : null;
  const external = has(s.externalVolunteers) ? s.externalVolunteers : 0;
  // Internal = attended minus external, so nobody is counted twice (committee members are part of attended).
  const internal = attended === null ? null : Math.max(attended - external, 0);
  return {
    attendanceRate: { value: ratio(attended, s.registeredVolunteers, 100), formula: 'Volunteers who attended ÷ registered Volunteers × 100' },
    activeContributionRate: { value: ratio(s.activeContributors, attended, 100), formula: 'Volunteers who actively contributed ÷ Volunteers who attended × 100' },
    internalParticipationRate: { value: ratio(internal, s.activeMembership, 100), formula: '(attended − external Volunteers) ÷ active club Volunteers × 100' },
    averageHours: { value: ratio(s.volunteerHours, attended), formula: 'Total Volunteer hours ÷ Volunteers who attended' },
    targetAchievement: { value: ratio(attended, s.targetVolunteers, 100), formula: 'Volunteers who attended ÷ target number of Volunteers × 100' },
    internalVolunteers: internal,
    externalVolunteers: has(s.externalVolunteers) ? s.externalVolunteers : null,
  };
}

export function expenseTotal(e: ExpenseRow): number {
  if (has(e.total)) return e.total;
  if (has(e.quantity) && has(e.unitCost)) return Math.round(e.quantity * e.unitCost * 100) / 100;
  return 0;
}

/** Section I totals. Cash and in-kind stay separate; nothing is rewarded for spending more or less. */
export function financeMetrics(f: FinanceFields, g: Groups, stats: Stats, impacts: Array<{ name: string; unit: string | null; actual: number | null; level: string }>) {
  const income = g.income ?? [];
  const expenses = g.expenses ?? [];
  const totalIncome = income.reduce((s, r) => s + n(r.amount), 0);
  const totalExpenditure = expenses.reduce((s, r) => s + expenseTotal(r), 0);
  const inKindTotal = (g.inKind ?? []).reduce((s, r) => s + n(r.estimatedValue), 0);
  const byCategory: Record<string, number> = {};
  for (const r of income) byCategory[r.category] = (byCategory[r.category] ?? 0) + n(r.amount);
  const expenseByCategory: Record<string, number> = {};
  for (const r of expenses) expenseByCategory[r.category] = (expenseByCategory[r.category] ?? 0) + expenseTotal(r);
  const zeroBudget = !!f.zeroBudget || (totalIncome === 0 && totalExpenditure === 0 && income.length === 0 && expenses.length === 0);
  const budget = has(f.approvedBudget) ? f.approvedBudget : has(f.proposedBudget) ? f.proposedBudget : null;
  const direct = has(stats.directBeneficiaries) ? stats.directBeneficiaries : null;
  return {
    currency: 'LKR',
    zeroBudget,
    totalIncome,
    totalExpenditure,
    remainingBalance: Math.round((totalIncome - totalExpenditure) * 100) / 100,
    incomeByCategory: byCategory,
    expenditureByCategory: expenseByCategory,
    inKindTotal,
    budgetVariance: budget === null ? null : Math.round((totalExpenditure - budget) * 100) / 100,
    budgetUtilization: { value: ratio(totalExpenditure, budget, 100), formula: 'Total expenditure ÷ approved budget (or proposed, if none) × 100' },
    costPerDirectBeneficiary: { value: totalExpenditure > 0 ? ratio(totalExpenditure, direct) : null, formula: 'Total expenditure ÷ direct beneficiaries' },
    // Cost per output, only for measured outputs with a number and a unit (never mixing units).
    costPerOutput: impacts
      .filter((i) => i.level === 'OUTPUT' && has(i.actual) && i.actual > 0 && i.unit && totalExpenditure > 0)
      .map((i) => ({ name: i.name, unit: i.unit, value: ratio(totalExpenditure, i.actual) })),
    outstanding: has(f.outstanding) ? f.outstanding : null,
  };
}

/** Section M totals. Sums across posts are labelled as such: they are not unique people. */
export function socialMetrics(rows: SocialRow[], verifiedIds: Set<string>) {
  const sum = (list: SocialRow[], k: keyof SocialRow) => list.reduce((s, r) => s + n(r[k] as number), 0);
  const summarize = (list: SocialRow[]) => {
    const reach = sum(list, 'reach');
    const impressions = sum(list, 'impressions');
    const engagements = sum(list, 'reactions') + sum(list, 'comments') + sum(list, 'shares') + sum(list, 'saves');
    return {
      posts: list.length,
      totalReachAcrossPosts: reach,
      impressions,
      views: sum(list, 'views'),
      reactions: sum(list, 'reactions'),
      comments: sum(list, 'comments'),
      shares: sum(list, 'shares'),
      saves: sum(list, 'saves'),
      clicks: sum(list, 'clicks'),
      engagements,
      engagementRate: ratio(engagements, reach || null, 100) ?? ratio(engagements, impressions || null, 100),
    };
  };
  const byPlatform: Record<string, ReturnType<typeof summarize>> = {};
  for (const platform of [...new Set(rows.map((r) => r.platform))]) byPlatform[platform] = summarize(rows.filter((r) => r.platform === platform));
  return {
    formula: 'Engagements (reactions + comments + shares + saves) ÷ reach × 100 (impressions when reach is missing). Reach added across posts is not the number of unique people.',
    all: summarize(rows),
    fromAnalytics: summarize(rows.filter((r) => r.source !== 'ESTIMATE')),
    estimates: summarize(rows.filter((r) => r.source === 'ESTIMATE')),
    verified: summarize(rows.filter((r) => verifiedIds.has(`social:${r.id}`))),
    byPlatform,
    byStage: { PRE: rows.filter((r) => r.stage === 'PRE').length, DURING: rows.filter((r) => r.stage === 'DURING').length, POST: rows.filter((r) => r.stage === 'POST').length },
  };
}

export function mediaMetrics(rows: MediaRow[], verifiedIds: Set<string>) {
  const byType: Record<string, { total: number; verified: number }> = {};
  for (const r of rows) {
    byType[r.type] ??= { total: 0, verified: 0 };
    byType[r.type].total++;
    if (verifiedIds.has(`media:${r.id}`)) byType[r.type].verified++;
  }
  return { total: rows.length, verified: rows.filter((r) => verifiedIds.has(`media:${r.id}`)).length, byType };
}

/** Target achievement for one impact row, only where it makes sense mathematically. */
export function targetAchievement(row: { direction: string; baseline: number | null; target: number | null; actual: number | null }): number | null {
  const { direction, baseline, target, actual } = row;
  if (direction === 'QUALITATIVE' || actual === null || target === null) return null;
  if (direction === 'DECREASE') {
    if (baseline === null || baseline <= target) return null;
    return ratio(baseline - actual, baseline - target, 100);
  }
  // INCREASE: from the baseline if there is one, otherwise from zero.
  if (baseline !== null && target > baseline) return ratio(actual - baseline, target - baseline, 100);
  return ratio(actual, target, 100);
}

export function reachMetrics(s: Stats) {
  return {
    audienceReached: { value: ratio(s.directReach, s.intendedAudience, 100), formula: 'People reached directly ÷ intended target audience × 100' },
  };
}
