import { randomUUID } from 'crypto';
import { ExcellenceReport, Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { env } from '../../config/env';
import { PortalAccess } from '../portalAccess';
import { displayStatus, endOf } from '../projectService';
import { attendanceCounts, attendanceRows } from '../participationService';
import { notifyProjectLeaders, isProjectReviewer, organiserName } from '../projectAccess';
import { notifyPortalUsers } from '../notificationService';
import * as storage from '../storageService';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { configOf, currentFramework, notifyAdmins, provinceOf, recordEvent, requireAdmin, toNum } from './common';
import { EVIDENCE_CATEGORIES, FrameworkConfig } from './defaultFramework';
import { ALL_QUESTIONS, isShown, NUMBER_FIELDS, SECTIONS } from './questions';
import { FinanceFields, financeMetrics, Groups, mediaMetrics, reachMetrics, socialMetrics, Stats, targetAchievement, volunteerMetrics } from './metrics';
import { ExcellenceProject, loadProject, Viewer, viewerFor } from './projectLoader';

// The Excellence report (ZPERS sections A to O), the proposal (B, C and objectives) and the
// report review workflow up to acceptance for evaluation.
//
// Report status: DRAFT -> SUBMITTED -> UNDER_REVIEW -> (CLARIFICATION_REQUESTED -> RESUBMITTED)
//                -> ACCEPTED (an evaluation is opened). The club edits only in DRAFT and while a
//                clarification is open. Every submission is kept as a frozen version.

const EDITABLE = ['DRAFT', 'CLARIFICATION_REQUESTED'] as const;
const DECLARATION_KEYS = ['accurate', 'impactSupported', 'financeComplete', 'policiesFollowed', 'authorised', 'acceptsVerification'] as const;
export const DECLARATION_TEXT: Record<(typeof DECLARATION_KEYS)[number], string> = {
  accurate: 'The information submitted is accurate.',
  impactSupported: 'Impact figures are supported by the evidence provided.',
  financeComplete: 'The financial information is complete and accurate.',
  policiesFollowed: 'The project followed ZeroPlastic’s policies.',
  authorised: 'The evidence is submitted with the right permissions (photos, names, documents).',
  acceptsVerification: 'The club accepts that this information may be verified.',
};
const PRIVATE_PREFIX = 'private:';

type Answers = Record<string, string>;

// ---------- reading ----------

function canEditReport(viewer: Viewer, report: ExcellenceReport | null, now: Date) {
  if (!viewer.leader) return false;
  if (displayStatus(viewer.project, now) !== 'COMPLETED') return false;
  return !report || (EDITABLE as readonly string[]).includes(report.status);
}

function proposalLocked(project: ExcellenceProject, proposal: { lockedAt: Date | null } | null) {
  return !!proposal?.lockedAt;
}

function evidenceView(e: { id: string; category: string; section: string | null; name: string; url: string; mimeType: string | null; sizeBytes: number | null; restricted: boolean; description: string | null; createdAt: Date }) {
  const isPrivate = e.url.startsWith(PRIVATE_PREFIX);
  return {
    id: e.id,
    category: e.category,
    categoryName: EVIDENCE_CATEGORIES[e.category]?.name ?? e.category,
    section: e.section,
    name: e.name,
    url: isPrivate ? null : e.url,
    downloadPath: isPrivate ? `/portal/excellence/evidence/${e.id}/download` : null,
    mimeType: e.mimeType,
    sizeBytes: e.sizeBytes,
    restricted: e.restricted,
    description: e.description,
    createdAt: e.createdAt,
  };
}

function objectiveView(o: Prisma.ProjectObjectiveGetPayload<{ include: { revisions: true } }>) {
  return {
    id: o.id,
    position: o.position,
    objective: o.objective,
    indicator: o.indicator,
    baseline: toNum(o.baseline),
    target: toNum(o.target),
    unit: o.unit,
    method: o.method,
    targetDate: o.targetDate,
    expectedOutcome: o.expectedOutcome,
    originalValues: o.originalValues,
    locked: !!o.lockedAt,
    addedAfterApproval: !o.originalValues && !!o.lockedAt,
    removed: !!o.removedAt,
    revisions: o.revisions
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .map((r) => ({ id: r.id, kind: r.kind, previous: r.previous, proposed: r.proposed, reason: r.reason, status: r.status, decisionNote: r.decisionNote, createdAt: r.createdAt, decidedAt: r.decidedAt })),
  };
}

function impactView(i: Prisma.ImpactMeasurementGetPayload<object>, verification: Map<string, string>) {
  const row = { direction: i.direction, baseline: toNum(i.baseline), target: toNum(i.target), actual: toNum(i.actual) };
  return {
    id: i.id,
    objectiveId: i.objectiveId,
    presetKey: i.presetKey,
    name: i.name,
    category: i.category,
    level: i.level,
    ...row,
    qualitativeResult: i.qualitativeResult,
    unit: i.unit,
    dataType: i.dataType,
    method: i.method,
    evidenceIds: i.evidenceIds,
    remarks: i.remarks,
    targetAchievement: targetAchievement(row),
    verification: verification.get(`impact:${i.id}`) ?? 'PENDING',
  };
}

/** Latest verification status per subject ("impact:<id>", "media:<id>", ...). */
export async function verificationMap(projectId: string): Promise<Map<string, string>> {
  const evaluation = await prisma.projectEvaluation.findUnique({ where: { projectId }, select: { id: true } });
  if (!evaluation) return new Map();
  const rows = await prisma.evidenceVerification.findMany({ where: { evaluationId: evaluation.id }, orderBy: { createdAt: 'asc' } });
  return new Map(rows.map((r) => [r.subject, r.status]));
}

function projectFacts(p: ExcellenceProject) {
  const district = p.club?.district ?? p.districts[0]?.district ?? null;
  return {
    id: p.id,
    title: p.title,
    description: p.description,
    status: p.status,
    isNational: p.isNational,
    club: p.club ? { id: p.club.id, name: p.club.name, type: p.club.type, university: p.club.university } : null,
    district,
    districts: p.districts.map((d) => d.district),
    province: provinceOf(district?.name),
    startAt: p.startAt,
    endAt: endOf(p),
    durationMinutes: p.durationMinutes,
    durationDays: p.startAt && p.durationMinutes ? Math.max(1, Math.ceil(p.durationMinutes / (24 * 60))) : null,
    locationName: p.locationName,
    format: p.format,
    sdgGoals: p.sdgGoals,
    category: p.category,
    subcategory: p.subcategory,
    reachLevel: p.reachLevel,
    partners: p.partners.map((x) => ({ id: x.id, partnerId: x.partnerId, name: x.name, contributionType: x.contributionType, contribution: x.contribution, contributionValue: x.contributionValue })),
    committee: p.committee.map((r) => ({ userId: r.userId, name: r.user.profile?.name ?? 'Volunteer', title: r.title })),
  };
}

export function completion(config: FrameworkConfig, data: {
  answers: Answers; stats: Stats; groups: Groups; finance: FinanceFields; notApplicable: Record<string, string>;
  project: { category: string | null; reachLevel: string | null }; objectives: number; impacts: Array<{ actual: number | null; qualitativeResult: string | null }>;
  evidenceCategories: Set<string>; declared: boolean;
}) {
  const sections = SECTIONS.map((s) => {
    const skipped = !!(s.canSkip && data.notApplicable[s.key]?.trim());
    const shown = s.questions.filter((q) => isShown(q, data.answers));
    const missing: string[] = [];
    let filled = 0;
    let total = 0;
    for (const q of shown) {
      total++;
      const done = !!(data.answers[q.key] ?? '').trim() || !!data.notApplicable[q.key]?.trim();
      if (done) filled++;
      else if (q.required && !skipped) missing.push(q.label);
    }
    const need = (ok: boolean, label: string) => {
      total++;
      if (ok) filled++;
      else if (!skipped) missing.push(label);
    };
    if (s.key === 'A') {
      need(!!data.project.category, 'Project category');
      need(!!data.project.reachLevel, 'Project scope');
    }
    if (s.key === 'B') need(data.objectives > 0, 'At least one objective with a target');
    if (s.key === 'D') need((data.groups.team ?? []).length > 0, 'The team contribution table');
    if (s.key === 'E' || s.key === 'G') {
      for (const [k, f] of Object.entries(NUMBER_FIELDS).filter(([, f]) => f.section === s.key)) {
        if (f.required) need(typeof data.stats[k] === 'number', f.label);
        else {
          total++;
          if (typeof data.stats[k] === 'number') filled++;
        }
      }
    }
    if (s.key === 'F') need(data.impacts.some((i) => i.actual !== null || !!i.qualitativeResult?.trim()), 'At least one result in the impact table');
    if (s.key === 'I') need(!!data.finance.zeroBudget || (data.groups.income ?? []).length + (data.groups.expenses ?? []).length > 0, 'Income and expenditure (or tick zero budget)');
    if (s.key === 'O') {
      const required = [...(config.evidenceRequirements['*'] ?? []), ...(data.project.category ? (config.evidenceRequirements[data.project.category] ?? []) : [])];
      for (const cat of [...new Set(required)]) {
        const waived = data.notApplicable[`EVIDENCE_${cat}`]?.trim();
        need(data.evidenceCategories.has(cat) || !!waived, `Evidence: ${EVIDENCE_CATEGORIES[cat]?.name ?? cat}`);
      }
      need(data.declared, 'The declaration');
    }
    if (skipped) {
      filled = total = Math.max(total, 1);
    }
    return { key: s.key, title: s.title, percent: total ? Math.round((filled / total) * 100) : 100, missing, skipped };
  });
  const totalPercent = Math.round(sections.reduce((s, x) => s + x.percent, 0) / sections.length);
  return { sections, percent: totalPercent, missing: sections.flatMap((s) => s.missing.map((m) => `${s.key}. ${m}`)) };
}

/** Everything the report form (or a reviewer) needs. */
export async function getExcellence(access: PortalAccess, projectId: string, now = new Date()) {
  const viewer = await viewerFor(access, projectId);
  return buildView(viewer, now);
}

async function buildView(viewer: Viewer, now = new Date()) {
  const { project } = viewer;
  const projectId = project.id;
  const [report, proposal, objectives, evidence, impacts, followUps, clarifications, evaluation, verification, framework] = await Promise.all([
    prisma.excellenceReport.findUnique({ where: { projectId }, include: { versions: { select: { id: true, version: true, createdAt: true, submittedById: true }, orderBy: { version: 'asc' } } } }),
    prisma.projectProposal.findUnique({ where: { projectId } }),
    prisma.projectObjective.findMany({ where: { projectId }, include: { revisions: true }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] }),
    prisma.evidenceFile.findMany({ where: { projectId, removedAt: null }, orderBy: { createdAt: 'asc' } }),
    prisma.impactMeasurement.findMany({ where: { projectId }, orderBy: [{ position: 'asc' }, { createdAt: 'asc' }] }),
    prisma.followUpCommitment.findMany({ where: { projectId }, orderBy: [{ dueDate: 'asc' }, { createdAt: 'asc' }] }),
    prisma.clarificationRequest.findMany({ where: { projectId }, orderBy: { createdAt: 'desc' } }),
    prisma.projectEvaluation.findUnique({ where: { projectId }, select: { id: true, stage: true, frameworkId: true, publishedAt: true, round: true } }),
    verificationMap(projectId),
    currentFramework(now),
  ]);
  const config = configOf(evaluation ? await prisma.evaluationFramework.findUniqueOrThrow({ where: { id: evaluation.frameworkId } }) : framework);
  const answers: Answers = { ...((proposal?.answers as Answers) ?? {}), ...((report?.answers as Answers) ?? {}) };
  const stats = (report?.volunteerStats as Stats) ?? {};
  const finance = (report?.finance as FinanceFields) ?? {};
  const groups = (report?.groups as Groups) ?? {};
  const notApplicable = (report?.notApplicable as Record<string, string>) ?? {};

  // Prefill from what the portal already knows (only where the club hasn't typed a value).
  const rows = await attendanceRows(project, now);
  const counts = attendanceCounts(rows);
  const prefill: Stats = {
    registeredVolunteers: counts.going,
    attendedVolunteers: counts.attended + counts.leftEarly,
    volunteerHours: counts.volunteerHours,
    committeeMembers: new Set(project.committee.map((c) => c.userId)).size || null,
  };
  const basic = await prisma.projectReport.findUnique({ where: { projectId } });
  const visibleEvidence = evidence.filter((e) => viewer.privileged || !e.restricted);
  const impactRows = impacts.map((i) => impactView(i, verification));
  const verifiedIds = new Set([...verification.entries()].filter(([, s]) => s === 'VERIFIED').map(([k]) => k));
  const comp = completion(config, {
    answers,
    stats,
    groups,
    finance,
    notApplicable,
    project: { category: project.category, reachLevel: project.reachLevel },
    objectives: objectives.filter((o) => !o.removedAt).length,
    impacts: impactRows,
    evidenceCategories: new Set(evidence.map((e) => e.category)),
    declared: !!report?.declaredAt,
  });
  const editable = canEditReport(viewer, report, now);
  const ended = displayStatus(project, now) === 'COMPLETED';
  return {
    viewLevel: viewer.level,
    project: projectFacts(project),
    projectEnded: ended,
    framework: { id: framework.id, categories: config.categories, indicators: config.indicators, evidenceRequirements: config.evidenceRequirements, followUpDays: config.followUpDays },
    report: report
      ? {
          id: report.id,
          status: report.status,
          round: report.round,
          lockVersion: report.lockVersion,
          submittedAt: report.submittedAt,
          acceptedAt: report.acceptedAt,
          declaration: report.declaration,
          declaredAt: report.declaredAt,
          declaredRole: report.declaredRole,
          versions: report.versions.map((v) => ({ id: v.id, version: v.version, createdAt: v.createdAt })),
        }
      : null,
    answers,
    stats,
    prefill,
    finance: viewer.privileged ? finance : { zeroBudget: finance.zeroBudget },
    groups: viewer.privileged ? groups : { ...groups, income: [], expenses: [], inKind: [], team: (groups.team ?? []).map((t) => ({ ...t, hours: null })) },
    notApplicable,
    basicReport: basic
      ? { status: basic.status, peopleReached: basic.peopleReached, photoUrls: basic.photoUrls, links: basic.links, highlights: basic.highlights, problems: basic.problems, spending: viewer.privileged ? basic.spending : null }
      : null,
    proposal: { locked: proposalLocked(project, proposal), lockedAt: proposal?.lockedAt ?? null, documents: proposal?.documents ?? [] },
    objectives: objectives.map(objectiveView),
    impacts: impactRows,
    evidence: visibleEvidence.map(evidenceView),
    followUps: followUps.map((f) => ({
      id: f.id, activity: f.activity, responsible: f.responsible, dueDate: f.dueDate, reviewDay: f.reviewDay, expectedResult: f.expectedResult,
      indicator: f.indicator, status: f.status, clubUpdate: f.clubUpdate, evidenceIds: f.evidenceIds, verification: f.verification,
      verificationNote: viewer.level === 'LEADER' && f.verification === 'PENDING' ? null : f.verificationNote, verifiedAt: f.verifiedAt,
      overdue: !!f.dueDate && f.dueDate < now && f.status !== 'COMPLETED',
    })),
    clarifications: clarifications.map((c) => ({
      id: c.id, fields: c.fields, message: c.message, evidenceRequested: c.evidenceRequested, dueAt: c.dueAt, status: c.status,
      response: c.response, respondedAt: c.respondedAt, createdAt: c.createdAt, overdue: c.status === 'OPEN' && !!c.dueAt && c.dueAt < now,
    })),
    metrics: {
      volunteers: volunteerMetrics({ ...prefill, ...stats }),
      reach: reachMetrics(stats),
      finance: viewer.privileged ? financeMetrics(finance, groups, stats, impactRows) : null,
      social: socialMetrics(groups.social ?? [], verifiedIds),
      media: mediaMetrics(groups.media ?? [], verifiedIds),
    },
    completion: comp,
    evaluation: evaluation ? { stage: evaluation.stage, published: !!evaluation.publishedAt } : null,
    permissions: {
      canEdit: editable,
      canSubmit: editable && comp.missing.every((m) => m === DECLARATION_MISSING),
      canEditProposal: viewer.leader && !proposalLocked(project, proposal) && (!report || (EDITABLE as readonly string[]).includes(report.status)),
      canEditObjectives: viewer.leader && (!report || (EDITABLE as readonly string[]).includes(report.status)),
      canReviewObjectives: viewer.level === 'NATIONAL' || (viewer.level === 'DISTRICT' && !viewer.leader && !viewer.project.isNational),
      canManage: viewer.roles.admin,
      canUpdateFollowUps: viewer.leader,
    },
  };
}

