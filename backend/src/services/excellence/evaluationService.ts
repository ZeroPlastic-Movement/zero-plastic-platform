import { EvaluatorAssignment, Prisma, ProjectEvaluation } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { loadPortalAccess, PortalAccess } from '../portalAccess';
import { isProjectLeader, notifyProjectLeaders, organiserName } from '../projectAccess';
import { notifyPortalUsers } from '../notificationService';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { configOf, moderatorIds, nationalAdminIds, notifyAdmins, recordEvent, referenceNumber, requireAdmin, zpersRoles } from './common';
import { FrameworkConfig } from './defaultFramework';
import { aggregate, computeCombined, computeScore, criteriaOf, isValidRating, needsJustification, ScoreResult, withDeduction } from './scoring';
import { loadProject, viewerFor } from './projectLoader';
import { getExcellence } from './reportService';
import { isWithheld } from './complianceService';

// Evaluation (ZPERS sections 8 to 11): independent evaluators, blind scoring, moderation of
// disagreements, the discussion with the club, approval and publication.
//
// Stage: EVIDENCE_VERIFICATION -> (DISCUSSION_SCHEDULED -> DISCUSSION_COMPLETED) -> IN_PROGRESS
//        -> PENDING_MODERATION (a criterion's ratings differ by the threshold or more)
//        -> PENDING_APPROVAL -> APPROVED -> PUBLISHED. Reopening starts a new round.

const SCORING_STAGES = ['EVIDENCE_VERIFICATION', 'DISCUSSION_SCHEDULED', 'DISCUSSION_COMPLETED', 'IN_PROGRESS', 'PENDING_MODERATION', 'PENDING_APPROVAL'] as const;
const DAY = 24 * 60 * 60 * 1000;

type EvaluationWithAll = Prisma.ProjectEvaluationGetPayload<{
  include: { framework: true; project: { select: { shortNoticeMarks: true } }; assignments: { include: { ratings: true } }; moderation: true; meetings: true; verifications: true; results: true };
}>;

async function loadEvaluation(projectId: string): Promise<EvaluationWithAll> {
  const e = await prisma.projectEvaluation.findUnique({
    where: { projectId },
    include: {
      framework: true,
      project: { select: { shortNoticeMarks: true } },
      assignments: { include: { ratings: true }, orderBy: { createdAt: 'asc' } },
      moderation: { orderBy: { createdAt: 'asc' } },
      meetings: { orderBy: { scheduledAt: 'asc' } },
      verifications: { orderBy: { createdAt: 'asc' } },
      results: { orderBy: { round: 'asc' } },
    },
  });
  if (!e) throw new NotFoundError('This project has no evaluation yet. Accept its Excellence report first.');
  return e;
}

function eligible(a: EvaluatorAssignment) {
  return a.status !== 'REMOVED' && a.conflict !== 'CONFLICT';
}

function currentAssignments(e: EvaluationWithAll) {
  return e.assignments.filter((a) => a.round === e.round && a.status !== 'REMOVED');
}

function ratingsOf(a: { ratings: Array<{ criterionKey: string; rating: number | null }> }): Record<string, number | null> {
  return Object.fromEntries(a.ratings.map((r) => [r.criterionKey, r.rating]));
}

/** The combined (provisional or final) score for the current round. */
export function combinedScore(e: EvaluationWithAll): { aggregates: ReturnType<typeof aggregate>; score: ScoreResult; submitted: number } {
  const config = configOf(e.framework);
  const submitted = currentAssignments(e).filter((a) => a.status === 'SUBMITTED' && eligible(a));
  const moderated = Object.fromEntries(e.moderation.filter((m) => m.round === e.round && m.resolvedRating !== null).map((m) => [m.criterionKey, m.resolvedRating]));
  const aggregates = aggregate(config, submitted.map(ratingsOf), moderated);
  return { aggregates, score: withDeduction(config, computeCombined(config, aggregates), e.project.shortNoticeMarks), submitted: submitted.length };
}

async function bump(tx: Prisma.TransactionClient, e: ProjectEvaluation, data: Prisma.ProjectEvaluationUpdateManyMutationInput) {
  const res = await tx.projectEvaluation.updateMany({ where: { id: e.id, lockVersion: e.lockVersion }, data: { ...data, lockVersion: { increment: 1 } } });
  if (!res.count) throw new ConflictError('Someone else changed this evaluation at the same moment. Reload and try again.');
}

// ---------- the panel ----------

export async function listPanel(access: PortalAccess) {
  await requireAdmin(access);
  const members = await prisma.evaluationPanelMember.findMany();
  const users = await prisma.portalUser.findMany({ where: { id: { in: members.map((m) => m.portalUserId) } }, select: { id: true, name: true, email: true, status: true } });
  const open = await prisma.evaluatorAssignment.groupBy({ by: ['portalUserId'], where: { status: { in: ['ASSIGNED', 'IN_PROGRESS'] } }, _count: true });
  return members.map((m) => {
    const u = users.find((x) => x.id === m.portalUserId);
    return { portalUserId: m.portalUserId, name: u?.name ?? 'Unknown', email: u?.email ?? null, active: u?.status === 'ACTIVE', isEvaluator: m.isEvaluator, isModerator: m.isModerator, openAssignments: open.find((o) => o.portalUserId === m.portalUserId)?._count ?? 0 };
  });
}

export async function setPanelMember(access: PortalAccess, portalUserId: string, input: { isEvaluator: boolean; isModerator: boolean }) {
  if (!access.superAdmin) throw new ForbiddenError('Only the super admin can change the evaluation panel.');
  const user = await prisma.portalUser.findUnique({ where: { id: portalUserId } });
  if (!user) throw new NotFoundError('Portal account not found.');
  if (!input.isEvaluator && !input.isModerator) {
    await prisma.evaluationPanelMember.deleteMany({ where: { portalUserId } });
    return { portalUserId, removed: true };
  }
  await prisma.evaluationPanelMember.upsert({
    where: { portalUserId },
    create: { portalUserId, isEvaluator: input.isEvaluator, isModerator: input.isModerator, addedById: access.portalUserId },
    update: { isEvaluator: input.isEvaluator, isModerator: input.isModerator },
  });
  return { portalUserId, ...input };
}

