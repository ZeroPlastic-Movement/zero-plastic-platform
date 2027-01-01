import { Prisma } from '@prisma/client';
import { ClassificationConfig, FrameworkConfig } from './defaultFramework';

// The one scoring implementation (ZPERS section 7). Everything official is calculated here, on
// the server, with decimal arithmetic. The portal's live preview only mirrors these formulas.
//
//   Weighted criterion score = (rating / 10) x criterion maximum marks
//   Final project score      = sum of the weighted criterion scores (full precision),
//                              minus any short-notice marks, then rounded once to two decimals (half up)
//   Pillar performance %     = earned pillar marks / maximum pillar marks x 100
//
// With several evaluators, a criterion's rating is the average of the submitted ratings (or the
// moderated rating where a moderator resolved a disagreement), then weighted as above.

const D = Prisma.Decimal;
type Dec = Prisma.Decimal;

export interface CriterionScore {
  key: string;
  name: string;
  pillarKey: string;
  maxMarks: number;
  /** The rating used (an average can have decimals); null when not rated yet. */
  rating: number | null;
  /** Full-precision weighted marks, as a string; null when not rated. */
  weighted: string | null;
}

export interface PillarScore {
  key: string;
  name: string;
  maxMarks: number;
  earned: string;
  /** Pillar performance percentage, two decimals; null until every criterion in it is rated. */
  percent: number | null;
  complete: boolean;
}

export interface ScoreResult {
  complete: boolean;
  rated: number;
  total: number;
  criteria: CriterionScore[];
  pillars: PillarScore[];
  /** Sum of the weighted scores at full precision. */
  exactScore: string;
  /** Official score: two decimals. Only meaningful when complete. */
  finalScore: number | null;
  classification: ClassificationConfig | null;
}

export function criteriaOf(config: FrameworkConfig) {
  return config.pillars.flatMap((p) => p.criteria.map((c) => ({ ...c, pillarKey: p.key })));
}

export function isValidRating(r: unknown): r is number {
  return typeof r === 'number' && Number.isInteger(r) && r >= 1 && r <= 10;
}

export function weightedScore(rating: number | Dec, maxMarks: number): Dec {
  return new D(rating).div(10).mul(maxMarks);
}

export function roundOfficial(score: Dec): number {
  return score.toDecimalPlaces(2, D.ROUND_HALF_UP).toNumber();
}

/** Band for an official (already rounded) score. Bands come from the framework. */
export function classify(score: number, bands: ClassificationConfig[]): ClassificationConfig {
  const sorted = [...bands].sort((a, b) => b.min - a.min);
  return sorted.find((b) => score >= b.min) ?? sorted[sorted.length - 1];
}

/** Scores one set of ratings (one evaluator's, or the averaged/moderated set). */
export function computeScore(config: FrameworkConfig, ratings: Record<string, number | Dec | null | undefined>): ScoreResult {
  const criteria: CriterionScore[] = [];
  const pillars: PillarScore[] = [];
  let sum = new D(0);
  let rated = 0;
  let total = 0;
  for (const p of config.pillars) {
    let earned = new D(0);
    let max = 0;
    let complete = true;
    for (const c of p.criteria) {
      total++;
      max += c.maxMarks;
      const r = ratings[c.key];
      if (r === null || r === undefined) {
        complete = false;
        criteria.push({ key: c.key, name: c.name, pillarKey: p.key, maxMarks: c.maxMarks, rating: null, weighted: null });
        continue;
      }
      rated++;
      const w = weightedScore(r, c.maxMarks);
      earned = earned.add(w);
      criteria.push({ key: c.key, name: c.name, pillarKey: p.key, maxMarks: c.maxMarks, rating: new D(r).toNumber(), weighted: w.toString() });
    }
    sum = sum.add(earned);
    pillars.push({
      key: p.key,
      name: p.name,
      maxMarks: max,
      earned: earned.toString(),
      percent: complete && max > 0 ? earned.div(max).mul(100).toDecimalPlaces(2, D.ROUND_HALF_UP).toNumber() : null,
      complete,
    });
  }
  const complete = rated === total && total > 0;
  const finalScore = complete ? roundOfficial(sum) : null;
  return {
    complete,
    rated,
    total,
    criteria,
    pillars,
    exactScore: sum.toString(),
    finalScore,
    classification: finalScore === null ? null : classify(finalScore, config.classifications),
  };
}

export interface CriterionAggregate {
  key: string;
  ratings: number[];
  average: string | null;
  spread: number;
  flagged: boolean;
  moderatedRating: number | null;
  /** What scoring uses: the moderated rating if any, else the average. */
  finalRating: string | null;
}

/**
 * Combines independent evaluators. A criterion is flagged for moderation when the highest and
 * lowest ratings differ by the threshold or more (3 by default: 8 and 5 is flagged, 8 and 6 is not).
 */
