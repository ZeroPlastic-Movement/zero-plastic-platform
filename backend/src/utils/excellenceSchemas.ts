import Joi, { ObjectSchema } from 'joi';

// Request validation for the Project Excellence Rating System. Text is trimmed and capped;
// numbers are non-negative; links must be http(s). Business rules live in the services.

const text = (max = 5000) => Joi.string().trim().max(max).allow('', null);
const uuid = Joi.string().guid({ version: ['uuidv4', 'uuidv5', 'uuidv1'] });
const id = Joi.string().max(64);
const money = Joi.number().min(0).max(10_000_000_000).precision(2).allow(null);
const count = Joi.number().integer().min(0).max(100_000_000).allow(null);
const url = Joi.string().trim().uri({ scheme: ['http', 'https'] }).max(1000).allow('', null);
const date = Joi.date().iso().allow(null);
const evidenceIds = Joi.array().max(30).items(uuid);

const groups = Joi.object({
  team: Joi.array().max(100).items(Joi.object({ id, userId: uuid.allow(null), name: Joi.string().trim().max(160).required(), position: text(160), responsibility: text(1000), contribution: text(2000), hours: Joi.number().min(0).max(10000).allow(null) })),
  stakeholders: Joi.array().max(100).items(Joi.object({ id, name: Joi.string().trim().max(200).required(), category: Joi.string().trim().max(80).required(), involvement: text(2000), financial: money, nonFinancial: text(2000), responsibilities: text(2000), outcomes: text(2000), continued: Joi.string().valid('Yes', 'No', 'Maybe', '').allow(null), evidenceIds, partnerId: uuid.allow(null) })),
  media: Joi.array().max(100).items(Joi.object({ id, organization: Joi.string().trim().max(200).required(), type: Joi.string().trim().max(80).required(), date, title: text(300), url, reach: count, evidenceIds, description: text(2000) })),
  social: Joi.array().max(200).items(Joi.object({
    id, platform: Joi.string().trim().max(40).required(), contentType: text(80), stage: Joi.string().valid('PRE', 'DURING', 'POST').allow(null), date, url,
    reach: count, impressions: count, views: count, reactions: count, comments: count, shares: count, saves: count, clicks: count,
    source: Joi.string().valid('ANALYTICS', 'ESTIMATE').default('ESTIMATE'), evidenceIds,
  })),
  income: Joi.array().max(200).items(Joi.object({ id, source: Joi.string().trim().max(200).required(), category: Joi.string().trim().max(80).required(), amount: money.required(), date, evidenceIds, remarks: text(1000) })),
  expenses: Joi.array().max(300).items(Joi.object({ id, category: Joi.string().trim().max(80).required(), description: text(500), quantity: Joi.number().min(0).max(1_000_000).allow(null), unitCost: money, total: money, supplier: text(200), date, evidenceIds, remarks: text(1000) })),
  inKind: Joi.array().max(100).items(Joi.object({ id, source: Joi.string().trim().max(200).required(), description: text(1000), estimatedValue: money, evidenceIds })),
});

export const excellenceSaveSchema: ObjectSchema = Joi.object({
  lockVersion: Joi.number().integer().min(0),
  answers: Joi.object().pattern(/^[A-O][A-Z0-9_]{0,15}$/, Joi.string().trim().max(5000).allow('')),
  stats: Joi.object().pattern(/^\w{1,40}$/, Joi.number().min(0).max(100_000_000).allow(null)),
  finance: Joi.object({ zeroBudget: Joi.boolean(), proposedBudget: money, approvedBudget: money, outstanding: money }),
  groups,
  notApplicable: Joi.object().pattern(/^[\w]{1,40}$/, Joi.string().trim().max(1000).allow('')),
  project: Joi.object({ category: Joi.string().max(60).allow(null), subcategory: text(120), reachLevel: Joi.string().valid('FACULTY', 'UNIVERSITY', 'COMMUNITY', 'DISTRICT', 'PROVINCIAL', 'NATIONAL', 'INTERNATIONAL').allow(null) }),
}).min(1);

export const proposalSchema: ObjectSchema = Joi.object({
  answers: Joi.object().pattern(/^[BC]\d{1,2}$/, Joi.string().trim().max(5000).allow('')),
  documents: Joi.array().max(30).items(Joi.object({ evidenceId: uuid.required() })),
  category: Joi.string().max(60).allow(null),
  subcategory: text(120),
  reachLevel: Joi.string().valid('FACULTY', 'UNIVERSITY', 'COMMUNITY', 'DISTRICT', 'PROVINCIAL', 'NATIONAL', 'INTERNATIONAL').allow(null),
}).min(1);