// ---------- assignments ----------

/** Evaluators must not evaluate their own club's (or their own national) project. */
async function ownConflict(portalUserId: string, project: Awaited<ReturnType<typeof loadProject>>) {
  const theirs = await loadPortalAccess(portalUserId);
  if (project.clubId && theirs.clubIds.includes(project.clubId)) return 'They lead this project’s chapter';
  if (theirs.projectIds.includes(project.id)) return 'They head this project';
  if (project.createdById === portalUserId) return 'They created this project';
  return null;
}

export async function assignEvaluator(access: PortalAccess, projectId: string, input: { portalUserId: string; dueAt?: Date | null; replacesAssignmentId?: string | null; reason?: string | null }, now = new Date()) {
  await requireAdmin(access);
  const e = await loadEvaluation(projectId);
  if (!(SCORING_STAGES as readonly string[]).includes(e.stage)) throw new ConflictError('Evaluators can be assigned until the evaluation is approved.');
  const member = await prisma.evaluationPanelMember.findUnique({ where: { portalUserId: input.portalUserId } });
  if (!member?.isEvaluator) throw new BadRequestError('Add this person to the evaluation panel as an evaluator first.');
  const project = await loadProject(projectId);
  const conflict = await ownConflict(input.portalUserId, project);
  if (conflict) throw new ConflictError(`Conflict of interest: ${conflict}. Choose another evaluator.`);
  if (e.assignments.some((a) => a.round === e.round && a.portalUserId === input.portalUserId)) {
    throw new ConflictError('This person is already assigned to this evaluation in this round.');
  }
  let replaced: EvaluatorAssignment | undefined;
  if (input.replacesAssignmentId) {
    replaced = e.assignments.find((a) => a.id === input.replacesAssignmentId);
    if (!replaced || replaced.status === 'REMOVED') throw new NotFoundError('The assignment to replace was not found.');
    if (!input.reason?.trim()) throw new BadRequestError('Give a reason for the reassignment.');
    if (replaced.status === 'SUBMITTED') throw new ConflictError('A submitted evaluation can’t be replaced; reopen the evaluation instead.');
  }
  const dueAt = input.dueAt ?? e.dueAt ?? new Date(now.getTime() + configOf(e.framework).deadlines.evaluationDays * DAY);
  const created = await prisma.$transaction(async (tx) => {
    if (replaced) {
      await tx.evaluatorAssignment.update({ where: { id: replaced.id }, data: { status: 'REMOVED', removedAt: now, removedReason: input.reason } });
      await recordEvent(tx, projectId, access.portalUserId, 'EVALUATOR_REASSIGNED', { from: replaced.portalUserId, to: input.portalUserId, reason: input.reason });
    }
    const a = await tx.evaluatorAssignment.create({ data: { evaluationId: e.id, portalUserId: input.portalUserId, round: e.round, dueAt, assignedById: access.portalUserId } });
    await recordEvent(tx, projectId, access.portalUserId, 'EVALUATOR_ASSIGNED', { portalUserId: input.portalUserId, dueAt: dueAt.toISOString() });
    return a;
  });
  await notifyPortalUsers([input.portalUserId], 'EXCELLENCE_ASSIGNED', {
    title: 'Project to evaluate',
    body: `${project.title} · ${organiserName(project)}. Declare any conflict of interest, then score it by ${dueAt.toISOString().slice(0, 10)}.`,
    link: `/excellence/evaluate/?projectId=${projectId}`,
  });
  return { id: created.id };
}

export async function removeAssignment(access: PortalAccess, assignmentId: string, reason: string) {
  await requireAdmin(access);
  const a = await prisma.evaluatorAssignment.findUnique({ where: { id: assignmentId }, include: { evaluation: true } });
  if (!a || a.status === 'REMOVED') throw new NotFoundError('Assignment not found.');
  if (a.status === 'SUBMITTED') throw new ConflictError('A submitted evaluation can’t be removed; reopen the evaluation instead.');
  await prisma.$transaction(async (tx) => {
    await tx.evaluatorAssignment.update({ where: { id: assignmentId }, data: { status: 'REMOVED', removedAt: new Date(), removedReason: reason } });
    await recordEvent(tx, a.evaluation.projectId, access.portalUserId, 'EVALUATOR_REMOVED', { portalUserId: a.portalUserId, reason });
  });
  await advance(a.evaluation.projectId);
  return { id: assignmentId, status: 'REMOVED' };
}

async function myAssignment(access: PortalAccess, assignmentId: string) {
  const a = await prisma.evaluatorAssignment.findUnique({ where: { id: assignmentId }, include: { evaluation: { include: { framework: true } }, ratings: true } });
  if (!a || a.portalUserId !== access.portalUserId) throw new NotFoundError('Assignment not found.');
  if (a.status === 'REMOVED') throw new ConflictError('You were removed from this evaluation.');
  if (a.round !== a.evaluation.round) throw new ConflictError('This round of the evaluation is closed.');
  return a;
}

export async function declareConflict(access: PortalAccess, assignmentId: string, input: { conflict: boolean; note?: string | null }) {
  const a = await myAssignment(access, assignmentId);
  if (a.status === 'SUBMITTED') throw new ConflictError('You already submitted this evaluation.');
  if (input.conflict && !input.note?.trim()) throw new BadRequestError('Describe the conflict of interest.');
  await prisma.$transaction(async (tx) => {
    await tx.evaluatorAssignment.update({ where: { id: assignmentId }, data: { conflict: input.conflict ? 'CONFLICT' : 'NO_CONFLICT', conflictNote: input.note ?? null, conflictAt: new Date() } });
    await recordEvent(tx, a.evaluation.projectId, access.portalUserId, input.conflict ? 'CONFLICT_DECLARED' : 'NO_CONFLICT_DECLARED');
  });
  if (input.conflict) {
    const project = await loadProject(a.evaluation.projectId);
    await notifyAdmins('EXCELLENCE_CONFLICT', {
      title: 'Evaluator declared a conflict of interest',
      body: `${project.title}: reassign this evaluation.`,
      link: `/excellence/review/?projectId=${project.id}&tab=evaluators`,
    });
  }
  return { id: assignmentId, conflict: input.conflict ? 'CONFLICT' : 'NO_CONFLICT' };
}