// ---------- the club: saving ----------

export interface SaveInput {
  lockVersion?: number;
  answers?: Answers;
  stats?: Stats;
  finance?: FinanceFields;
  groups?: Groups;
  notApplicable?: Record<string, string>;
  project?: { category?: string | null; subcategory?: string | null; reachLevel?: string | null };
}

function withIds<T extends { id?: string }>(rows: T[] | undefined): Array<T & { id: string }> | undefined {
  return rows?.map((r) => ({ ...r, id: r.id && /^[0-9a-f-]{36}$/i.test(r.id) ? r.id : randomUUID() }));
}

async function ensureReport(tx: Prisma.TransactionClient, projectId: string, portalUserId: string) {
  const existing = await tx.excellenceReport.findUnique({ where: { projectId } });
  if (existing) return existing;
  return tx.excellenceReport.create({ data: { projectId, createdById: portalUserId } });
}

function requireEditable(viewer: Viewer, report: ExcellenceReport | null, now: Date) {
  if (!viewer.leader) throw new ForbiddenError('Only the project’s leaders can fill in the Excellence report.');
  if (displayStatus(viewer.project, now) !== 'COMPLETED') throw new ConflictError('The Excellence report opens once the project has ended.');
  if (report && !(EDITABLE as readonly string[]).includes(report.status)) {
    throw new ConflictError('This report is with the national team. You can change it if they ask for clarification.');
  }
}

