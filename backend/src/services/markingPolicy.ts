// Marks rules by version. A project keeps the version it was created with (projects.markingPolicy, set by
// the column default and guarded by a trigger), so a new version never changes earlier projects or marks.
// To add a version: add it here, and change the column default in a migration.

export interface MarkingPolicy {
  version: number;
  /** Projects created from this moment use it. */
  effectiveFrom: Date | null;
  pointsPerHour: number;
  /** Attended time is rounded down to this many minutes. */
  stepMinutes: number;
  /** The District Director may set one number of points for everyone at the project. */
  allowsFixedPoints: boolean;
  /** Most contribution marks a committee Volunteer can get, per project star. Null = no contribution marks. */
  marksPerStar: number | null;
}

export const HOURLY_POLICY = 1;
export const MINUTE_POLICY = 2;

const POLICIES: Record<number, MarkingPolicy> = {
  [HOURLY_POLICY]: { version: 1, effectiveFrom: null, pointsPerHour: 10, stepMinutes: 15, allowsFixedPoints: true, marksPerStar: null },
  // Midnight on 25 December 2026 in Sri Lanka.
  [MINUTE_POLICY]: { version: 2, effectiveFrom: new Date('2026-12-24T18:30:00Z'), pointsPerHour: 60, stepMinutes: 1, allowsFixedPoints: false, marksPerStar: 50 },
};

export const MAX_STARS = 5;

export function policyOf(project: { markingPolicy: number }): MarkingPolicy {
  const policy = POLICIES[project.markingPolicy];
  if (!policy) throw new Error(`Unknown marking policy ${project.markingPolicy}`);
  return policy;
}

/** True when committee Volunteers get contribution marks from the reviewer's ratings. */
export function hasContributionMarks(project: { markingPolicy: number }): boolean {
  return policyOf(project).marksPerStar !== null;
}

/** Project stars x marks per star x rating / 5, e.g. 3 stars and 3/5 = 90. */
export function contributionMarks(project: { markingPolicy: number }, stars: number, rating: number): number {
  const perStar = policyOf(project).marksPerStar;
  if (perStar === null) return 0;
  return (stars * perStar * rating) / MAX_STARS;
}