export interface RatingInput {
  criterionKey: string;
  rating?: number | null;
  pending?: boolean;
  comment?: string | null;
  justification?: string | null;
  evidenceRefs?: string[];
}

/** Draft save. Pending verification is separate from a rating and never becomes a low score. */
export async function saveRatings(access: PortalAccess, assignmentId: string, input: { ratings: RatingInput[]; internalNotes?: string | null; lockVersion?: number }) {
  const a = await myAssignment(access, assignmentId);
  if (a.status === 'SUBMITTED') throw new ConflictError('You already submitted this evaluation.');
  if (a.conflict === 'CONFLICT') throw new ConflictError('You declared a conflict of interest for this project.');
  if (a.conflict === 'NONE_DECLARED') throw new ConflictError('Declare whether you have a conflict of interest first.');
  if (!(SCORING_STAGES as readonly string[]).includes(a.evaluation.stage)) throw new ConflictError('This evaluation is not open for scoring.');
  if (input.lockVersion !== undefined && input.lockVersion !== a.lockVersion) throw new ConflictError('This evaluation was saved from another window. Reload to continue.');
  const keys = new Set(criteriaOf(configOf(a.evaluation.framework)).map((c) => c.key));
  for (const r of input.ratings) {
    if (!keys.has(r.criterionKey)) throw new BadRequestError(`Unknown criterion: ${r.criterionKey}.`);
    if (r.rating !== null && r.rating !== undefined && !isValidRating(r.rating)) throw new BadRequestError('Ratings are whole numbers from 1 to 10.');
    if (r.pending && r.rating !== null && r.rating !== undefined) throw new BadRequestError('A criterion pending verification has no rating yet.');
  }
  await prisma.$transaction(async (tx) => {
    const res = await tx.evaluatorAssignment.updateMany({
      where: { id: assignmentId, lockVersion: a.lockVersion },
      data: { status: 'IN_PROGRESS', lockVersion: { increment: 1 }, ...(input.internalNotes !== undefined ? { internalNotes: input.internalNotes } : {}) },
    });
    if (!res.count) throw new ConflictError('This evaluation was saved from another window. Reload to continue.');
    for (const r of input.ratings) {
      const data = { rating: r.pending ? null : (r.rating ?? null), pending: !!r.pending, comment: r.comment ?? null, justification: r.justification ?? null, evidenceRefs: r.evidenceRefs ?? [] };
      await tx.criterionRating.upsert({ where: { assignmentId_criterionKey: { assignmentId, criterionKey: r.criterionKey } }, create: { assignmentId, criterionKey: r.criterionKey, ...data }, update: data });
    }
    if (['EVIDENCE_VERIFICATION', 'DISCUSSION_SCHEDULED', 'DISCUSSION_COMPLETED'].includes(a.evaluation.stage)) {
      await tx.projectEvaluation.update({ where: { id: a.evaluationId }, data: { stage: 'IN_PROGRESS', lockVersion: { increment: 1 } } });
      await recordEvent(tx, a.evaluation.projectId, access.portalUserId, 'EVALUATION_IN_PROGRESS');
    }
  });
  return evaluatorView(access, a.evaluation.projectId);
}

/** What is still missing before an evaluator can submit. */
export function submissionProblems(config: FrameworkConfig, ratings: Array<{ criterionKey: string; rating: number | null; pending: boolean; justification: string | null }>) {
  const by = new Map(ratings.map((r) => [r.criterionKey, r]));
  const problems: string[] = [];
  for (const c of criteriaOf(config)) {
    const r = by.get(c.key);
    if (r?.pending) problems.push(`${c.name}: still pending verification`);
    else if (!r || !isValidRating(r.rating)) problems.push(`${c.name}: not rated`);
    else if (needsJustification(config, r.rating) && !r.justification?.trim()) problems.push(`${c.name}: a rating of ${r.rating} needs a written justification`);
  }
  return problems;
}

export async function submitEvaluation(access: PortalAccess, assignmentId: string, now = new Date()) {
  const a = await myAssignment(access, assignmentId);
  if (a.status === 'SUBMITTED') throw new ConflictError('You already submitted this evaluation.');
  if (a.conflict !== 'NO_CONFLICT') throw new ConflictError('Confirm you have no conflict of interest before submitting.');
  const problems = submissionProblems(configOf(a.evaluation.framework), a.ratings);
  if (problems.length) throw new BadRequestError(problems.join('; '));
  await prisma.$transaction(async (tx) => {
    // Only one submission: the status check is part of the update.
    const res = await tx.evaluatorAssignment.updateMany({ where: { id: assignmentId, status: { not: 'SUBMITTED' } }, data: { status: 'SUBMITTED', submittedAt: now, lockVersion: { increment: 1 } } });
    if (!res.count) throw new ConflictError('You already submitted this evaluation.');
    const score = computeScore(configOf(a.evaluation.framework), ratingsOf(a));
    await recordEvent(tx, a.evaluation.projectId, access.portalUserId, 'EVALUATION_SUBMITTED', { provisionalScore: score.finalScore });
  });
  await advance(a.evaluation.projectId);
  return evaluatorView(access, a.evaluation.projectId);
}

/**
 * Moves the evaluation on once enough independent evaluations are in: flags disagreements for
 * moderation, or puts it up for approval.
 */