/** Saves part of the report (any sections). Proposal answers (B, C) go to the proposal while it isn't locked. */
export async function saveReport(access: PortalAccess, projectId: string, input: SaveInput, now = new Date()) {
  const viewer = await viewerFor(access, projectId);
  const current = await prisma.excellenceReport.findUnique({ where: { projectId } });
  requireEditable(viewer, current, now);
  if (current && input.lockVersion !== undefined && input.lockVersion !== current.lockVersion) {
    throw new ConflictError('Someone else saved this report since you opened it. Reload to see their changes.');
  }
  const framework = configOf(await currentFramework(now));
  const proposal = await prisma.projectProposal.findUnique({ where: { projectId } });
  const reportAnswers: Answers = {};
  const proposalAnswers: Answers = {};
  for (const [key, value] of Object.entries(input.answers ?? {})) {
    const q = ALL_QUESTIONS.get(key);
    if (!q) throw new BadRequestError(`Unknown question: ${key}.`);
    if (q.type === 'choice' && value && !q.options!.includes(value)) throw new BadRequestError(`${q.label}: pick one of ${q.options!.join(', ')}.`);
    if (q.type === 'yesno' && value && !['Yes', 'No'].includes(value)) throw new BadRequestError(`${q.label}: answer Yes or No.`);
    if (q.stage === 'proposal') {
      if (proposal?.lockedAt) throw new ConflictError('The proposal was approved with the project and can’t be changed.');
      proposalAnswers[key] = value;
    } else reportAnswers[key] = value;
  }
  if (input.stats) {
    for (const [k, v] of Object.entries(input.stats)) {
      const f = NUMBER_FIELDS[k];
      if (!f) throw new BadRequestError(`Unknown number: ${k}.`);
      if (v !== null && v !== undefined && (!(typeof v === 'number') || v < 0 || (!f.decimal && !Number.isInteger(v)))) {
        throw new BadRequestError(`${f.label}: enter ${f.decimal ? 'a number' : 'a whole number'} of 0 or more.`);
      }
    }
  }
  if (input.project?.category && !framework.categories.some((c) => c.key === input.project!.category)) throw new BadRequestError('Unknown project category.');

  const groups = input.groups
    ? Object.fromEntries(Object.entries(input.groups).map(([k, rows]) => [k, withIds(rows as Array<{ id?: string }>)]))
    : undefined;

  await prisma.$transaction(async (tx) => {
    const report = await ensureReport(tx, projectId, access.portalUserId);
    const data: Prisma.ExcellenceReportUpdateInput = { lockVersion: { increment: 1 } };
    if (Object.keys(reportAnswers).length) data.answers = { ...(report.answers as Answers), ...reportAnswers };
    if (input.stats) data.volunteerStats = { ...(report.volunteerStats as Stats), ...input.stats } as Prisma.InputJsonValue;
    if (input.finance) data.finance = { ...(report.finance as FinanceFields), ...input.finance } as Prisma.InputJsonValue;
    if (groups) data.groups = { ...(report.groups as Groups), ...groups } as Prisma.InputJsonValue;
    if (input.notApplicable) {
      const merged = { ...(report.notApplicable as Record<string, string>), ...input.notApplicable };
      for (const k of Object.keys(merged)) if (!merged[k]?.trim()) delete merged[k];
      data.notApplicable = merged;
    }
    const updated = await tx.excellenceReport.updateMany({ where: { id: report.id, lockVersion: report.lockVersion }, data: data as Prisma.ExcellenceReportUpdateManyMutationInput });
    if (!updated.count) throw new ConflictError('Someone else saved this report at the same moment. Reload and try again.');
    if (Object.keys(proposalAnswers).length) {
      await tx.projectProposal.upsert({
        where: { projectId },
        create: { projectId, answers: proposalAnswers, updatedById: access.portalUserId },
        update: { answers: { ...((proposal?.answers as Answers) ?? {}), ...proposalAnswers }, updatedById: access.portalUserId },
      });
    }
    if (input.project) {
      const p: Prisma.ProjectUpdateInput = {};
      if (input.project.category !== undefined) p.category = input.project.category;
      if (input.project.subcategory !== undefined) p.subcategory = input.project.subcategory;
      if (input.project.reachLevel !== undefined) p.reachLevel = input.project.reachLevel as Prisma.ProjectUpdateInput['reachLevel'];
      await tx.project.update({ where: { id: projectId }, data: p });
    }
  });
  return getExcellence(access, projectId, now);
}