const objectiveFields = {
  indicator: text(300),
  baseline: Joi.number().min(-1e12).max(1e12).allow(null),
  target: Joi.number().min(-1e12).max(1e12).allow(null),
  unit: text(60),
  method: text(1000),
  targetDate: date,
  expectedOutcome: text(2000),
  position: Joi.number().integer().min(0).max(1000),
  reason: text(1000),
};
export const objectiveCreateSchema: ObjectSchema = Joi.object({ objective: Joi.string().trim().min(3).max(1000).required(), ...objectiveFields });
export const objectiveUpdateSchema: ObjectSchema = Joi.object({ objective: Joi.string().trim().min(3).max(1000), ...objectiveFields }).min(1);
export const reasonSchema: ObjectSchema = Joi.object({ reason: Joi.string().trim().min(3).max(2000).required() });
export const optionalReasonSchema: ObjectSchema = Joi.object({ reason: text(2000) });
export const revisionDecisionSchema: ObjectSchema = Joi.object({ approve: Joi.boolean().required(), note: text(1000) });

export const impactsSchema: ObjectSchema = Joi.object({
  rows: Joi.array().max(60).items(Joi.object({
    id: uuid,
    objectiveId: uuid.allow(null),
    presetKey: Joi.string().max(60).allow(null),
    name: Joi.string().trim().min(1).max(200).required(),
    category: Joi.string().valid('ENVIRONMENTAL', 'SOCIAL', 'BEHAVIOURAL', 'EDUCATIONAL', 'INSTITUTIONAL', 'ECONOMIC', 'OTHER').required(),
    level: Joi.string().valid('ACTIVITY', 'OUTPUT', 'OUTCOME', 'IMPACT').required(),
    baseline: Joi.number().min(-1e12).max(1e12).allow(null),
    target: Joi.number().min(-1e12).max(1e12).allow(null),
    actual: Joi.number().min(-1e12).max(1e12).allow(null),
    qualitativeResult: text(2000),
    unit: text(40),
    direction: Joi.string().valid('INCREASE', 'DECREASE', 'QUALITATIVE').required(),
    dataType: Joi.string().valid('MEASURED', 'ESTIMATED', 'PROJECTED', 'SELF_REPORTED').required(),
    method: text(1000),
    evidenceIds,
    remarks: text(1000),
  })).required(),
});

export const evidenceSchema: ObjectSchema = Joi.object({
  category: Joi.string().max(40).required(),
  section: Joi.string().pattern(/^[A-O]$/).allow(null),
  name: Joi.string().trim().min(1).max(200).required(),
  url: Joi.alternatives(Joi.string().trim().uri({ scheme: ['https'] }).max(1000), Joi.string().pattern(/^private:excellence-private\/[0-9a-f-]{36}\.\w{2,5}$/i)).required(),
  mimeType: Joi.string().max(120).allow(null),
  sizeBytes: Joi.number().integer().min(0).max(100 * 1024 * 1024).allow(null),
  description: text(1000),
});

const followUpFields = {
  responsible: text(200),
  dueDate: date,
  reviewDay: Joi.number().valid(30, 90, 180, 365).allow(null),
  expectedResult: text(1000),
  indicator: text(300),
  status: Joi.string().valid('PLANNED', 'IN_PROGRESS', 'COMPLETED', 'NOT_COMPLETED'),
  clubUpdate: text(3000),
  evidenceIds,
};
export const followUpCreateSchema: ObjectSchema = Joi.object({ activity: Joi.string().trim().min(3).max(500).required(), ...followUpFields });
export const followUpUpdateSchema: ObjectSchema = Joi.object({ activity: Joi.string().trim().min(3).max(500), ...followUpFields }).min(1);
export const followUpVerifySchema: ObjectSchema = Joi.object({ verification: Joi.string().valid('VERIFIED', 'PARTIALLY_VERIFIED', 'NOT_VERIFIED').required(), note: text(1000) });