export async function advance(projectId: string) {
  const e = await loadEvaluation(projectId);
  if (!['EVIDENCE_VERIFICATION', 'DISCUSSION_SCHEDULED', 'DISCUSSION_COMPLETED', 'IN_PROGRESS', 'PENDING_MODERATION', 'PENDING_APPROVAL'].includes(e.stage)) return;
  const config = configOf(e.framework);
  const active = currentAssignments(e).filter(eligible);
  const submitted = active.filter((a) => a.status === 'SUBMITTED');
  const waiting = active.some((a) => a.status !== 'SUBMITTED');
  if (submitted.length < config.minEvaluators || waiting) {
    if (e.stage === 'PENDING_APPROVAL' || e.stage === 'PENDING_MODERATION') {
      await prisma.$transaction((tx) => bump(tx, e, { stage: 'IN_PROGRESS' }));
    }
    return;
  }
  const { aggregates } = combinedScore(e);
  const existing = new Set(e.moderation.filter((m) => m.round === e.round).map((m) => m.criterionKey));
  const toFlag = aggregates.filter((x) => x.flagged && !existing.has(x.key));
  const project = await loadProject(projectId);
  let next = 'PENDING_APPROVAL' as 'PENDING_MODERATION' | 'PENDING_APPROVAL';
  await prisma.$transaction(async (tx) => {
    for (const f of toFlag) {
      const ratings = submitted.map((s) => ({ assignmentId: s.id, portalUserId: s.portalUserId, rating: ratingsOf(s)[f.key] }));
      await tx.moderationFlag.create({ data: { evaluationId: e.id, round: e.round, criterionKey: f.key, ratings, spread: f.spread } });
    }
    const open = await tx.moderationFlag.count({ where: { evaluationId: e.id, round: e.round, resolvedAt: null } });
    next = open ? 'PENDING_MODERATION' : 'PENDING_APPROVAL';
    if (next !== e.stage) {
      await bump(tx, e, { stage: next });
      await recordEvent(tx, projectId, null, next, open ? { flagged: open } : undefined);
    }
  });
  if (next === 'PENDING_MODERATION' && e.stage !== 'PENDING_MODERATION') {
    await notifyPortalUsers(await moderatorIds(), 'EXCELLENCE_MODERATION', {
      title: 'Scores need moderation',
      body: `${project.title}: evaluators disagree by ${config.moderationThreshold}+ points on ${toFlag.length} criteria.`,
      link: `/excellence/review/?projectId=${projectId}&tab=moderation`,
    });
  }
  if (next === 'PENDING_APPROVAL' && e.stage !== 'PENDING_APPROVAL') {
    await notifyAdmins('EXCELLENCE_APPROVAL', {
      title: 'Evaluation ready for approval',
      body: `${project.title}: all evaluations are in. Approve the result.`,
      link: `/excellence/review/?projectId=${projectId}&tab=approval`,
    });
  }
}

export async function resolveModeration(access: PortalAccess, flagId: string, input: { rating: number; resolution: string }) {
  const roles = await zpersRoles(access);
  if (!roles.moderator) throw new ForbiddenError('Only moderators can resolve scoring disagreements.');
  const flag = await prisma.moderationFlag.findUnique({ where: { id: flagId }, include: { evaluation: true } });
  if (!flag) throw new NotFoundError('Moderation flag not found.');
  if (flag.resolvedAt) throw new ConflictError('This disagreement is already resolved.');
  if (flag.round !== flag.evaluation.round) throw new ConflictError('This flag belongs to an earlier round.');
  if (!isValidRating(input.rating)) throw new BadRequestError('The moderated rating is a whole number from 1 to 10.');
  if (!input.resolution?.trim()) throw new BadRequestError('Write the resolution.');
  const ratedBy = (flag.ratings as Array<{ portalUserId: string }>).map((r) => r.portalUserId);
  if (ratedBy.includes(access.portalUserId) && !access.superAdmin) throw new ForbiddenError('You rated this criterion: another moderator must resolve it.');
  await prisma.$transaction(async (tx) => {
    // Original independent ratings stay untouched; only the flag records the moderated rating.
    const res = await tx.moderationFlag.updateMany({ where: { id: flagId, resolvedAt: null }, data: { resolvedRating: input.rating, resolution: input.resolution, resolvedById: access.portalUserId, resolvedAt: new Date() } });
    if (!res.count) throw new ConflictError('This disagreement is already resolved.');
    await recordEvent(tx, flag.evaluation.projectId, access.portalUserId, 'MODERATED', { criterionKey: flag.criterionKey, rating: input.rating });
  });
  await advance(flag.evaluation.projectId);
  return { id: flagId, resolvedRating: input.rating };
}

// ---------- discussion with the club, verification ----------

export interface MeetingInput {
  scheduledAt: Date;
  format: 'IN_PERSON' | 'ONLINE' | 'PHONE';
  place?: string | null;
  evaluatorIds?: string[];
  clubRepresentatives?: Array<{ name: string; position?: string }>;
  chairperson?: string | null;
}

export async function scheduleMeeting(access: PortalAccess, projectId: string, input: MeetingInput) {
  await requireAdmin(access);
  const e = await loadEvaluation(projectId);
  if (!(SCORING_STAGES as readonly string[]).includes(e.stage)) throw new ConflictError('The evaluation is closed.');
  const config = configOf(e.framework);
  const project = await loadProject(projectId);
  const m = await prisma.$transaction(async (tx) => {
    const meeting = await tx.evaluationMeeting.create({
      data: {
        evaluationId: e.id, scheduledAt: input.scheduledAt, format: input.format, place: input.place ?? null, evaluatorIds: input.evaluatorIds ?? [],
        clubRepresentatives: input.clubRepresentatives ?? [], chairperson: input.chairperson ?? null, createdById: access.portalUserId,
        answers: config.discussionQuestions.map((question) => ({ question, answer: '', observation: '', verificationNote: '', custom: false })),
      },
    });
    if (['EVIDENCE_VERIFICATION', 'DISCUSSION_COMPLETED'].includes(e.stage)) await bump(tx, e, { stage: 'DISCUSSION_SCHEDULED' });
    await recordEvent(tx, projectId, access.portalUserId, 'DISCUSSION_SCHEDULED', { meetingId: meeting.id, at: input.scheduledAt.toISOString(), format: input.format });
    return meeting;
  });
  const when = input.scheduledAt.toISOString().replace('T', ' ').slice(0, 16);
  await notifyProjectLeaders(project, 'EXCELLENCE_DISCUSSION', {
    title: 'Evaluation discussion scheduled',
    body: `${project.title}: ${when} UTC (${input.format.replace('_', ' ').toLowerCase()}${input.place ? `, ${input.place}` : ''}).`,
    link: `/excellence/report/?projectId=${projectId}`,
  });
  if (input.evaluatorIds?.length) {
    await notifyPortalUsers(input.evaluatorIds, 'EXCELLENCE_DISCUSSION', { title: 'Evaluation discussion scheduled', body: `${project.title}: ${when} UTC.`, link: `/excellence/evaluate/?projectId=${projectId}` });
  }
  return { id: m.id };
}