// ---------- proposal (before or with the project) ----------

/** Proposal answers (B, C) and planning documents, editable until the project is approved. */
export async function saveProposal(access: PortalAccess, projectId: string, input: { answers?: Answers; documents?: Array<{ evidenceId: string }>; category?: string | null; subcategory?: string | null; reachLevel?: string | null }) {
  const viewer = await viewerFor(access, projectId);
  if (!viewer.leader) throw new ForbiddenError('Only the project’s leaders can change the proposal.');
  const proposal = await prisma.projectProposal.findUnique({ where: { projectId } });
  if (proposal?.lockedAt) throw new ConflictError('The proposal was approved with the project and can’t be changed.');
  const report = await prisma.excellenceReport.findUnique({ where: { projectId } });
  if (report && !(EDITABLE as readonly string[]).includes(report.status)) throw new ConflictError('The Excellence report has been submitted.');
  for (const key of Object.keys(input.answers ?? {})) {
    if (ALL_QUESTIONS.get(key)?.stage !== 'proposal') throw new BadRequestError(`${key} is not a proposal question.`);
  }
  const framework = configOf(await currentFramework());
  if (input.category && !framework.categories.some((c) => c.key === input.category)) throw new BadRequestError('Unknown project category.');
  await prisma.$transaction(async (tx) => {
    await tx.projectProposal.upsert({
      where: { projectId },
      create: { projectId, answers: input.answers ?? {}, documents: input.documents ?? [], updatedById: access.portalUserId },
      update: {
        ...(input.answers ? { answers: { ...((proposal?.answers as Answers) ?? {}), ...input.answers } } : {}),
        ...(input.documents ? { documents: input.documents } : {}),
        updatedById: access.portalUserId,
      },
    });
    const p: Prisma.ProjectUpdateInput = {};
    if (input.category !== undefined) p.category = input.category;
    if (input.subcategory !== undefined) p.subcategory = input.subcategory;
    if (input.reachLevel !== undefined) p.reachLevel = input.reachLevel as Prisma.ProjectUpdateInput['reachLevel'];
    if (Object.keys(p).length) await tx.project.update({ where: { id: projectId }, data: p });
  });
  return getExcellence(access, projectId);
}

/**
 * Called inside the District Director's project approval: the proposal and objectives become the
 * approved originals. From now on objectives change only through recorded, approved revisions.
 */
export async function lockProposal(tx: Prisma.TransactionClient, projectId: string, now: Date) {
  await tx.projectProposal.updateMany({ where: { projectId, lockedAt: null }, data: { lockedAt: now } });
  const objectives = await tx.projectObjective.findMany({ where: { projectId, lockedAt: null, removedAt: null } });
  for (const o of objectives) {
    await tx.projectObjective.update({ where: { id: o.id }, data: { lockedAt: now, originalValues: objectiveValues(o) as Prisma.InputJsonValue } });
  }
}

// ---------- objectives ----------

export interface ObjectiveInput {
  objective: string;
  indicator?: string | null;
  baseline?: number | null;
  target?: number | null;
  unit?: string | null;
  method?: string | null;
  targetDate?: Date | null;
  expectedOutcome?: string | null;
  position?: number;
}

function objectiveValues(o: { objective: string; indicator: string | null; baseline: Prisma.Decimal | null; target: Prisma.Decimal | null; unit: string | null; method: string | null; targetDate: Date | null; expectedOutcome: string | null }) {
  return {
    objective: o.objective,
    indicator: o.indicator,
    baseline: toNum(o.baseline),
    target: toNum(o.target),
    unit: o.unit,
    method: o.method,
    targetDate: o.targetDate ? o.targetDate.toISOString() : null,
    expectedOutcome: o.expectedOutcome,
  };
}

async function objectiveContext(access: PortalAccess, projectId: string) {
  const viewer = await viewerFor(access, projectId);
  if (!viewer.leader) throw new ForbiddenError('Only the project’s leaders can change objectives.');
  const report = await prisma.excellenceReport.findUnique({ where: { projectId } });
  if (report && !(EDITABLE as readonly string[]).includes(report.status)) throw new ConflictError('The Excellence report has been submitted.');
  // Approved projects (or ones already locked) need a recorded revision for any change.
  const locked = !!viewer.project.approvedAt || (await prisma.projectObjective.count({ where: { projectId, lockedAt: { not: null } } })) > 0;
  return { viewer, locked };
}

async function notifyRevision(viewer: Viewer, title: string) {
  const p = viewer.project;
  const link = `/excellence/report/?projectId=${p.id}&section=B`;
  const body = `${p.title} · ${organiserName(p)}. Approve or reject the change to its approved targets.`;
  // A national project's targets are approved by the national team only.
  const districtIds = p.club ? [p.club.districtId] : [];
  const roles = await prisma.portalRole.findMany({ where: { scope: 'DISTRICT', scopeId: { in: districtIds } }, select: { portalUserId: true } });
  await notifyPortalUsers(roles.map((r) => r.portalUserId), 'EXCELLENCE_TARGET_CHANGE', { title, body, link });
  await notifyAdmins('EXCELLENCE_TARGET_CHANGE', { title, body, link });
}

export async function addObjective(access: PortalAccess, projectId: string, input: ObjectiveInput & { reason?: string }) {
  const { viewer, locked } = await objectiveContext(access, projectId);
  if (locked && !input.reason?.trim()) throw new BadRequestError('Give a reason: the project is approved, so new targets need approval.');
  const count = await prisma.projectObjective.count({ where: { projectId } });
  await prisma.$transaction(async (tx) => {
    const o = await tx.projectObjective.create({
      data: {
        projectId, objective: input.objective, indicator: input.indicator ?? null, baseline: input.baseline ?? null, target: input.target ?? null,
        unit: input.unit ?? null, method: input.method ?? null, targetDate: input.targetDate ?? null, expectedOutcome: input.expectedOutcome ?? null,
        position: input.position ?? count, createdById: access.portalUserId,
        // Added after approval: hidden from scoring as an "original" target until the revision is approved.
        ...(locked ? { removedAt: new Date() } : {}),
      },
    });
    if (locked) {
      await tx.objectiveRevision.create({ data: { objectiveId: o.id, kind: 'ADD', proposed: objectiveValues(o) as Prisma.InputJsonValue, reason: input.reason!, requestedById: access.portalUserId } });
      await recordEvent(tx, projectId, access.portalUserId, 'TARGET_CHANGE_REQUESTED', { objectiveId: o.id, kind: 'ADD', reason: input.reason });
    }
  });
  if (locked) await notifyRevision(viewer, 'New target waiting for approval');
  return getExcellence(access, projectId);
}

