// Project Excellence Rating System (ZPERS): shared types and helpers for the portal.
// Scores are always calculated by the API; the portal only shows them.

export const BADGE_COLOURS: Record<string, string> = {
  DIAMOND: "#1E9BD7",
  PLATINUM: "#6B7A90",
  GOLD: "#C9971C",
  SILVER: "#8A8D93",
  BRONZE: "#A8652B",
  STANDARD: "#4C762A",
  IMPROVEMENT_REQUIRED: "#C46A00",
  UNSATISFACTORY: "#D63A2A",
};

export const CLASSIFICATION_NAMES: Record<string, string> = {
  DIAMOND: "Diamond",
  PLATINUM: "Platinum",
  GOLD: "Gold",
  SILVER: "Silver",
  BRONZE: "Bronze",
  STANDARD: "Standard",
  IMPROVEMENT_REQUIRED: "Improvement Required",
  UNSATISFACTORY: "Unsatisfactory",
};

export const REACH_LABELS: Record<string, string> = {
  FACULTY: "Faculty",
  UNIVERSITY: "University",
  COMMUNITY: "Community",
  DISTRICT: "District",
  PROVINCIAL: "Provincial",
  NATIONAL: "National",
  INTERNATIONAL: "International",
};

export function fmtScore(n: number | null | undefined, dp = 2): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "–";
  const fixed = Number(n).toFixed(dp);
  return dp ? fixed.replace(/0+$/, "").replace(/\.$/, "") : fixed;
}