export interface MeetingUpdate {
  scheduledAt?: Date;
  format?: 'IN_PERSON' | 'ONLINE' | 'PHONE';
  place?: string | null;
  evaluatorIds?: string[];
  clubRepresentatives?: Array<{ name: string; position?: string }>;
  chairperson?: string | null;
  answers?: Array<{ question: string; answer?: string; observation?: string; verificationNote?: string; custom?: boolean }>;
  internalNotes?: string | null;
  clubFeedback?: string | null;
  clarifications?: string | null;
  followUpRequirements?: string | null;
  verificationStatus?: string | null;
  evidenceIds?: string[];
  status?: 'SCHEDULED' | 'COMPLETED' | 'CANCELLED';
}

/** Evaluators on the meeting, and the national team, record what was said. */
export async function updateMeeting(access: PortalAccess, meetingId: string, input: MeetingUpdate) {
  const m = await prisma.evaluationMeeting.findUnique({ where: { id: meetingId }, include: { evaluation: true } });
  if (!m) throw new NotFoundError('Meeting not found.');
  const roles = await zpersRoles(access);
  const assigned = await prisma.evaluatorAssignment.findFirst({ where: { evaluationId: m.evaluationId, portalUserId: access.portalUserId, status: { not: 'REMOVED' } } });
  if (!roles.admin && !assigned) throw new ForbiddenError('Only the national team and the project’s evaluators can record the discussion.');
  if (!roles.admin && (input.status || input.scheduledAt)) throw new ForbiddenError('Only the national team can reschedule or close the discussion.');
  const { status, ...rest } = input;
  const completing = status === 'COMPLETED' && m.status !== 'COMPLETED';
  await prisma.$transaction(async (tx) => {
    await tx.evaluationMeeting.update({
      where: { id: meetingId },
      data: {
        ...rest,
        ...(rest.answers ? { answers: rest.answers as Prisma.InputJsonValue } : {}),
        ...(rest.clubRepresentatives ? { clubRepresentatives: rest.clubRepresentatives as Prisma.InputJsonValue } : {}),
        ...(status ? { status } : {}),
        ...(completing ? { completedAt: new Date() } : {}),
      },
    });
    if (completing) {
      const e = await tx.projectEvaluation.findUniqueOrThrow({ where: { id: m.evaluationId } });
      if (e.stage === 'DISCUSSION_SCHEDULED') await bump(tx, e, { stage: 'DISCUSSION_COMPLETED' });
      await recordEvent(tx, m.evaluation.projectId, access.portalUserId, 'DISCUSSION_COMPLETED', { meetingId });
    }
  });
  return { id: meetingId };
}

export async function addVerification(access: PortalAccess, projectId: string, input: { subject: string; label?: string | null; status: 'PENDING' | 'VERIFIED' | 'PARTIALLY_VERIFIED' | 'NOT_VERIFIED'; note?: string | null }) {
  const roles = await zpersRoles(access);
  const e = await loadEvaluation(projectId);
  const assigned = e.assignments.some((a) => a.portalUserId === access.portalUserId && a.status !== 'REMOVED');
  if (!roles.admin && !assigned) throw new ForbiddenError('Only the national team and the project’s evaluators can verify claims.');
  if (!/^(impact|media|social|followup|objective|evidence|claim|attendance|finance|volunteers):[\w-]{1,64}$/.test(input.subject)) throw new BadRequestError('Unknown verification subject.');
  const v = await prisma.$transaction(async (tx) => {
    const row = await tx.evidenceVerification.create({ data: { evaluationId: e.id, subject: input.subject, label: input.label ?? null, status: input.status, note: input.note ?? null, verifiedById: access.portalUserId } });
    await recordEvent(tx, projectId, access.portalUserId, 'VERIFICATION_RECORDED', { subject: input.subject, status: input.status });
    return row;
  });
  return { id: v.id };
}

export async function acknowledgeMaterialChange(access: PortalAccess, projectId: string) {
  await requireAdmin(access);
  const e = await loadEvaluation(projectId);
  await prisma.$transaction(async (tx) => {
    await bump(tx, e, { materialChangeAck: true });
    await recordEvent(tx, projectId, access.portalUserId, 'MATERIAL_CHANGE_REVIEWED');
  });
  return { ok: true };
}

export async function setStage(access: PortalAccess, projectId: string, stage: 'EVIDENCE_VERIFICATION' | 'ARCHIVED', reason?: string) {
  await requireAdmin(access);
  const e = await loadEvaluation(projectId);
  if (stage === 'ARCHIVED' && !reason?.trim()) throw new BadRequestError('Give a reason for archiving.');
  await prisma.$transaction(async (tx) => {
    await bump(tx, e, { stage, ...(stage === 'ARCHIVED' ? { archivedAt: new Date() } : {}) });
    await recordEvent(tx, projectId, access.portalUserId, stage, { reason });
  });
  return { stage };
}

// ---------- approval, publication, reopening ----------

export interface ApprovalInput {
  strengths: string[];
  improvements: string[];
  overallComments: string;
  recommendations: string;
  lockVersion?: number;
}