export async function updateObjective(access: PortalAccess, objectiveId: string, input: Partial<ObjectiveInput> & { reason?: string }) {
  const existing = await prisma.projectObjective.findUnique({ where: { id: objectiveId } });
  if (!existing) throw new NotFoundError('Objective not found.');
  const { viewer, locked } = await objectiveContext(access, existing.projectId);
  if (existing.removedAt && !locked) throw new ConflictError('This objective was removed.');
  const next = { ...objectiveValues(existing), ...input, targetDate: input.targetDate !== undefined ? (input.targetDate ? new Date(input.targetDate).toISOString() : null) : objectiveValues(existing).targetDate };
  delete (next as { reason?: string }).reason;
  delete (next as { position?: number }).position;
  if (!locked) {
    await prisma.projectObjective.update({
      where: { id: objectiveId },
      data: {
        objective: next.objective, indicator: next.indicator, baseline: next.baseline, target: next.target, unit: next.unit, method: next.method,
        targetDate: next.targetDate ? new Date(next.targetDate) : null, expectedOutcome: next.expectedOutcome, ...(input.position !== undefined ? { position: input.position } : {}),
      },
    });
    return getExcellence(access, existing.projectId);
  }
  if (!input.reason?.trim()) throw new BadRequestError('Give a reason: approved targets can only change with a recorded reason.');
  if (await prisma.objectiveRevision.count({ where: { objectiveId, status: 'PENDING' } })) throw new ConflictError('A change to this objective is already waiting for approval.');
  await prisma.$transaction(async (tx) => {
    await tx.objectiveRevision.create({ data: { objectiveId, kind: 'UPDATE', previous: objectiveValues(existing), proposed: next as Prisma.InputJsonValue, reason: input.reason!, requestedById: access.portalUserId } });
    await recordEvent(tx, existing.projectId, access.portalUserId, 'TARGET_CHANGE_REQUESTED', { objectiveId, kind: 'UPDATE', reason: input.reason });
  });
  await notifyRevision(viewer, 'Target change waiting for approval');
  return getExcellence(access, existing.projectId);
}

export async function removeObjective(access: PortalAccess, objectiveId: string, reason?: string) {
  const existing = await prisma.projectObjective.findUnique({ where: { id: objectiveId } });
  if (!existing) throw new NotFoundError('Objective not found.');
  const { viewer, locked } = await objectiveContext(access, existing.projectId);
  if (!locked) {
    await prisma.$transaction([
      prisma.impactMeasurement.updateMany({ where: { objectiveId }, data: { objectiveId: null } }),
      prisma.projectObjective.delete({ where: { id: objectiveId } }),
    ]);
    return getExcellence(access, existing.projectId);
  }
  if (!reason?.trim()) throw new BadRequestError('Give a reason: approved targets can only be removed with a recorded reason.');
  await prisma.$transaction(async (tx) => {
    await tx.objectiveRevision.create({ data: { objectiveId, kind: 'REMOVE', previous: objectiveValues(existing), reason, requestedById: access.portalUserId } });
    await recordEvent(tx, existing.projectId, access.portalUserId, 'TARGET_CHANGE_REQUESTED', { objectiveId, kind: 'REMOVE', reason });
  });
  await notifyRevision(viewer, 'Target removal waiting for approval');
  return getExcellence(access, existing.projectId);
}

/** The District Director or national team decides on a target change. Originals are never overwritten. */
export async function decideRevision(access: PortalAccess, revisionId: string, approve: boolean, note?: string) {
  const rev = await prisma.objectiveRevision.findUnique({ where: { id: revisionId }, include: { objective: true } });
  if (!rev) throw new NotFoundError('Change not found.');
  const project = await loadProject(rev.objective.projectId);
  if (!(access.national || (isProjectReviewer(access, project) && !access.clubIds.includes(project.clubId ?? '')))) {
    throw new ForbiddenError('Only the District Director or the national team can approve target changes.');
  }
  if (rev.status !== 'PENDING') throw new ConflictError('This change has already been decided.');
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await tx.objectiveRevision.update({ where: { id: revisionId }, data: { status: approve ? 'APPROVED' : 'REJECTED', decidedById: access.portalUserId, decidedAt: now, decisionNote: note ?? null } });
    if (approve) {
      const v = (rev.proposed ?? {}) as ReturnType<typeof objectiveValues>;
      if (rev.kind === 'REMOVE') await tx.projectObjective.update({ where: { id: rev.objectiveId }, data: { removedAt: now } });
      else {
        await tx.projectObjective.update({
          where: { id: rev.objectiveId },
          data: {
            objective: v.objective, indicator: v.indicator, baseline: v.baseline, target: v.target, unit: v.unit, method: v.method,
            targetDate: v.targetDate ? new Date(v.targetDate) : null, expectedOutcome: v.expectedOutcome, removedAt: null, lockedAt: rev.objective.lockedAt ?? now,
          },
        });
      }
    }
    await recordEvent(tx, project.id, access.portalUserId, approve ? 'TARGET_CHANGE_APPROVED' : 'TARGET_CHANGE_REJECTED', { objectiveId: rev.objectiveId, kind: rev.kind, note });
  });
  await notifyProjectLeaders(project, 'EXCELLENCE_UPDATE', {
    title: approve ? 'Target change approved' : 'Target change not approved',
    body: `${project.title}${note ? `: ${note}` : ''}`,
    link: `/excellence/report/?projectId=${project.id}&section=B`,
  });
  return { id: revisionId, status: approve ? 'APPROVED' : 'REJECTED' };
}

// ---------- impact table ----------

export interface ImpactInput {
  id?: string;
  objectiveId?: string | null;
  presetKey?: string | null;
  name: string;
  category: string;
  level: string;
  baseline?: number | null;
  target?: number | null;
  actual?: number | null;
  qualitativeResult?: string | null;
  unit?: string | null;
  direction: string;
  dataType: string;
  method?: string | null;
  evidenceIds?: string[];
  remarks?: string | null;
}

/** Replaces the impact table. Row ids are kept so verifications stay attached. */
export async function saveImpacts(access: PortalAccess, projectId: string, rows: ImpactInput[], now = new Date()) {
  const viewer = await viewerFor(access, projectId);
  const report = await prisma.excellenceReport.findUnique({ where: { projectId } });
  requireEditable(viewer, report, now);
  const objectiveIds = new Set((await prisma.projectObjective.findMany({ where: { projectId }, select: { id: true } })).map((o) => o.id));
  const evidenceIds = new Set((await prisma.evidenceFile.findMany({ where: { projectId, removedAt: null }, select: { id: true } })).map((e) => e.id));
  for (const r of rows) {
    if (r.objectiveId && !objectiveIds.has(r.objectiveId)) throw new BadRequestError('An impact row points at an objective of another project.');
    if ((r.evidenceIds ?? []).some((id) => !evidenceIds.has(id))) throw new BadRequestError('An impact row points at evidence that isn’t on this project.');
    if (r.direction === 'QUALITATIVE' && r.actual !== null && r.actual !== undefined && !r.unit) {
      // Allowed, but a number needs a unit so nothing incompatible is ever added together.
    }
    if (r.actual !== null && r.actual !== undefined && !r.unit?.trim() && r.direction !== 'QUALITATIVE') throw new BadRequestError(`${r.name}: add the measurement unit.`);
  }
  const existing = await prisma.impactMeasurement.findMany({ where: { projectId }, select: { id: true } });
  const keep = new Set(rows.map((r) => r.id).filter(Boolean));
  await prisma.$transaction(async (tx) => {
    await ensureReport(tx, projectId, access.portalUserId);
    await tx.impactMeasurement.deleteMany({ where: { projectId, id: { in: existing.map((e) => e.id).filter((id) => !keep.has(id)) } } });
    for (const [i, r] of rows.entries()) {
      const data = {
        objectiveId: r.objectiveId ?? null, presetKey: r.presetKey ?? null, name: r.name, category: r.category, level: r.level,
        baseline: r.baseline ?? null, target: r.target ?? null, actual: r.actual ?? null, qualitativeResult: r.qualitativeResult ?? null,
        unit: r.unit?.trim() || null, direction: r.direction, dataType: r.dataType, method: r.method ?? null, evidenceIds: r.evidenceIds ?? [],
        remarks: r.remarks ?? null, position: i,
      };
      if (r.id && existing.some((e) => e.id === r.id)) await tx.impactMeasurement.update({ where: { id: r.id }, data });
      else await tx.impactMeasurement.create({ data: { ...data, projectId } });
    }
    await tx.excellenceReport.update({ where: { projectId }, data: { lockVersion: { increment: 1 } } });
  });
  return getExcellence(access, projectId, now);
}