export function fmtNumber(n: number | null | undefined): string {
  if (n === null || n === undefined) return "–";
  return Number(n).toLocaleString("en-GB", { maximumFractionDigits: 2 });
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "–";
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "–";
  return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

// ---------- framework ----------

export interface CriterionConfig {
  key: string;
  name: string;
  maxMarks: number;
  description: string;
  evaluate: string[];
  rubric: Record<string, string>;
  sections: string[];
}
export interface PillarConfig {
  key: string;
  name: string;
  criteria: CriterionConfig[];
}
export interface ClassificationConfig {
  key: string;
  name: string;
  label: string;
  min: number;
}
export interface CategoryConfig {
  key: string;
  name: string;
  indicators: string[];
}
export interface IndicatorConfig {
  key: string;
  name: string;
  unit: string;
  category: string;
  level: string;
  direction: string;
}
export interface FrameworkConfig {
  scale: Record<string, { name: string; description: string }>;
  pillars: PillarConfig[];
  classifications: ClassificationConfig[];
  minEvaluators: number;
  moderationThreshold: number;
  justification: { high: number; low: number };
  deadlines: { evaluationDays: number; clarificationDays: number; reminderDaysBefore: number };
  followUpDays: number[];
  categories: CategoryConfig[];
  indicators: IndicatorConfig[];
  evidenceRequirements: Record<string, string[]>;
  discussionQuestions: string[];
  visibility: { clubSeesNationalAverage: boolean; publicLeaderboard: boolean; minProjectsForRanking: number };
}

export function criteriaOf(config: FrameworkConfig): (CriterionConfig & { pillarKey: string; pillarName: string })[] {
  return config.pillars.flatMap((p) => p.criteria.map((c) => ({ ...c, pillarKey: p.key, pillarName: p.name })));
}

// ---------- catalogue ----------

export interface Question {
  key: string;
  label: string;
  hint?: string;
  type: "short" | "long" | "yesno" | "choice";
  options?: string[];
  required?: boolean;
  stage: "proposal" | "report";
  showIf?: { key: string; in: string[] };
}
export interface SectionDef {
  key: string;
  title: string;
  intro: string;
  canSkip?: boolean;
  questions: Question[];
}
export interface Roles {
  admin: boolean;
  superAdmin: boolean;
  evaluator: boolean;
  moderator: boolean;
}
export interface Catalogue {
  roles: Roles;
  sections: SectionDef[];
  numberFields: Record<string, { section: "E" | "G"; label: string; decimal?: boolean; required?: boolean; hint?: string }>;
  evidenceCategories: Record<string, { name: string; restricted?: boolean }>;
  stakeholderCategories: string[];
  mediaTypes: string[];
  socialPlatforms: string[];
  incomeCategories: string[];
  expenseCategories: string[];
  declaration: Record<string, string>;
  complianceCategories: Record<string, string>;
  reachLevels: string[];
  framework: { id: string; version: number; name: string; config: FrameworkConfig; bands: (ClassificationConfig & { max: number })[] };
}

export function isShown(q: Question, answers: Record<string, string>): boolean {
  if (!q.showIf) return true;
  return q.showIf.in.includes(answers[q.showIf.key] ?? "");
}

// ---------- report ----------

export interface Objective {
  id: string;
  position: number;
  objective: string;
  indicator: string | null;
  baseline: number | null;
  target: number | null;
  unit: string | null;
  method: string | null;
  targetDate: string | null;
  expectedOutcome: string | null;
  originalValues: Record<string, unknown> | null;
  locked: boolean;
  addedAfterApproval: boolean;
  removed: boolean;
  revisions: { id: string; kind: string; status: string; reason: string; previous: Record<string, unknown> | null; proposed: Record<string, unknown> | null; createdAt: string; decidedAt: string | null; decisionNote: string | null }[];
}
export interface ImpactRow {
  id?: string;
  objectiveId: string | null;
  presetKey: string | null;
  name: string;
  category: string;
  level: string;
  baseline: number | null;
  target: number | null;
  actual: number | null;
  qualitativeResult: string | null;
  unit: string | null;
  direction: string;
  dataType: string;
  method: string | null;
  evidenceIds: string[];
  remarks: string | null;
  targetAchievement?: { value: number | null; formula: string | null; note?: string | null } | null;
  verification?: string;
}
export interface Evidence {
  id: string;
  category: string;
  categoryName: string;
  section: string | null;
  name: string;
  url: string | null;
  downloadPath: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  restricted: boolean;
  description: string | null;
  createdAt: string;
}
export interface FollowUp {
  id: string;
  activity: string;
  responsible: string | null;
  dueDate: string | null;
  reviewDay: number | null;
  expectedResult: string | null;
  indicator: string | null;
  status: string;
  clubUpdate: string | null;
  evidenceIds: string[];
  verification: string;
  verificationNote: string | null;
  verifiedAt: string | null;
  overdue: boolean;
}
export interface Clarification {
  id: string;
  fields: string[];
  message: string;
  evidenceRequested: boolean;
  dueAt: string | null;
  status: string;
  response: string | null;
  respondedAt: string | null;
  createdAt: string;
  overdue: boolean;
}
export interface Metric {
  value: number | null;
  formula?: string | null;
  note?: string | null;
}
export type Row = Record<string, unknown> & { id?: string };
export interface Groups {
  team?: Row[];
  stakeholders?: Row[];
  media?: Row[];
  social?: Row[];
  income?: Row[];
  expenses?: Row[];
  inKind?: Row[];
}
export interface ProjectFacts {
  id: string;
  title: string;
  description: string | null;
  status: string;
  isNational: boolean;
  club: { id: string; name: string; type: string; university: string | null } | null;
  district: { id: string; name: string } | null;
  province: string | null;
  startAt: string | null;
  endAt: string | null;
  category: string | null;
  subcategory: string | null;
  reachLevel: string | null;
  [k: string]: unknown;
}
export interface ExcellenceView {
  viewLevel: "NATIONAL" | "LEADER" | "PANEL" | "DISTRICT";
  project: ProjectFacts;
  projectEnded: boolean;
  framework: { id: string; categories: CategoryConfig[]; indicators: IndicatorConfig[]; evidenceRequirements: Record<string, string[]>; followUpDays: number[] };
  report: {
    id: string;
    status: string;
    round: number;
    lockVersion: number;
    submittedAt: string | null;
    acceptedAt: string | null;
    declaration: Record<string, boolean> | null;
    declaredAt: string | null;
    declaredRole: string | null;
    versions: { id: string; version: number; createdAt: string }[];
  } | null;
  answers: Record<string, string>;
  stats: Record<string, number | null>;
  prefill: Record<string, number | null>;
  finance: { zeroBudget?: boolean; proposedBudget?: number | null; approvedBudget?: number | null; outstanding?: number | null };
  groups: Groups;
  notApplicable: Record<string, string>;
  basicReport: { status: string; peopleReached: number | null; photoUrls: string[]; links: string[]; highlights: string | null } | null;
  proposal: { locked: boolean; lockedAt: string | null; documents: unknown[] };
  objectives: Objective[];
  impacts: ImpactRow[];
  evidence: Evidence[];
  followUps: FollowUp[];
  clarifications: Clarification[];
  metrics: {
    volunteers: Record<string, Metric>;
    reach: Record<string, Metric>;
    finance: (Record<string, unknown> & { zeroBudget: boolean }) | null;
    social: Record<string, unknown>;
    media: Record<string, unknown>;
  };
  completion: { sections: { key: string; title: string; percent: number; missing: string[]; skipped: boolean }[]; percent: number; missing: string[] };
  evaluation: { stage: string; published: boolean } | null;
  permissions: {
    canEdit: boolean;
    canSubmit: boolean;
    canEditProposal: boolean;
    canEditObjectives: boolean;
    canReviewObjectives: boolean;
    canManage: boolean;
    canUpdateFollowUps: boolean;
  };
}

// ---------- scores ----------

export interface CriterionScore {
  key: string;
  name: string;
  pillarKey: string;
  maxMarks: number;
  rating: number | null;
  weighted: string | null;
}
export interface PillarScore {
  key: string;
  name: string;
  maxMarks: number;
  earned: string;
  percent: number | null;
  complete: boolean;
}
export interface ScoreResult {
  complete: boolean;
  rated: number;
  total: number;
  criteria: CriterionScore[];
  pillars: PillarScore[];
  exactScore: string;
  finalScore: number | null;
  classification: ClassificationConfig | null;
}
export interface Rating {
  criterionKey: string;
  rating: number | null;
  pending: boolean;
  comment: string | null;
  justification: string | null;
  evidenceRefs?: string[];
}
export interface ResultView {
  id: string;
  round: number;
  referenceNo: string;
  finalScore: number;
  /** Already taken off: the project was sent less than 7 days before the event. */
  shortNoticeMarks?: number;
  classification: string;
  criterionResults: CriterionScore[];
  pillarResults: PillarScore[];
  evaluatorCount: number;
  strengths: string[];
  improvements: string[];
  overallComments: string;
  recommendations: string;
  approvedAt: string;
  supersededAt: string | null;
  supersededReason: string | null;
  approvedBy?: string | null;
  publishedAt?: string | null;
}
export interface Meeting {
  id: string;
  scheduledAt: string;
  format: string;
  place: string | null;
  evaluatorIds: string[];
  clubRepresentatives: { name: string; position?: string | null }[];
  chairperson: string | null;
  status: string;
  completedAt: string | null;
  clubFeedback: string | null;
  followUpRequirements: string | null;
  answers?: { question: string; answer?: string | null; observation?: string | null; verificationNote?: string | null; custom?: boolean }[];
  internalNotes?: string | null;
  clarifications?: string | null;
  verificationStatus?: string | null;
  evidenceIds?: string[];
}
export interface Verification {
  id: string;
  subject: string;
  label: string | null;
  status: string;
  note: string | null;
  createdAt: string;
  by?: string | null;
}
export interface Aggregate {
  key: string;
  ratings: number[];
  average: string | null;
  spread: number;
  flagged: boolean;
  moderatedRating: number | null;
  finalRating: string | null;
}
export interface Assignment {
  id: string;
  portalUserId: string;
  name: string;
  round: number;
  status: string;
  conflict: string;
  conflictNote: string | null;
  dueAt: string | null;
  submittedAt: string | null;
  removedReason: string | null;
  internalNotes: string | null;
  overdue: boolean;
  ratings: Rating[];
  preview: number | null;
}
export interface PanelMember {
  portalUserId: string;
  name: string;
  email: string | null;
  active: boolean;
  isEvaluator: boolean;
  isModerator: boolean;
  openAssignments: number;
}
export interface CaseView {
  report: ExcellenceView;
  roles: Roles;
  panel: PanelMember[];
  timeline: { id: string; type: string; data: Record<string, unknown> | null; at: string; by: string | null }[];
  compliance: { id: string; category: string; description: string; serious: boolean; status: string; createdAt: string; resolution: string | null; resolvedAt: string | null }[];
  withheld: boolean;
  framework?: { id: string; version: number; name: string; config: FrameworkConfig };
  evaluation: null | {
    id: string;
    stage: string;
    stageLabel: string;
    round: number;
    dueAt: string | null;
    lockVersion: number;
    materialChangeAt: string | null;
    materialChangeAck: boolean;
    publishedAt: string | null;
    assignments: Assignment[];
    aggregates: Aggregate[];
    provisional: ScoreResult & { shortNoticeMarks?: number; submitted: number; official: false };
    moderation: { id: string; round: number; criterionKey: string; ratings: number[]; spread: number; resolvedRating: number | null; resolution: string | null; resolvedBy: string | null; resolvedAt: string | null }[];
    meetings: Meeting[];
    verifications: Verification[];
    results: ResultView[];
  };
}
export interface EvaluatorView {
  report: ExcellenceView;
  framework: { id: string; version: number; name: string; config: FrameworkConfig };
  evaluation: { id: string; stage: string; round: number; dueAt: string | null; materialChangeAt: string | null; materialChangeAck: boolean };
  assignment: null | {
    id: string;
    round: number;
    status: string;
    conflict: string;
    conflictNote: string | null;
    internalNotes: string | null;
    dueAt: string | null;
    submittedAt: string | null;
    lockVersion: number;
    current: boolean;
    ratings: Rating[];
    problems: string[];
    preview: ScoreResult;
  };
  others: { name: string; ratings: Record<string, number | null> }[] | null;
  meetings: Meeting[];
  verifications: Verification[];
}
export interface StageInfo {
  key: string;
  label: string;
  underInvestigation: boolean;
  followUpRequired: boolean;
}
export interface ClubResult {
  published: boolean;
  status: StageInfo;
  project?: ProjectFacts;
  framework?: { version: number; pillars: { key: string; name: string; criteria: { key: string; name: string; maxMarks: number }[] }[]; classifications: ClassificationConfig[]; scale: Record<string, { name: string; description: string }> };
  result?: ResultView;
  impacts?: { name: string; unit: string | null; target: number | null; actual: number | null; qualitativeResult: string | null; dataType: string; level: string; targetAchievement: Metric | null; verification: string }[];
  volunteers?: { stats: Record<string, number | null>; metrics: Record<string, Metric> };
  followUps?: FollowUp[];
  discussionFeedback?: { date: string; feedback: string; followUpRequirements: string | null }[];
  clubName?: string | null;
}
export interface ListRow {
  id: string;
  title: string;
  club: { id: string; name: string; university: string | null } | null;
  district: { id: string; name: string } | null;
  province: string | null;
  category: string | null;
  reachLevel: string | null;
  startAt: string | null;
  stage: StageInfo;
  finalScore: number | null;
  classification: string | null;
  published: boolean;
  withheld: boolean;
  followUp: string;
  referenceNo: string | null;
}
export interface MyAssignment {
  id: string;
  projectId: string;
  title: string;
  club: string;
  status: string;
  conflict: string;
  dueAt: string | null;
  stage: string;
  overdue: boolean;
}
export interface ImpactTotal {
  name: string;
  unit: string | null;
  measured: number;
  estimatedOrReported: number;
  projects: number;
}
export interface Avg {
  key: string;
  name?: string;
  average: number | null;
  count: number;
}
export interface Dashboard {
  sampleSize: number;
  cards: Record<string, number | null>;
  charts: {
    scoreDistribution: { key: string; name: string; count: number }[];
    histogram: { from: number; to: number; count: number }[];
    byUniversity: Avg[];
    byCategory: Avg[];
    byDistrict: Avg[];
    pillars: { key: string; name: string; averagePercent: number | null; count: number }[];
    criteria: { key: string; name: string; averageRating: number | null; count: number }[];
    monthlyTrend: { month: string; average: number | null; total: number | null; count: number }[];
    annualTrend: Avg[];
    volunteerTrend: { month: string; total: number | null; hours: number | null }[];
    impact: ImpactTotal[];
    finance: { projectsWithBudget: number; averageUtilization: number | null; totalExpenditure: number; zeroBudgetProjects: number };
    pendingByStage: { label: string; count: number }[];
    turnaround: { averageDays: number | null; count: number };
    evaluatorConsistency: { id: string; name: string; projects: number; averageRating: number | null; averageDeviation: number | null }[];
    improvementAreas: { key: string; name: string; count: number }[];
  };
  rows: ListRow[];
  page: number;
  pageSize: number;
  total: number;
  options: {
    universities: string[];
    clubs: { id: string; name: string }[];
    districts: { id: string; name: string }[];
    years: number[];
    evaluators: { id: string; name: string }[];
  };
}
export interface ClubPerformance {
  clubId: string;
  completedProjects: number;
  evaluatedProjects: number;
  averageScore: number | null;
  medianScore: number | null;
  highestScore: number | null;
  latest: { projectId: string; title: string; score: number | null; classification: string | null } | null;
  classifications: { key: string; name: string; count: number }[];
  requiringImprovement: number;
  pillars: { key: string; name: string; averagePercent: number | null; count: number }[];
  strongest: { key: string; name: string; averageRating: number | null }[];
  weakest: { key: string; name: string; averageRating: number | null }[];
  trend: { projectId: string; title: string; date: string | null; score: number | null; classification: string | null }[];
  verifiedVolunteerHours: number;
  verifiedImpact: ImpactTotal[];
  followUpCompletion: { completed: number; total: number; percent: number | null };
  national: { averageScore: number | null; count: number; pillars: { key: string; name: string; averagePercent: number | null }[] } | null;
  projects: ListRow[];
}

export const STAGE_ORDER = [
  "NOT_STARTED",
  "DRAFT",
  "SUBMITTED",
  "UNDER_REVIEW",
  "CLARIFICATION_REQUESTED",
  "RESUBMITTED",
  "EVIDENCE_VERIFICATION",
  "DISCUSSION_SCHEDULED",
  "DISCUSSION_COMPLETED",
  "IN_PROGRESS",
  "PENDING_MODERATION",
  "PENDING_APPROVAL",
  "APPROVED",
  "PUBLISHED",
  "ARCHIVED",
];