/** Final approval: one transaction computes and stores the official result. */
export async function approveEvaluation(access: PortalAccess, projectId: string, input: ApprovalInput, now = new Date()) {
  await requireAdmin(access);
  const e = await loadEvaluation(projectId);
  if (input.lockVersion !== undefined && input.lockVersion !== e.lockVersion) throw new ConflictError('This evaluation changed since you opened it. Reload first.');
  if (e.stage !== 'PENDING_APPROVAL') throw new ConflictError(e.stage === 'PENDING_MODERATION' ? 'Resolve every moderation flag first' : 'This evaluation is not ready for approval');
  if (!e.materialChangeAck) throw new ConflictError('The club changed report figures after scoring began. Review the change first.');
  const strengths = input.strengths.map((s) => s.trim()).filter(Boolean);
  const improvements = input.improvements.map((s) => s.trim()).filter(Boolean);
  if (strengths.length !== 3 || improvements.length !== 3) throw new BadRequestError('Give exactly three strengths and three areas to improve.');
  if (!input.overallComments.trim() || !input.recommendations.trim()) throw new BadRequestError('Add overall comments and recommendations.');
  const unresolved = e.moderation.filter((m) => m.round === e.round && !m.resolvedAt);
  if (unresolved.length) throw new ConflictError('Resolve every moderation flag first.');
  const { aggregates, score, submitted } = combinedScore(e);
  if (!score.complete || score.finalScore === null || !score.classification) throw new ConflictError('All criteria must be rated before approval.');
  if (submitted < configOf(e.framework).minEvaluators) throw new ConflictError('Not enough independent evaluations.');
  const project = await loadProject(projectId);
  const result = await prisma.$transaction(async (tx) => {
    await bump(tx, e, { stage: 'APPROVED' });
    const r = await tx.evaluationResult.create({
      data: {
        evaluationId: e.id, frameworkId: e.frameworkId, round: e.round, referenceNo: referenceNumber(now),
        finalScore: score.finalScore!, shortNoticeMarks: e.project.shortNoticeMarks, classification: score.classification!.key,
        criterionResults: score.criteria.map((c) => ({ ...c, ...aggregates.find((a) => a.key === c.key) })) as unknown as Prisma.InputJsonValue,
        pillarResults: score.pillars as unknown as Prisma.InputJsonValue,
        evaluatorCount: submitted, strengths, improvements, overallComments: input.overallComments.trim(), recommendations: input.recommendations.trim(),
        approvedById: access.portalUserId, approvedAt: now,
      },
    });
    await tx.projectEvaluation.update({ where: { id: e.id }, data: { currentResultId: r.id } });
    await recordEvent(tx, projectId, access.portalUserId, 'APPROVED', { score: score.finalScore, classification: score.classification!.key, referenceNo: r.referenceNo });
    return r;
  });
  return { id: result.id, finalScore: Number(result.finalScore), classification: result.classification, title: project.title };
}

export async function publishEvaluation(access: PortalAccess, projectId: string, now = new Date()) {
  await requireAdmin(access);
  const e = await loadEvaluation(projectId);
  if (e.stage !== 'APPROVED') throw new ConflictError('Only an approved evaluation can be published.');
  if (await isWithheld(projectId)) throw new ConflictError('This project is under investigation: its result is withheld until the investigation is closed.');
  const project = await loadProject(projectId);
  const republish = e.results.length > 1;
  await prisma.$transaction(async (tx) => {
    await bump(tx, e, { stage: 'PUBLISHED', publishedAt: now, publishedById: access.portalUserId });
    await recordEvent(tx, projectId, access.portalUserId, 'PUBLISHED');
  });
  await notifyProjectLeaders(project, 'EXCELLENCE_RESULT', {
    title: republish ? 'Updated evaluation result published' : 'Evaluation result published',
    body: `${project.title} has its official Project Excellence score. See the results and feedback.`,
    link: `/excellence/result/?projectId=${projectId}`,
  });
  return { stage: 'PUBLISHED' };
}

/** Reopening keeps every earlier score: the result is marked superseded and a new round starts. */
export async function reopenEvaluation(access: PortalAccess, projectId: string, reason: string) {
  await requireAdmin(access);
  if (!reason?.trim()) throw new BadRequestError('A reason is required to reopen an evaluation.');
  const e = await loadEvaluation(projectId);
  if (!['APPROVED', 'PUBLISHED', 'ARCHIVED', 'PENDING_APPROVAL'].includes(e.stage)) throw new ConflictError('Only a closed evaluation can be reopened.');
  const now = new Date();
  const previous = currentAssignments(e).filter((a) => a.status === 'SUBMITTED' && eligible(a));
  await prisma.$transaction(async (tx) => {
    if (e.currentResultId) await tx.evaluationResult.update({ where: { id: e.currentResultId }, data: { supersededAt: now, supersededReason: reason } });
    await bump(tx, e, { stage: 'IN_PROGRESS', round: e.round + 1, publishedAt: null, publishedById: null, archivedAt: null, currentResultId: null });
    // The same evaluators continue in the new round, starting from their earlier ratings.
    for (const a of previous) {
      await tx.evaluatorAssignment.create({
        data: {
          evaluationId: e.id, portalUserId: a.portalUserId, round: e.round + 1, status: 'IN_PROGRESS', conflict: a.conflict, conflictNote: a.conflictNote,
          conflictAt: a.conflictAt, internalNotes: a.internalNotes, assignedById: access.portalUserId, dueAt: new Date(now.getTime() + configOf(e.framework).deadlines.evaluationDays * DAY),
          ratings: { create: a.ratings.map((r) => ({ criterionKey: r.criterionKey, rating: r.rating, pending: r.pending, comment: r.comment, justification: r.justification, evidenceRefs: r.evidenceRefs })) },
        },
      });
    }
    await recordEvent(tx, projectId, access.portalUserId, 'REOPENED', { reason, round: e.round + 1 });
  });
  await notifyPortalUsers(previous.map((a) => a.portalUserId), 'EXCELLENCE_ASSIGNED', {
    title: 'Evaluation reopened',
    body: `Reason: ${reason.slice(0, 160)}. Review your ratings and submit again.`,
    link: `/excellence/evaluate/?projectId=${projectId}`,
  });
  return { stage: 'IN_PROGRESS', round: e.round + 1 };
}

// ---------- views ----------