// ---------- evidence ----------

export interface EvidenceInput {
  category: string;
  section?: string | null;
  name: string;
  /** From /portal/media/upload: a public URL, or "private:<key>" for restricted files. */
  url: string;
  mimeType?: string | null;
  sizeBytes?: number | null;
  description?: string | null;
}

/** Evidence can be added while the report is editable, and any time to answer a follow-up. */
export async function addEvidence(access: PortalAccess, projectId: string, input: EvidenceInput) {
  const viewer = await viewerFor(access, projectId);
  if (!viewer.leader) throw new ForbiddenError('Only the project’s leaders can add evidence.');
  if (!EVIDENCE_CATEGORIES[input.category]) throw new BadRequestError('Unknown evidence category.');
  const isPrivate = input.url.startsWith(PRIVATE_PREFIX);
  const publicBase = env.storage.publicUrl.replace(/\/+$/, '');
  if (isPrivate) {
    if (!/^private:excellence-private\/[0-9a-f-]{36}\.\w+$/i.test(input.url)) throw new BadRequestError('Upload restricted files through the portal.');
  } else if (!(input.url.startsWith(`${publicBase}/`) || /^https:\/\//i.test(input.url))) {
    throw new BadRequestError('Evidence must be an uploaded file or an https link.');
  }
  const restricted = isPrivate || !!EVIDENCE_CATEGORIES[input.category].restricted;
  const row = await prisma.$transaction(async (tx) => {
    const e = await tx.evidenceFile.create({
      data: {
        projectId, category: input.category, section: input.section ?? null, name: input.name.slice(0, 200), url: input.url,
        mimeType: input.mimeType ?? null, sizeBytes: input.sizeBytes ?? null, restricted, description: input.description ?? null, uploadedById: access.portalUserId,
      },
    });
    await recordEvent(tx, projectId, access.portalUserId, 'EVIDENCE_ADDED', { evidenceId: e.id, category: e.category, name: e.name });
    return e;
  });
  return evidenceView(row);
}

export async function removeEvidence(access: PortalAccess, evidenceId: string, now = new Date()) {
  const e = await prisma.evidenceFile.findUnique({ where: { id: evidenceId } });
  if (!e || e.removedAt) throw new NotFoundError('Evidence not found.');
  const viewer = await viewerFor(access, e.projectId);
  const report = await prisma.excellenceReport.findUnique({ where: { projectId: e.projectId } });
  requireEditable(viewer, report, now);
  // Kept (not deleted) so earlier report versions still point at it.
  await prisma.$transaction(async (tx) => {
    await tx.evidenceFile.update({ where: { id: evidenceId }, data: { removedAt: now } });
    await recordEvent(tx, e.projectId, access.portalUserId, 'EVIDENCE_REMOVED', { evidenceId, name: e.name });
  });
  return { id: evidenceId, removed: true };
}

/** A short-lived link to a restricted file, after checking who is asking. */
export async function evidenceDownload(access: PortalAccess, evidenceId: string) {
  const e = await prisma.evidenceFile.findUnique({ where: { id: evidenceId } });
  if (!e) throw new NotFoundError('Evidence not found.');
  const viewer = await viewerFor(access, e.projectId);
  if (e.restricted && !viewer.privileged) throw new ForbiddenError('This file is restricted.');
  if (!e.url.startsWith(PRIVATE_PREFIX)) return { url: e.url };
  return { url: await storage.privateDownloadUrl(e.url.slice(PRIVATE_PREFIX.length), e.name) };
}

// ---------- follow-up commitments (section H) ----------

export interface FollowUpInput {
  activity: string;
  responsible?: string | null;
  dueDate?: Date | null;
  reviewDay?: number | null;
  expectedResult?: string | null;
  indicator?: string | null;
  status?: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'NOT_COMPLETED';
  clubUpdate?: string | null;
  evidenceIds?: string[];
}

export async function addFollowUp(access: PortalAccess, projectId: string, input: FollowUpInput) {
  const viewer = await viewerFor(access, projectId);
  if (!viewer.leader) throw new ForbiddenError('Only the project’s leaders can add follow-up commitments.');
  const end = endOf(viewer.project);
  const dueDate = input.dueDate ?? (input.reviewDay && end ? new Date(end.getTime() + input.reviewDay * 24 * 60 * 60 * 1000) : null);
  const f = await prisma.$transaction(async (tx) => {
    const row = await tx.followUpCommitment.create({
      data: {
        projectId, activity: input.activity, responsible: input.responsible ?? null, dueDate, reviewDay: input.reviewDay ?? null,
        expectedResult: input.expectedResult ?? null, indicator: input.indicator ?? null, status: input.status ?? 'PLANNED',
        evidenceIds: input.evidenceIds ?? [], createdById: access.portalUserId,
      },
    });
    await recordEvent(tx, projectId, access.portalUserId, 'FOLLOW_UP_ADDED', { followUpId: row.id, activity: row.activity });
    return row;
  });
  return { id: f.id };
}

/** Club updates progress any time; the plan itself (activity, date) only while the report is editable. */
export async function updateFollowUp(access: PortalAccess, followUpId: string, input: Partial<FollowUpInput>, now = new Date()) {
  const f = await prisma.followUpCommitment.findUnique({ where: { id: followUpId } });
  if (!f) throw new NotFoundError('Follow-up not found.');
  const viewer = await viewerFor(access, f.projectId);
  if (!viewer.leader) throw new ForbiddenError('Only the project’s leaders can update follow-ups.');
  const report = await prisma.excellenceReport.findUnique({ where: { projectId: f.projectId } });
  const planEditable = !report || (EDITABLE as readonly string[]).includes(report.status);
  const planFields = ['activity', 'responsible', 'dueDate', 'reviewDay', 'expectedResult', 'indicator'] as const;
  if (!planEditable && planFields.some((k) => input[k] !== undefined)) throw new ConflictError('The follow-up plan is fixed once the report is submitted; update its progress instead.');
  const evidence = new Set((await prisma.evidenceFile.findMany({ where: { projectId: f.projectId, removedAt: null }, select: { id: true } })).map((e) => e.id));
  if ((input.evidenceIds ?? []).some((id) => !evidence.has(id))) throw new BadRequestError('Evidence must be on this project.');
  await prisma.$transaction(async (tx) => {
    await tx.followUpCommitment.update({
      where: { id: followUpId },
      data: {
        ...Object.fromEntries(planFields.filter((k) => input[k] !== undefined).map((k) => [k, input[k]])),
        ...(input.status ? { status: input.status } : {}),
        ...(input.clubUpdate !== undefined ? { clubUpdate: input.clubUpdate } : {}),
        ...(input.evidenceIds ? { evidenceIds: input.evidenceIds } : {}),
        // A new update from the club needs checking again.
        ...(input.status || input.clubUpdate !== undefined ? { verification: 'PENDING' } : {}),
      },
    });
    await recordEvent(tx, f.projectId, access.portalUserId, 'FOLLOW_UP_UPDATED', { followUpId, status: input.status, at: now.toISOString() });
  });
  if (!planEditable && (input.status || input.clubUpdate)) {
    await notifyAdmins('EXCELLENCE_FOLLOW_UP', {
      title: 'Follow-up updated',
      body: `${viewer.project.title}: “${f.activity}” is now ${input.status ?? f.status}.`,
      link: `/excellence/review/?projectId=${f.projectId}&tab=followups`,
    });
  }
  return { id: followUpId };
}

export async function removeFollowUp(access: PortalAccess, followUpId: string, now = new Date()) {
  const f = await prisma.followUpCommitment.findUnique({ where: { id: followUpId } });
  if (!f) throw new NotFoundError('Follow-up not found.');
  const viewer = await viewerFor(access, f.projectId);
  const report = await prisma.excellenceReport.findUnique({ where: { projectId: f.projectId } });
  requireEditable(viewer, report, now);
  await prisma.followUpCommitment.delete({ where: { id: followUpId } });
  return { id: followUpId, removed: true };
}

/** National team checks a follow-up (planned vs verified long-term results). */
export async function verifyFollowUp(access: PortalAccess, followUpId: string, input: { verification: 'VERIFIED' | 'PARTIALLY_VERIFIED' | 'NOT_VERIFIED'; note?: string | null }) {
  await requireAdmin(access);
  const f = await prisma.followUpCommitment.findUnique({ where: { id: followUpId } });
  if (!f) throw new NotFoundError('Follow-up not found.');
  await prisma.$transaction(async (tx) => {
    await tx.followUpCommitment.update({ where: { id: followUpId }, data: { verification: input.verification, verificationNote: input.note ?? null, verifiedById: access.portalUserId, verifiedAt: new Date() } });
    await recordEvent(tx, f.projectId, access.portalUserId, 'FOLLOW_UP_VERIFIED', { followUpId, verification: input.verification });
  });
  return { id: followUpId, verification: input.verification };
}

// ---------- submission and review ----------

async function snapshot(projectId: string) {
  const [report, proposal, objectives, impacts, evidence, followUps, project] = await Promise.all([
    prisma.excellenceReport.findUniqueOrThrow({ where: { projectId } }),
    prisma.projectProposal.findUnique({ where: { projectId } }),
    prisma.projectObjective.findMany({ where: { projectId }, orderBy: { position: 'asc' } }),
    prisma.impactMeasurement.findMany({ where: { projectId }, orderBy: { position: 'asc' } }),
    prisma.evidenceFile.findMany({ where: { projectId, removedAt: null } }),
    prisma.followUpCommitment.findMany({ where: { projectId } }),
    prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { title: true, category: true, subcategory: true, reachLevel: true } }),
  ]);
  return JSON.parse(JSON.stringify({
    project,
    proposal: proposal?.answers ?? {},
    objectives: objectives.map((o) => ({ id: o.id, ...objectiveValues(o), removed: !!o.removedAt })),
    answers: report.answers,
    stats: report.volunteerStats,
    finance: report.finance,
    groups: report.groups,
    notApplicable: report.notApplicable,
    impacts: impacts.map((i) => ({ id: i.id, name: i.name, unit: i.unit, baseline: toNum(i.baseline), target: toNum(i.target), actual: toNum(i.actual), qualitativeResult: i.qualitativeResult, dataType: i.dataType, level: i.level, direction: i.direction })),
    evidence: evidence.map((e) => ({ id: e.id, category: e.category, name: e.name })),
    followUps: followUps.map((f) => ({ id: f.id, activity: f.activity, dueDate: f.dueDate, status: f.status })),
    declaration: report.declaration,
  }));
}