export function aggregate(
  config: FrameworkConfig,
  evaluatorRatings: Array<Record<string, number | null | undefined>>,
  moderated: Record<string, number | null | undefined> = {},
): CriterionAggregate[] {
  return criteriaOf(config).map((c) => {
    const ratings = evaluatorRatings.map((r) => r[c.key]).filter(isValidRating);
    const spread = ratings.length ? Math.max(...ratings) - Math.min(...ratings) : 0;
    const average = ratings.length ? ratings.reduce((s, r) => s.add(r), new D(0)).div(ratings.length) : null;
    const mod = moderated[c.key];
    const moderatedRating = isValidRating(mod) ? mod : null;
    return {
      key: c.key,
      ratings,
      average: average ? average.toString() : null,
      spread,
      flagged: ratings.length > 1 && spread >= config.moderationThreshold,
      moderatedRating,
      finalRating: moderatedRating !== null ? String(moderatedRating) : average ? average.toString() : null,
    };
  });
}

/** Scores the combined ratings of several evaluators. */
export function computeCombined(config: FrameworkConfig, aggregates: CriterionAggregate[]): ScoreResult {
  const ratings: Record<string, Dec | null> = {};
  for (const a of aggregates) ratings[a.key] = a.finalRating === null ? null : new D(a.finalRating);
  return computeScore(config, ratings);
}

/** Takes marks off a complete score (project sent at short notice), never below 0. The criteria stay as rated. */
export function withDeduction(config: FrameworkConfig, score: ScoreResult, marks: number): ScoreResult {
  if (!marks || !score.complete) return score;
  const finalScore = roundOfficial(D.max(0, new D(score.exactScore).minus(marks)));
  return { ...score, finalScore, classification: classify(finalScore, config.classifications) };
}

/** Does this rating need a written justification? (9 or 10, and 1 to 3, by default.) */
export function needsJustification(config: FrameworkConfig, rating: number | null | undefined): boolean {
  if (!isValidRating(rating)) return false;
  return rating >= config.justification.high || rating <= config.justification.low;
}

/** Checks a framework before it can be activated. Returns problems (empty = valid). */
export function validateFramework(config: FrameworkConfig): string[] {
  const problems: string[] = [];
  const keys = new Set<string>();
  let weight = new D(0);
  if (!config.pillars?.length) problems.push('Add at least one pillar');
  for (const p of config.pillars ?? []) {
    if (!p.name?.trim()) problems.push(`Pillar ${p.key} needs a name`);
    if (!p.criteria?.length) problems.push(`Pillar ${p.name || p.key} has no criteria`);
    for (const c of p.criteria ?? []) {
      if (keys.has(c.key)) problems.push(`Criterion key ${c.key} is used twice`);
      keys.add(c.key);
      if (!c.name?.trim()) problems.push(`Criterion ${c.key} needs a name`);
      if (!(typeof c.maxMarks === 'number' && c.maxMarks > 0)) problems.push(`${c.name || c.key}: maximum marks must be above 0`);
      else weight = weight.add(c.maxMarks);
      for (const lvl of ['1', '3', '5', '7', '9', '10'] as const) {
        if (!c.rubric?.[lvl as unknown as keyof typeof c.rubric]?.toString().trim()) problems.push(`${c.name || c.key}: add scoring guidance for ${lvl}`);
      }
    }
  }
  if (!weight.equals(100)) problems.push(`Criterion weights must total exactly 100 (now ${weight.toString()})`);

  const bands = [...(config.classifications ?? [])].sort((a, b) => b.min - a.min);
  if (!bands.length) problems.push('Add the classification bands');
  const mins = new Set<number>();
  for (const b of bands) {
    if (!b.name?.trim()) problems.push(`Classification ${b.key} needs a name`);
    if (!(b.min >= 0 && b.min <= 100)) problems.push(`${b.name}: the lowest score must be between 0 and 100`);
    if (Math.round(b.min * 100) !== b.min * 100) problems.push(`${b.name}: use at most two decimals`);
    if (mins.has(b.min)) problems.push(`Two classifications start at ${b.min}: bands can’t overlap`);
    mins.add(b.min);
  }
  // Each band runs from its minimum up to just below the next band's minimum, so the only way to
  // leave a gap is a lowest band that doesn't start at 0.
  if (bands.length && bands[bands.length - 1].min !== 0) problems.push('The lowest classification must start at 0 so there are no gaps');

  if (!(Number.isInteger(config.minEvaluators) && config.minEvaluators >= 1 && config.minEvaluators <= 10)) problems.push('Minimum evaluators must be 1 to 10');
  if (!(Number.isInteger(config.moderationThreshold) && config.moderationThreshold >= 1 && config.moderationThreshold <= 9)) problems.push('Moderation threshold must be 1 to 9');
  const j = config.justification;
  if (!j || !(j.high >= 6 && j.high <= 11 && j.low >= 0 && j.low <= 5)) problems.push('Justification rules: high must be 6 to 11 (11 = never), low 0 to 5 (0 = never)');
  if (!config.categories?.length) problems.push('Add at least one project category');
  return problems;
}

/** Score bands as ranges for display ("80.00–89.99"). */
export function bandRanges(bands: ClassificationConfig[]) {
  const sorted = [...bands].sort((a, b) => b.min - a.min);
  return sorted.map((b, i) => ({ ...b, max: i === 0 ? 100 : new D(sorted[i - 1].min).minus(0.01).toNumber() }));
}