function frameworkView(e: EvaluationWithAll) {
  return { id: e.framework.id, version: e.framework.version, name: e.framework.name, config: configOf(e.framework) };
}

function resultView(r: EvaluationWithAll['results'][number]) {
  return {
    id: r.id, round: r.round, referenceNo: r.referenceNo, finalScore: Number(r.finalScore), shortNoticeMarks: r.shortNoticeMarks, classification: r.classification,
    criterionResults: r.criterionResults, pillarResults: r.pillarResults, evaluatorCount: r.evaluatorCount, strengths: r.strengths,
    improvements: r.improvements, overallComments: r.overallComments, recommendations: r.recommendations, approvedAt: r.approvedAt,
    supersededAt: r.supersededAt, supersededReason: r.supersededReason,
  };
}

async function names(ids: string[]) {
  const users = await prisma.portalUser.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}

/** Evaluator workspace: the report, the framework, my ratings; others' ratings only after I submit. */
export async function evaluatorView(access: PortalAccess, projectId: string) {
  const e = await loadEvaluation(projectId);
  const roles = await zpersRoles(access);
  const mine = e.assignments.filter((a) => a.portalUserId === access.portalUserId && a.status !== 'REMOVED').sort((a, b) => b.round - a.round)[0] ?? null;
  if (!mine && !roles.admin && !roles.moderator) throw new ForbiddenError('You are not assigned to evaluate this project.');
  const report = await getExcellence(access, projectId);
  const config = configOf(e.framework);
  const seeOthers = roles.admin || roles.moderator || mine?.status === 'SUBMITTED';
  const who = await names(e.assignments.map((a) => a.portalUserId));
  const current = currentAssignments(e);
  return {
    report,
    framework: frameworkView(e),
    evaluation: { id: e.id, stage: e.stage, round: e.round, dueAt: e.dueAt, materialChangeAt: e.materialChangeAt, materialChangeAck: e.materialChangeAck },
    assignment: mine
      ? {
          id: mine.id, round: mine.round, status: mine.status, conflict: mine.conflict, conflictNote: mine.conflictNote, internalNotes: mine.internalNotes,
          dueAt: mine.dueAt, submittedAt: mine.submittedAt, lockVersion: mine.lockVersion, current: mine.round === e.round,
          ratings: mine.ratings.map((r) => ({ criterionKey: r.criterionKey, rating: r.rating, pending: r.pending, comment: r.comment, justification: r.justification, evidenceRefs: r.evidenceRefs })),
          problems: submissionProblems(config, mine.ratings),
          preview: computeScore(config, ratingsOf(mine)),
        }
      : null,
    others: seeOthers
      ? current.filter((a) => a.id !== mine?.id && a.status === 'SUBMITTED').map((a) => ({ name: who.get(a.portalUserId) ?? 'Evaluator', ratings: ratingsOf(a) }))
      : null,
    meetings: e.meetings.map((m) => meetingView(m, true)),
    verifications: e.verifications.map((v) => ({ id: v.id, subject: v.subject, label: v.label, status: v.status, note: v.note, createdAt: v.createdAt, by: who.get(v.verifiedById) ?? null })),
  };
}

function meetingView(m: EvaluationWithAll['meetings'][number], internal: boolean) {
  return {
    id: m.id, scheduledAt: m.scheduledAt, format: m.format, place: m.place, evaluatorIds: m.evaluatorIds, clubRepresentatives: m.clubRepresentatives,
    chairperson: m.chairperson, status: m.status, completedAt: m.completedAt, clubFeedback: m.clubFeedback, followUpRequirements: m.followUpRequirements,
    ...(internal ? { answers: m.answers, internalNotes: m.internalNotes, clarifications: m.clarifications, verificationStatus: m.verificationStatus, evidenceIds: m.evidenceIds } : {}),
  };
}

const STAGE_LABEL: Record<string, string> = {
  EVIDENCE_VERIFICATION: 'Evidence verification',
  DISCUSSION_SCHEDULED: 'Discussion scheduled',
  DISCUSSION_COMPLETED: 'Discussion completed',
  IN_PROGRESS: 'Evaluation in progress',
  PENDING_MODERATION: 'Pending moderation',
  PENDING_APPROVAL: 'Pending final approval',
  APPROVED: 'Approved',
  PUBLISHED: 'Published',
  ARCHIVED: 'Archived',
};
const REPORT_LABEL: Record<string, string> = {
  DRAFT: 'Draft',
  SUBMITTED: 'Final report submitted',
  UNDER_REVIEW: 'Under review',
  CLARIFICATION_REQUESTED: 'Clarification requested',
  RESUBMITTED: 'Resubmitted',
  ACCEPTED: 'Accepted for evaluation',
};

/** One overall stage for lists (the 16 stages of the specification), plus the parallel flags. */
export function pipelineStage(report: { status: string } | null, evaluation: { stage: string } | null, opts: { investigation?: boolean; followUpDue?: boolean } = {}) {
  let key = 'NOT_STARTED';
  let label = 'Not evaluated';
  if (report) {
    key = report.status;
    label = REPORT_LABEL[report.status];
  }
  if (evaluation && (report?.status === 'ACCEPTED' || !report)) {
    key = evaluation.stage;
    label = STAGE_LABEL[evaluation.stage];
  }
  return { key, label, underInvestigation: !!opts.investigation, followUpRequired: !!opts.followUpDue };
}