/** Numbers that matter for scoring: a change to these after scoring has begun flags the evaluation. */
function materialPart(s: Record<string, unknown> | null) {
  if (!s) return null;
  return JSON.stringify({ stats: s.stats, finance: s.finance, impacts: s.impacts, income: (s.groups as Groups)?.income, expenses: (s.groups as Groups)?.expenses, objectives: s.objectives });
}

const DECLARATION_MISSING = 'O. The declaration';

export async function submitReport(access: PortalAccess, projectId: string, input: { declaration: Record<string, boolean>; clarificationResponse?: string | null; lockVersion?: number }, now = new Date()) {
  const viewer = await viewerFor(access, projectId);
  const report = await prisma.excellenceReport.findUnique({ where: { projectId } });
  if (!report) throw new BadRequestError('Save the report before you submit it.');
  requireEditable(viewer, report, now);
  if (input.lockVersion !== undefined && input.lockVersion !== report.lockVersion) throw new ConflictError('Someone else saved this report since you opened it. Reload first.');
  for (const k of DECLARATION_KEYS) if (input.declaration?.[k] !== true) throw new BadRequestError('Confirm every statement in the declaration.');
  const openClarifications = await prisma.clarificationRequest.findMany({ where: { projectId, status: 'OPEN' } });
  if (report.status === 'CLARIFICATION_REQUESTED' && openClarifications.length && !input.clarificationResponse?.trim()) {
    throw new BadRequestError('Explain what you changed in answer to the clarification request.');
  }
  // The declaration comes with this request, so it is the one item allowed to be missing here.
  const view = await getExcellence(access, projectId, now);
  const missing = view.completion.missing.filter((m) => m !== DECLARATION_MISSING);
  if (missing.length) {
    throw new BadRequestError(`Fill in: ${missing.slice(0, 8).join('; ')}${missing.length > 8 ? '…' : ''}`);
  }
  await prisma.excellenceReport.update({ where: { id: report.id }, data: { declaration: input.declaration, declaredAt: now, declaredById: access.portalUserId } });
  const roleTitle = await prisma.portalRole.findFirst({ where: { portalUserId: access.portalUserId, OR: [{ scope: 'CLUB', scopeId: viewer.project.clubId ?? undefined }, { scope: 'PROJECT', scopeId: projectId }] } });
  const declaredRole = access.superAdmin ? 'Super admin' : roleTitle?.isCoordinator ? 'Coordinator' : roleTitle?.isAdvisor ? 'Advisor' : roleTitle?.isClubAdmin ? 'President' : roleTitle?.title ?? (roleTitle?.scope === 'PROJECT' ? 'Project head' : 'Chapter leader');
  const snap = await snapshot(projectId);
  const previous = await prisma.excellenceReportVersion.findFirst({ where: { reportId: report.id }, orderBy: { version: 'desc' } });
  const resubmit = report.status === 'CLARIFICATION_REQUESTED';
  const evaluation = await prisma.projectEvaluation.findUnique({ where: { projectId }, include: { assignments: { where: { status: { not: 'REMOVED' } }, include: { ratings: { select: { id: true }, take: 1 } } } } });
  const scoringStarted = !!evaluation?.assignments.some((a) => a.ratings.length);
  const material = !!previous && materialPart(previous.snapshot as Record<string, unknown>) !== materialPart(snap);
  await prisma.$transaction(async (tx) => {
    const version = (previous?.version ?? 0) + 1;
    await tx.excellenceReportVersion.create({ data: { reportId: report.id, version, snapshot: snap, submittedById: access.portalUserId } });
    await tx.excellenceReport.update({
      where: { id: report.id },
      data: {
        status: resubmit ? 'RESUBMITTED' : 'SUBMITTED', round: { increment: 1 }, submittedAt: now, submittedById: access.portalUserId,
        declaredRole, lockVersion: { increment: 1 },
      },
    });
    for (const c of openClarifications) {
      await tx.clarificationRequest.update({ where: { id: c.id }, data: { status: 'RESPONDED', response: input.clarificationResponse ?? null, respondedById: access.portalUserId, respondedAt: now } });
    }
    if (evaluation && material && scoringStarted) {
      await tx.projectEvaluation.update({ where: { id: evaluation.id }, data: { materialChangeAt: now, materialChangeAck: false } });
    }
    await recordEvent(tx, projectId, access.portalUserId, resubmit ? 'REPORT_RESUBMITTED' : 'REPORT_SUBMITTED', { version, declaredRole, material: material || undefined });
  });
  const title = viewer.project.title;
  await notifyAdmins('EXCELLENCE_SUBMITTED', {
    title: resubmit ? 'Excellence report resubmitted' : 'Excellence report submitted',
    body: `${title} · ${organiserName(viewer.project)}. Review it for evaluation.`,
    link: `/excellence/review/?projectId=${projectId}`,
  });
  if (evaluation && material && scoringStarted) {
    await notifyPortalUsers(evaluation.assignments.map((a) => a.portalUserId), 'EXCELLENCE_MATERIAL_CHANGE', {
      title: 'Report figures changed',
      body: `${title}: the club changed numbers in its report after scoring began. Check your ratings.`,
      link: `/excellence/evaluate/?projectId=${projectId}`,
    });
  }
  return getExcellence(access, projectId, now);
}