const declaration = Joi.object({ accurate: Joi.boolean(), impactSupported: Joi.boolean(), financeComplete: Joi.boolean(), policiesFollowed: Joi.boolean(), authorised: Joi.boolean(), acceptsVerification: Joi.boolean() });
export const submitSchema: ObjectSchema = Joi.object({ declaration: declaration.required(), clarificationResponse: text(5000), lockVersion: Joi.number().integer().min(0) });

export const clarificationSchema: ObjectSchema = Joi.object({
  fields: Joi.array().max(40).items(Joi.string().max(60)).default([]),
  message: Joi.string().trim().min(5).max(3000).required(),
  evidenceRequested: Joi.boolean().default(false),
  dueAt: date,
});

export const panelSchema: ObjectSchema = Joi.object({ isEvaluator: Joi.boolean().required(), isModerator: Joi.boolean().required() });
export const assignSchema: ObjectSchema = Joi.object({ portalUserId: uuid.required(), dueAt: date, replacesAssignmentId: uuid.allow(null), reason: text(1000) });
export const conflictSchema: ObjectSchema = Joi.object({ conflict: Joi.boolean().required(), note: text(2000) });
export const ratingsSchema: ObjectSchema = Joi.object({
  lockVersion: Joi.number().integer().min(0),
  internalNotes: text(10000),
  ratings: Joi.array().max(40).items(Joi.object({
    criterionKey: Joi.string().max(20).required(),
    // Range is checked again in the service and by the database.
    rating: Joi.number().integer().min(1).max(10).allow(null),
    pending: Joi.boolean().default(false),
    comment: text(4000),
    justification: text(4000),
    evidenceRefs: Joi.array().max(20).items(Joi.string().max(80)),
  })).required(),
});
export const moderationSchema: ObjectSchema = Joi.object({ rating: Joi.number().integer().min(1).max(10).required(), resolution: Joi.string().trim().min(5).max(3000).required() });

const reps = Joi.array().max(20).items(Joi.object({ name: Joi.string().trim().max(160).required(), position: text(160) }));
export const meetingSchema: ObjectSchema = Joi.object({
  scheduledAt: Joi.date().iso().required(),
  format: Joi.string().valid('IN_PERSON', 'ONLINE', 'PHONE').required(),
  place: text(500),
  evaluatorIds: Joi.array().max(20).items(uuid),
  clubRepresentatives: reps,
  chairperson: text(160),
});
export const meetingUpdateSchema: ObjectSchema = Joi.object({
  scheduledAt: Joi.date().iso(),
  format: Joi.string().valid('IN_PERSON', 'ONLINE', 'PHONE'),
  place: text(500),
  evaluatorIds: Joi.array().max(20).items(uuid),
  clubRepresentatives: reps,
  chairperson: text(160),
  answers: Joi.array().max(30).items(Joi.object({ question: Joi.string().trim().max(500).required(), answer: text(5000), observation: text(5000), verificationNote: text(3000), custom: Joi.boolean() })),
  internalNotes: text(10000),
  clubFeedback: text(5000),
  clarifications: text(5000),
  followUpRequirements: text(5000),
  verificationStatus: text(200),
  evidenceIds,
  status: Joi.string().valid('SCHEDULED', 'COMPLETED', 'CANCELLED'),
}).min(1);
export const verificationSchema: ObjectSchema = Joi.object({ subject: Joi.string().max(80).required(), label: text(300), status: Joi.string().valid('PENDING', 'VERIFIED', 'PARTIALLY_VERIFIED', 'NOT_VERIFIED').required(), note: text(2000) });
export const stageSchema: ObjectSchema = Joi.object({ stage: Joi.string().valid('EVIDENCE_VERIFICATION', 'ARCHIVED').required(), reason: text(2000) });
export const approvalSchema: ObjectSchema = Joi.object({
  strengths: Joi.array().length(3).items(Joi.string().trim().min(3).max(1000)).required(),
  improvements: Joi.array().length(3).items(Joi.string().trim().min(3).max(1000)).required(),
  overallComments: Joi.string().trim().min(10).max(5000).required(),
  recommendations: Joi.string().trim().min(10).max(5000).required(),
  lockVersion: Joi.number().integer().min(0),
});