/** The national team's case page: everything, including every evaluator's ratings and history. */
export async function caseView(access: PortalAccess, projectId: string) {
  const roles = await zpersRoles(access);
  if (!roles.admin && !roles.moderator) throw new ForbiddenError('Only the national team and moderators can open the evaluation case.');
  const report = await getExcellence(access, projectId);
  const e = await prisma.projectEvaluation.findUnique({ where: { projectId } });
  const history = await prisma.projectEvent.findMany({ where: { projectId, type: { startsWith: 'ZPERS_' } }, orderBy: { createdAt: 'asc' } });
  const flags = roles.admin ? await prisma.complianceFlag.findMany({ where: { projectId }, orderBy: { createdAt: 'desc' } }) : [];
  const panel = roles.admin ? await listPanel(access) : [];
  const who = await names([...history.map((h) => h.actorId).filter((x): x is string => !!x)]);
  const base = {
    report,
    roles,
    panel,
    timeline: history.map((h) => ({ id: h.id, type: h.type.replace(/^ZPERS_/, ''), data: h.data, at: h.createdAt, by: h.actorId ? (who.get(h.actorId) ?? null) : null })),
    compliance: flags.map((f) => ({ id: f.id, category: f.category, description: f.description, serious: f.serious, status: f.status, createdAt: f.createdAt, resolution: f.resolution, resolvedAt: f.resolvedAt })),
    withheld: await isWithheld(projectId),
  };
  if (!e) return { ...base, evaluation: null };
  const full = await loadEvaluation(projectId);
  const { aggregates, score, submitted } = combinedScore(full);
  const people = await names([...full.assignments.map((a) => a.portalUserId), ...full.moderation.map((m) => m.resolvedById ?? '').filter(Boolean), ...full.results.map((r) => r.approvedById)]);
  return {
    ...base,
    framework: frameworkView(full),
    evaluation: {
      id: full.id, stage: full.stage, stageLabel: STAGE_LABEL[full.stage], round: full.round, dueAt: full.dueAt, lockVersion: full.lockVersion,
      materialChangeAt: full.materialChangeAt, materialChangeAck: full.materialChangeAck, publishedAt: full.publishedAt,
      assignments: full.assignments.map((a) => ({
        id: a.id, portalUserId: a.portalUserId, name: people.get(a.portalUserId) ?? 'Evaluator', round: a.round, status: a.status, conflict: a.conflict,
        conflictNote: a.conflictNote, dueAt: a.dueAt, submittedAt: a.submittedAt, removedReason: a.removedReason, internalNotes: a.internalNotes,
        overdue: !!a.dueAt && a.dueAt < new Date() && a.status !== 'SUBMITTED' && a.status !== 'REMOVED',
        // Independent scores stay hidden from other evaluators, but the national team sees them.
        ratings: a.ratings.map((r) => ({ criterionKey: r.criterionKey, rating: r.rating, pending: r.pending, comment: r.comment, justification: r.justification })),
        preview: computeScore(configOf(full.framework), ratingsOf(a)).finalScore,
      })),
      aggregates,
      provisional: { ...score, shortNoticeMarks: full.project.shortNoticeMarks, submitted, official: false },
      moderation: full.moderation.map((m) => ({ id: m.id, round: m.round, criterionKey: m.criterionKey, ratings: m.ratings, spread: m.spread, resolvedRating: m.resolvedRating, resolution: m.resolution, resolvedBy: m.resolvedById ? people.get(m.resolvedById) : null, resolvedAt: m.resolvedAt })),
      meetings: full.meetings.map((m) => meetingView(m, true)),
      verifications: full.verifications.map((v) => ({ id: v.id, subject: v.subject, label: v.label, status: v.status, note: v.note, createdAt: v.createdAt })),
      results: full.results.map((r) => ({ ...resultView(r), approvedBy: people.get(r.approvedById) ?? null })),
    },
  };
}

/** The club's result page: only once published, and never internal notes, finances or investigations. */
export async function clubResult(access: PortalAccess, projectId: string) {
  const viewer = await viewerFor(access, projectId);
  const e = await prisma.projectEvaluation.findUnique({ where: { projectId }, include: { framework: true, meetings: true } });
  const result = e?.currentResultId ? await prisma.evaluationResult.findUnique({ where: { id: e.currentResultId } }) : null;
  const published = e?.stage === 'PUBLISHED' && !!result;
  if (!published && viewer.level !== 'NATIONAL') {
    return { published: false, status: pipelineStage(await prisma.excellenceReport.findUnique({ where: { projectId } }), e) };
  }
  if (!result || !e) return { published: false, status: pipelineStage(null, e) };
  const p = viewer.project;
  const report = await getExcellence(access, projectId);
  const config = configOf(e.framework);
  return {
    published,
    status: pipelineStage({ status: 'ACCEPTED' }, e),
    project: report.project,
    framework: { version: e.framework.version, pillars: config.pillars.map((x) => ({ key: x.key, name: x.name, criteria: x.criteria.map((c) => ({ key: c.key, name: c.name, maxMarks: c.maxMarks })) })), classifications: config.classifications, scale: config.scale },
    result: { ...resultView(result as EvaluationWithAll['results'][number]), publishedAt: e.publishedAt },
    impacts: report.impacts.map((i) => ({ name: i.name, unit: i.unit, target: i.target, actual: i.actual, qualitativeResult: i.qualitativeResult, dataType: i.dataType, level: i.level, targetAchievement: i.targetAchievement, verification: i.verification })),
    volunteers: { stats: { ...report.prefill, ...report.stats }, metrics: report.metrics.volunteers },
    followUps: report.followUps,
    discussionFeedback: e.meetings.filter((m) => m.status === 'COMPLETED' && m.clubFeedback).map((m) => ({ date: m.scheduledAt, feedback: m.clubFeedback, followUpRequirements: m.followUpRequirements })),
    clubName: p.club?.name ?? null,
  };
}

/** Evaluators' own list. */
export async function myAssignments(access: PortalAccess) {
  const rows = await prisma.evaluatorAssignment.findMany({
    where: { portalUserId: access.portalUserId, status: { not: 'REMOVED' } },
    include: { evaluation: { include: { project: { select: { id: true, title: true, club: { select: { name: true } } } } } } },
    orderBy: [{ status: 'asc' }, { dueAt: 'asc' }],
  });
  const now = new Date();
  return rows
    .filter((a) => a.round === a.evaluation.round)
    .map((a) => ({
      id: a.id, projectId: a.evaluation.projectId, title: a.evaluation.project.title, club: organiserName(a.evaluation.project),
      status: a.status, conflict: a.conflict, dueAt: a.dueAt, stage: a.evaluation.stage, overdue: !!a.dueAt && a.dueAt < now && a.status !== 'SUBMITTED',
    }));
}

export { nationalAdminIds, isProjectLeader };