async function adminReport(access: PortalAccess, projectId: string) {
  await requireAdmin(access);
  const report = await prisma.excellenceReport.findUnique({ where: { projectId } });
  if (!report) throw new NotFoundError('This project has no Excellence report yet.');
  return report;
}

export async function startReview(access: PortalAccess, projectId: string) {
  const report = await adminReport(access, projectId);
  if (report.status !== 'SUBMITTED' && report.status !== 'RESUBMITTED') throw new ConflictError('Only a submitted report can be put under review.');
  await prisma.$transaction(async (tx) => {
    await tx.excellenceReport.update({ where: { id: report.id }, data: { status: 'UNDER_REVIEW' } });
    await recordEvent(tx, projectId, access.portalUserId, 'UNDER_REVIEW');
  });
  return { status: 'UNDER_REVIEW' };
}

export async function requestClarification(access: PortalAccess, projectId: string, input: { fields: string[]; message: string; evidenceRequested?: boolean; dueAt?: Date | null }) {
  const report = await adminReport(access, projectId);
  if (!['SUBMITTED', 'UNDER_REVIEW', 'RESUBMITTED', 'ACCEPTED'].includes(report.status)) throw new ConflictError('Clarification can be asked once the report is submitted.');
  const evaluation = await prisma.projectEvaluation.findUnique({ where: { projectId } });
  if (evaluation && ['APPROVED', 'PUBLISHED', 'ARCHIVED'].includes(evaluation.stage)) throw new ConflictError('Reopen the evaluation before asking for changes.');
  const framework = configOf(await currentFramework());
  const dueAt = input.dueAt ?? new Date(Date.now() + framework.deadlines.clarificationDays * 24 * 60 * 60 * 1000);
  const project = await loadProject(projectId);
  await prisma.$transaction(async (tx) => {
    await tx.clarificationRequest.create({ data: { projectId, fields: input.fields, message: input.message, evidenceRequested: !!input.evidenceRequested, dueAt, raisedById: access.portalUserId } });
    await tx.excellenceReport.update({ where: { id: report.id }, data: { status: 'CLARIFICATION_REQUESTED' } });
    await recordEvent(tx, projectId, access.portalUserId, input.evidenceRequested ? 'EVIDENCE_REQUESTED' : 'CLARIFICATION_REQUESTED', { fields: input.fields, dueAt: dueAt.toISOString() });
  });
  await notifyProjectLeaders(project, 'EXCELLENCE_CLARIFICATION', {
    title: input.evidenceRequested ? 'More evidence requested' : 'Clarification requested',
    body: `${project.title}: ${input.message.slice(0, 180)} Reply by ${dueAt.toISOString().slice(0, 10)}.`,
    link: `/excellence/report/?projectId=${projectId}`,
  });
  return { status: 'CLARIFICATION_REQUESTED', dueAt };
}

export async function closeClarification(access: PortalAccess, clarificationId: string) {
  await requireAdmin(access);
  const c = await prisma.clarificationRequest.findUnique({ where: { id: clarificationId } });
  if (!c) throw new NotFoundError('Request not found.');
  await prisma.clarificationRequest.update({ where: { id: clarificationId }, data: { status: 'CLOSED', closedAt: new Date() } });
  return { id: clarificationId, status: 'CLOSED' };
}

/** Accepts the report for evaluation and opens the evaluation with the framework in force. */
export async function acceptReport(access: PortalAccess, projectId: string, now = new Date()) {
  const report = await adminReport(access, projectId);
  if (!['SUBMITTED', 'UNDER_REVIEW', 'RESUBMITTED'].includes(report.status)) throw new ConflictError('Only a submitted report can be accepted.');
  const framework = await currentFramework(now);
  const days = configOf(framework).deadlines.evaluationDays;
  await prisma.$transaction(async (tx) => {
    await tx.excellenceReport.update({ where: { id: report.id }, data: { status: 'ACCEPTED', acceptedAt: report.acceptedAt ?? now } });
    const existing = await tx.projectEvaluation.findUnique({ where: { projectId } });
    if (!existing) {
      await tx.projectEvaluation.create({
        data: { projectId, frameworkId: framework.id, createdById: access.portalUserId, dueAt: new Date(now.getTime() + days * 24 * 60 * 60 * 1000) },
      });
    }
    await recordEvent(tx, projectId, access.portalUserId, 'REPORT_ACCEPTED', { frameworkVersion: framework.version });
  });
  return { status: 'ACCEPTED' };
}

export async function reportVersion(access: PortalAccess, projectId: string, version: number) {
  const viewer = await viewerFor(access, projectId);
  if (!viewer.privileged) throw new ForbiddenError('Only the club and the national team can see earlier versions.');
  const report = await prisma.excellenceReport.findUnique({ where: { projectId } });
  if (!report) throw new NotFoundError('This project has no report yet.');
  const v = await prisma.excellenceReportVersion.findUnique({ where: { reportId_version: { reportId: report.id, version } } });
  if (!v) throw new NotFoundError('Version not found.');
  return { version: v.version, createdAt: v.createdAt, snapshot: v.snapshot };
}
