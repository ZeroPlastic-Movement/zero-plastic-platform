import { DEFAULT_FRAMEWORK as F } from '../../services/excellence/defaultFramework';
import { aggregate, bandRanges, classify, computeCombined, computeScore, criteriaOf, needsJustification, validateFramework, weightedScore, withDeduction } from '../../services/excellence/scoring';

const keys = criteriaOf(F).map((c) => c.key);
const all = (r: number) => Object.fromEntries(keys.map((k) => [k, r]));

describe('ZPERS scoring', () => {
  it('has 15 criteria in 5 pillars weighing 100', () => {
    expect(keys).toHaveLength(15);
    expect(F.pillars.map((p) => p.criteria.reduce((s, c) => s + c.maxMarks, 0))).toEqual([35, 25, 15, 10, 15]);
    expect(validateFramework(F)).toEqual([]);
  });

  it.each([
    [10, 100, 'DIAMOND'],
    [9, 90, 'PLATINUM'],
    [8, 80, 'GOLD'],
    [7, 70, 'SILVER'],
    [6, 60, 'BRONZE'],
    [5, 50, 'STANDARD'],
    [1, 10, 'UNSATISFACTORY'],
  ])('all ratings %i give %i marks (%s)', (r, score, band) => {
    const s = computeScore(F, all(r));
    expect(s.complete).toBe(true);
    expect(s.finalScore).toBe(score);
    expect(s.classification?.key).toBe(band);
  });

  it('scores the reference project: 81, Gold', () => {
    const ratings = { C01: 10, C02: 8, C03: 9, C04: 6, C05: 8, C06: 9, C07: 8, C08: 9, C09: 8, C10: 7, C11: 9, C12: 8, C13: 9, C14: 6, C15: 9 };
    const s = computeScore(F, ratings);
    expect(s.pillars.map((p) => Number(p.earned))).toEqual([27.5, 21.5, 11.5, 8.5, 12]);
    expect(s.finalScore).toBe(81);
    expect(s.classification?.name).toBe('Gold');
    expect(Number(weightedScore(8, 15))).toBe(12);
    expect(Number(weightedScore(9, 5))).toBe(4.5);
    expect(Number(weightedScore(7, 10))).toBe(7);
  });

  it('leaves missing ratings out and never calls an incomplete evaluation official', () => {
    const r = all(8);
    delete (r as Record<string, number>).C02;
    const s = computeScore(F, r);
    expect(s.complete).toBe(false);
    expect(s.rated).toBe(14);
    expect(s.finalScore).toBeNull();
    expect(s.classification).toBeNull();
    expect(s.pillars[0].percent).toBeNull();
  });

  it('averages evaluators and flags a spread of exactly 3', () => {
    const a = aggregate(F, [{ ...all(8), C02: 8 }, { ...all(6), C02: 5 }]);
    const impact = a.find((x) => x.key === 'C02')!;
    expect(impact.average).toBe('6.5');
    expect(impact.flagged).toBe(true);
    expect(a.find((x) => x.key === 'C01')!.flagged).toBe(false); // spread 2
    const s = computeCombined(F, a);
    // 13 criteria at 7, C02 at 6.5: 7/10 x 85 + 6.5/10 x 15 = 59.5 + 9.75
    expect(s.finalScore).toBe(69.25);
    const moderated = computeCombined(F, aggregate(F, [{ ...all(8) }, { ...all(6), C02: 5 }], { C02: 7 }));
    expect(moderated.finalScore).toBe(70);
  });

  it('rounds the final score once, half up, and classifies that same number', () => {
    // Averages of 7 and 8 on one 5-mark criterion: 7.5/10 x 5 = 3.75 exactly.
    const s = computeCombined(F, aggregate(F, [{ ...all(8), C15: 7 }, { ...all(8), C15: 8 }, { ...all(8), C15: 8 }]));
    // 7.6666.../10 x 5 = 3.8333...; total 76 + 3.8333 = 79.8333 -> 79.83
    expect(s.finalScore).toBe(79.83);
    expect(classify(89.99, F.classifications).key).toBe('GOLD');
    expect(classify(90, F.classifications).key).toBe('PLATINUM');
    expect(classify(39.99, F.classifications).key).toBe('UNSATISFACTORY');
    expect(classify(40, F.classifications).key).toBe('IMPROVEMENT_REQUIRED');
    expect(classify(94.99, F.classifications).key).toBe('PLATINUM');
    expect(classify(95, F.classifications).key).toBe('DIAMOND');
    expect(bandRanges(F.classifications)[2]).toMatchObject({ key: 'GOLD', min: 80, max: 89.99 });
  });

  it('needs justification for 9-10 and 1-3 only', () => {
    expect([1, 2, 3, 4, 6, 8, 9, 10].map((r) => needsJustification(F, r))).toEqual([true, true, true, false, false, false, true, true]);
    expect(needsJustification(F, null)).toBe(false);
  });

  it('rejects frameworks whose weights don’t total 100 or whose bands leave gaps', () => {
    const bad = JSON.parse(JSON.stringify(F));
    bad.pillars[0].criteria[0].maxMarks = 6;
    bad.classifications = bad.classifications.filter((b: { key: string }) => b.key !== 'UNSATISFACTORY');
    bad.classifications.push({ key: 'X', name: 'X', label: '', min: 50 });
    const problems = validateFramework(bad);
    expect(problems.join(' | ')).toMatch(/total exactly 100 \(now 101\)/);
    expect(problems.join(' | ')).toMatch(/start at 0/);
    expect(problems.join(' | ')).toMatch(/overlap/);
  });
});

describe('short notice deduction', () => {
  const rate = (r: number) => computeScore(F, Object.fromEntries(criteriaOf(F).map((c) => [c.key, r])));
  it('takes marks off the total, can change the class and never goes below 0', () => {
    expect(withDeduction(F, rate(8), 5)).toMatchObject({ exactScore: '80', finalScore: 75, classification: { key: 'SILVER' } });
    expect(withDeduction(F, rate(8), 0).finalScore).toBe(80);
    expect(withDeduction(F, rate(1), 20).finalScore).toBe(0);
    expect(withDeduction(F, computeScore(F, {}), 5).finalScore).toBeNull();
  });
});