export const complianceSchema: ObjectSchema = Joi.object({
  category: Joi.string().valid('FINANCIAL_MISCONDUCT', 'FABRICATED_IMPACT', 'MISLEADING_ATTENDANCE', 'ENVIRONMENTAL_DAMAGE', 'IMPROPER_WASTE_DISPOSAL', 'SAFETY_VIOLATION', 'MISREPRESENTATION', 'ETHICAL_MISCONDUCT', 'OTHER').required(),
  description: Joi.string().trim().min(10).max(5000).required(),
  serious: Joi.boolean().default(true),
  evidence: Joi.array().max(20).items(Joi.object({ name: Joi.string().trim().max(200).required(), url: Joi.string().trim().uri({ scheme: ['https'] }).max(1000).required() })),
});
export const complianceUpdateSchema: ObjectSchema = Joi.object({ status: Joi.string().valid('OPEN', 'UNDER_INVESTIGATION', 'SUBSTANTIATED', 'DISMISSED').required(), resolution: text(5000) });
export const complianceQuerySchema: ObjectSchema = Joi.object({ status: Joi.string().valid('OPEN', 'UNDER_INVESTIGATION', 'SUBSTANTIATED', 'DISMISSED') });

export const frameworkDraftSchema: ObjectSchema = Joi.object({ fromId: uuid.allow(null), name: Joi.string().trim().max(200), notes: text(2000) });
export const frameworkUpdateSchema: ObjectSchema = Joi.object({ name: Joi.string().trim().max(200), notes: text(2000), config: Joi.object().unknown(true) }).min(1);
export const frameworkActivateSchema: ObjectSchema = Joi.object({ effectiveFrom: Joi.date().iso().required() });

export const analyticsQuerySchema: ObjectSchema = Joi.object({
  clubs: Joi.string().valid('active', 'pending'),
  universities: Joi.alternatives(Joi.array().items(Joi.string().max(200)), Joi.string().max(200)),
  clubId: uuid,
  districtId: uuid,
  province: Joi.string().max(60),
  category: Joi.string().max(60),
  reachLevel: Joi.string().max(30),
  from: Joi.date().iso(),
  to: Joi.date().iso(),
  year: Joi.number().integer().min(2000).max(2100),
  stage: Joi.string().max(40),
  evaluatorId: uuid,
  classification: Joi.string().max(40),
  minScore: Joi.number().min(0).max(100),
  maxScore: Joi.number().min(0).max(100),
  followUp: Joi.string().valid('NONE', 'OPEN', 'OVERDUE', 'COMPLETED'),
  q: Joi.string().trim().max(200).allow(''),
  sort: Joi.string().valid('startAt', 'score', 'title', 'club', 'stage'),
  dir: Joi.string().valid('asc', 'desc'),
  page: Joi.number().integer().min(1).max(10000),
  pageSize: Joi.number().integer().min(5).max(100),
  kind: Joi.string().max(30),
});

export const awardSchema: ObjectSchema = Joi.object({
  name: Joi.string().trim().min(3).max(200).required(),
  description: text(2000),
  level: Joi.string().valid('PROJECT', 'CLUB').required(),
  method: Joi.string().valid('WEIGHTED', 'CLUB_AVERAGE', 'CLUB_IMPROVEMENT').required(),
  periodStart: Joi.date().iso().required(),
  periodEnd: Joi.date().iso().required(),
  categories: Joi.array().max(30).items(Joi.string().max(60)),
  criteriaWeights: Joi.object().pattern(/^C\d{2}$/, Joi.number().min(0.1).max(100)),
  minScore: Joi.number().min(0).max(100).allow(null),
  minEvidence: Joi.number().integer().min(0).max(100),
  requireVerifiedImpact: Joi.boolean(),
  minProjectCount: Joi.number().integer().min(1).max(100),
  tieBreak: Joi.string().valid('FINAL_SCORE', 'IMPACT', 'EARLIEST', 'MORE_PROJECTS'),
  eligibilityNotes: text(3000),
  approvalNotes: text(3000),
  leaderboardVisible: Joi.boolean(),
});
export const awardUpdateSchema: ObjectSchema = awardSchema.fork(['name', 'level', 'method', 'periodStart', 'periodEnd'], (s) => s.optional()).keys({ archived: Joi.boolean() }).min(1);
export const standardAwardsSchema: ObjectSchema = Joi.object({ year: Joi.number().integer().min(2020).max(2100).required() });
export const candidateDecisionSchema: ObjectSchema = Joi.object({ status: Joi.string().valid('WINNER', 'NOT_SELECTED', 'SHORTLISTED').required(), note: text(2000) });
