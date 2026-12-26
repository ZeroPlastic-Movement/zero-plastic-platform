import { refreshCheckIns } from './volunteerVerificationService';
import { AttendanceFixStatus, Prisma, Project, ProjectReport, ReportComment } from '@prisma/client';
import { prisma } from '../config/prisma';
import { PortalAccess, ClubSide, projectSideWhere } from './portalAccess';
import { displayStatus, endOf, loadForPortal, requireLeader } from './projectService';
import { attendanceCounts, attendanceRows } from './participationService';
import { hasContributionMarks, policyOf } from './markingPolicy';
import { Earner, MarksInput, checkMarksInput, confirmMarks, correctMarks, earnersFor, lockProject, marksView, saveDraft } from './marksService';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { addedTotals, issueDueCertificates, levelFor } from './pointsService';
import { notifyVolunteers } from './notificationService';
import { rewardInviter } from './inviteService';
import { prepareAfterApproval } from './publishingService';
import { scopeInclude, ProjectScope, notifyProjectOverseers, visibleProjectsWhere, isProjectLeader, isProjectReviewer, notifyProjectLeaders, notifyProjectReviewers, organiserName } from './projectAccess';

// Project reports (chapter leader journey 5, District Director journey 3).
// Due 7 days after the project ends; overdue reports can still be sent.
// DRAFT -> WAITING_FOR_REVIEW -> NEEDS_CHANGES <-> resubmitted -> APPROVED.
// Approving releases points to the Volunteers who attended.

export const REPORT_DUE_DAYS = 7;
export const MAX_REPORT_PHOTOS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

export const REPORT_SECTIONS = ['ATTENDANCE', 'WASTE', 'SPENDING', 'AWARENESS', 'LINKS', 'PHOTOS', 'SUMMARY', 'FEEDBACK'] as const;
export type ReportSection = (typeof REPORT_SECTIONS)[number];

/** What the Reports list shows: Report due / Overdue come from the clock until the report is sent. */
export type ReportListStatus = 'DUE' | 'OVERDUE' | 'WAITING_FOR_REVIEW' | 'NEEDS_CHANGES' | 'APPROVED';

export interface SpendingRow {
  party: string;
  amount: number;
  gave?: string;
}
export interface ReportLinks {
  social: string[];
  blog: string[];
  press: string[];
}
export interface ReportFields {
  plasticKg?: number | null;
  bags?: number | null;
  wasteSentTo?: string | null;
  spending?: SpendingRow[];
  budgetFileUrl?: string | null;
  budgetFileName?: string | null;
  peopleReached?: number | null;
  links?: Partial<ReportLinks>;
  photoUrls?: string[];
  highlights?: string | null;
  problems?: string | null;
}

export function dueAt(project: Pick<Project, 'startAt' | 'durationMinutes'>): Date | null {
  const end = endOf(project);
  return end ? new Date(end.getTime() + REPORT_DUE_DAYS * DAY_MS) : null;
}

export function listStatus(project: Pick<Project, 'startAt' | 'durationMinutes'>, report: Pick<ProjectReport, 'status'> | null, now = new Date()): ReportListStatus {
  if (report && report.status !== 'DRAFT') return report.status;
  const due = dueAt(project);
  return due && now > due ? 'OVERDUE' : 'DUE';
}

function sentReport(report: ProjectReport | null): report is ProjectReport {
  return !!report && report.status !== 'DRAFT';
}

async function loadCompleted(access: PortalAccess, projectId: string, now = new Date()) {
  const project = await loadForPortal(access, projectId);
  if (displayStatus(project, now) !== 'COMPLETED') throw new ConflictError('Reports are for projects that have ended.');
  return project;
}

function requireReviewer(access: PortalAccess, project: ProjectScope) {
  if (!isProjectReviewer(access, project)) throw new ForbiddenError(project.isNational ? 'Only the national team can review this report.' : 'Only the District Director can review reports.');
}

function isLeader(access: PortalAccess, project: ProjectScope) {
  return isProjectLeader(access, project);
}

function toNumber(d: Prisma.Decimal | null): number | null {
  return d === null ? null : Number(d);
}

function reportView(report: ProjectReport) {
  const links = (report.links as Partial<ReportLinks> | null) ?? {};
  return {
    status: report.status,
    plasticKg: toNumber(report.plasticKg),
    bags: report.bags,
    wasteSentTo: report.wasteSentTo,
    spending: ((report.spending as SpendingRow[] | null) ?? []).map((r) => ({ party: r.party, amount: r.amount, gave: r.gave ?? null })),
    spendingTotal: ((report.spending as SpendingRow[] | null) ?? []).reduce((sum, r) => sum + (Number(r.amount) || 0), 0),
    budgetFileUrl: report.budgetFileUrl,
    budgetFileName: report.budgetFileName,
    peopleReached: report.peopleReached,
    links: { social: links.social ?? [], blog: links.blog ?? [], press: links.press ?? [] },
    photoUrls: report.photoUrls,
    highlights: report.highlights,
    problems: report.problems,
    round: report.round,
    submittedAt: report.submittedAt,
    sendBackNote: report.sendBackNote,
    approvedAt: report.approvedAt,
    updatedAt: report.updatedAt,
  };
}

function commentView(c: ReportComment) {
  return { id: c.id, section: c.section, body: c.body, round: c.round, createdAt: c.createdAt };
}

/** Everything the report page needs: the project, attendance, feedback, the report and its comments. */
export async function getReport(access: PortalAccess, projectId: string, now = new Date()) {
  const project = await loadCompleted(access, projectId, now);
  const [report, rows, feedback] = await Promise.all([
    prisma.projectReport.findUnique({ where: { projectId }, include: { comments: { orderBy: { createdAt: 'asc' } } } }),
    attendanceRows(project, now),
    prisma.feedback.findMany({
      where: { projectId },
      include: { user: { select: { profile: { select: { name: true } } } } },
      orderBy: [{ highlighted: 'desc' }, { createdAt: 'desc' }],
    }),
  ]);
  const leader = isLeader(access, project);
  const reviewer = isProjectReviewer(access, project);
  const status = listStatus(project, report, now);
  const due = dueAt(project);
  // Partners come from the project as spending rows (design: Reports 6).
  const partnerNames = project.partners.filter((p) => p.status === 'APPROVED').map((p) => p.name);
  return {
    project: {
      id: project.id,
      title: project.title,
      startAt: project.startAt,
      endAt: endOf(project),
      durationMinutes: project.durationMinutes,
      locationName: project.locationName,
      format: project.format,
      isNational: project.isNational,
      club: project.club ? { id: project.club.id, name: project.club.name } : null,
      district: project.club ? project.club.district : null,
      partners: partnerNames,
    },
    status,
    dueAt: due,
    overdue: !!due && now > due && !sentReport(report),
    // Leaders write while it's a draft or sent back; the DD reviews while it's waiting.
    canEdit: leader && (!report || report.status === 'DRAFT' || report.status === 'NEEDS_CHANGES'),
    canReview: reviewer && report?.status === 'WAITING_FOR_REVIEW',
    canFixAttendance: leader && (!report || report.status === 'DRAFT' || report.status === 'NEEDS_CHANGES'),
    resubmitted: report?.status === 'WAITING_FOR_REVIEW' && report.round > 1,
    report: report ? reportView(report) : null,
    // Comments on the latest send-back are shown inline; older ones move to history.
    comments: report ? report.comments.filter((c) => c.round === report.round).map(commentView) : [],
    earlierComments: report ? report.comments.filter((c) => c.round < report.round).map(commentView) : [],
    attendance: { counts: attendanceCounts(rows), stepMinutes: policyOf(project).stepMinutes, volunteers: rows },
    // Stars, committee ratings and marks (projects created from 25 Dec 2026). Null: the earlier rules.
    marks: await marksView(access, project, rows, { review: reviewer && report?.status === 'WAITING_FOR_REVIEW', reviewer }),
    feedback: feedbackSummary(feedback),
  };
}

// ---------- leader ----------

function fieldData(fields: ReportFields): Prisma.ProjectReportUncheckedUpdateInput {
  const data: Prisma.ProjectReportUncheckedUpdateInput = {};
  if (fields.plasticKg !== undefined) data.plasticKg = fields.plasticKg;
  if (fields.bags !== undefined) data.bags = fields.bags;
  if (fields.wasteSentTo !== undefined) data.wasteSentTo = fields.wasteSentTo;
  if (fields.spending !== undefined) data.spending = fields.spending as unknown as Prisma.InputJsonValue;
  if (fields.budgetFileUrl !== undefined) data.budgetFileUrl = fields.budgetFileUrl;
  if (fields.budgetFileName !== undefined) data.budgetFileName = fields.budgetFileName;
  if (fields.peopleReached !== undefined) data.peopleReached = fields.peopleReached;
  if (fields.links !== undefined) {
    data.links = { social: fields.links.social ?? [], blog: fields.links.blog ?? [], press: fields.links.press ?? [] };
  }
  if (fields.photoUrls !== undefined) {
    if (fields.photoUrls.length > MAX_REPORT_PHOTOS) throw new BadRequestError(`Add up to ${MAX_REPORT_PHOTOS} photos.`);
    data.photoUrls = fields.photoUrls;
  }
  if (fields.highlights !== undefined) data.highlights = fields.highlights;
  if (fields.problems !== undefined) data.problems = fields.problems;
  return data;
}

async function record(tx: Prisma.TransactionClient, projectId: string, actorId: string, type: string, data?: object) {
  await tx.projectEvent.create({ data: { projectId, actorId, type, data: data as Prisma.InputJsonValue } });
}

/** Save draft. Works for a new report, a draft, or one the District Director sent back. */
export async function saveReport(access: PortalAccess, projectId: string, fields: ReportFields, now = new Date()) {
  const project = await loadCompleted(access, projectId, now);
  requireLeader(access, project);
  const existing = await prisma.projectReport.findUnique({ where: { projectId } });
  if (existing && (existing.status === 'WAITING_FOR_REVIEW' || existing.status === 'APPROVED')) {
    throw new ConflictError(existing.status === 'APPROVED' ? 'This report is approved and can’t be changed.' : `This report is with the ${project.isNational ? 'national team' : 'District Director'}.`);
  }
  const data = fieldData(fields);
  if (existing) {
    await prisma.projectReport.update({ where: { id: existing.id }, data });
  } else {
    await prisma.projectReport.create({
      data: { ...(data as Prisma.ProjectReportUncheckedCreateInput), projectId, createdById: access.portalUserId },
    });
  }
  return getReport(access, projectId, now);
}

export function missingForSubmit(r: ProjectReport): string[] {
  const missing: string[] = [];
  if (r.plasticKg === null) missing.push('plasticKg');
  if (r.bags === null) missing.push('bags');
  if (!r.wasteSentTo) missing.push('wasteSentTo');
  if (r.peopleReached === null) missing.push('peopleReached');
  if (!r.photoUrls.length) missing.push('photoUrls');
  if (!r.highlights) missing.push('highlights');
  return missing;
}

export async function submitReport(access: PortalAccess, projectId: string, now = new Date()) {
  const project = await loadCompleted(access, projectId, now);
  requireLeader(access, project);
  const report = await prisma.projectReport.findUnique({ where: { projectId } });
  if (!report) throw new BadRequestError('Save the report before you submit it.');
  if (report.status !== 'DRAFT' && report.status !== 'NEEDS_CHANGES') throw new ConflictError('This report has already been sent.');
  const missing = missingForSubmit(report);
  if (missing.length) throw new BadRequestError(`Fill in: ${missing.join(', ')}.`);
  const resubmit = report.status === 'NEEDS_CHANGES';
  await prisma.$transaction(async (tx) => {
    await tx.projectReport.update({
      where: { id: report.id },
      data: { status: 'WAITING_FOR_REVIEW', submittedAt: now, round: { increment: 1 } },
    });
    await record(tx, projectId, access.portalUserId, resubmit ? 'REPORT_RESUBMITTED' : 'REPORT_SUBMITTED');
  });
  await notifyProjectReviewers(project, 'REPORT_SUBMITTED', {
    title: resubmit ? 'Report sent again for review' : 'Report sent for review',
    body: `${project.title} · ${organiserName(project)}. Approve it or ask for changes.`,
    link: `/reports/view/?projectId=${projectId}`,
  });
  return getReport(access, projectId, now);
}

/** Fix attendance (report section 1): needs a reason, since it changes the volunteer's points. */
export async function fixAttendance(
  access: PortalAccess,
  projectId: string,
  userId: string,
  input: { status: AttendanceFixStatus; minutes?: number; reason: string },
  now = new Date(),
) {
  const project = await loadCompleted(access, projectId, now);
  requireLeader(access, project);
  const report = await prisma.projectReport.findUnique({ where: { projectId } });
  if (report && (report.status === 'WAITING_FOR_REVIEW' || report.status === 'APPROVED')) {
    throw new ConflictError('Attendance can only be fixed while the report is a draft or sent back.');
  }
  const rsvp = await prisma.rsvp.findUnique({ where: { projectId_userId: { projectId, userId } } });
  if (!rsvp) throw new NotFoundError('This Volunteer didn’t RSVP to the project.');
  const length = project.durationMinutes ?? 0;
  let minutes = input.status === 'NO_SHOW' ? 0 : (input.minutes ?? length);
  if (minutes < 0 || minutes > length) throw new BadRequestError(`Minutes must be between 0 and ${length}.`);
  const step = policyOf(project).stepMinutes;
  minutes = Math.floor(minutes / step) * step;
  if (input.status !== 'NO_SHOW' && minutes === 0) throw new BadRequestError(`A Volunteer who attended needs at least ${step} ${step === 1 ? 'minute' : 'minutes'}.`);
  await prisma.$transaction(async (tx) => {
    await tx.attendanceFix.upsert({
      where: { projectId_userId: { projectId, userId } },
      create: { projectId, userId, status: input.status, minutes, reason: input.reason, fixedById: access.portalUserId },
      update: { status: input.status, minutes, reason: input.reason, fixedById: access.portalUserId },
    });
    await record(tx, projectId, access.portalUserId, 'ATTENDANCE_FIXED', { userId, status: input.status, minutes, reason: input.reason });
  });
  await refreshCheckIns([userId]);
  return getReport(access, projectId, now);
}

export async function setFeedbackHighlighted(access: PortalAccess, projectId: string, feedbackId: string, highlighted: boolean) {
  const project = await loadForPortal(access, projectId);
  requireLeader(access, project);
  const fb = await prisma.feedback.findFirst({ where: { id: feedbackId, projectId } });
  if (!fb) throw new NotFoundError('Feedback not found.');
  await prisma.feedback.update({ where: { id: feedbackId }, data: { highlighted } });
  return { id: feedbackId, highlighted };
}

// ---------- District Director ----------

async function notifyApproved(
  project: ProjectScope & { title: string | null; fixedPoints: number | null },
  earners: Earner[],
  before: Map<string, { points: number }>,
) {
  await notifyProjectLeaders(project, 'REPORT_REVIEWED', {
    title: 'Report approved',
    body: `${project.title} report is approved. ${earners.length} volunteer${earners.length === 1 ? '' : 's'} got their points.`,
    link: `/reports/view/?projectId=${project.id}`,
  });
  const after = await addedTotals(earners.map((r) => r.userId));
  for (const r of earners) {
    await notifyVolunteers([r.userId], 'POINTS_ADDED', {
      title: `${r.points} points added`,
      body: r.contribution
        ? `${project.title}: ${r.participation} for taking part and ${r.contribution} for your work on the committee.`
        : `Your points for ${project.title} are approved.`,
      link: 'points',
    });
    const was = levelFor(before.get(r.userId)?.points ?? 0).level;
    const now = levelFor(after.get(r.userId)?.points ?? 0).level;
    if (now.min > was.min) {
      await notifyVolunteers([r.userId], 'LEVEL_UP', {
        title: `You reached ${now.name}`,
        body: now.key === 'CERTIFIED' ? 'Your volunteer certificate is ready to download.' : `You are now a ${now.name}. Keep going!`,
        link: now.key === 'CERTIFIED' ? 'certificate' : 'points',
      });
    }
  }
}

export async function sendBack(
  access: PortalAccess,
  projectId: string,
  input: { comments: Array<{ section: ReportSection; body: string }>; note?: string },
  now = new Date(),
) {
  const project = await loadCompleted(access, projectId, now);
  requireReviewer(access, project);
  const report = await prisma.projectReport.findUnique({ where: { projectId } });
  if (!report || report.status !== 'WAITING_FOR_REVIEW') throw new ConflictError('Only reports waiting for review can be sent back.');
  await prisma.$transaction(async (tx) => {
    await tx.reportComment.createMany({
      data: input.comments.map((c) => ({ reportId: report.id, section: c.section, body: c.body, round: report.round, reviewerId: access.portalUserId })),
    });
    await tx.projectReport.update({ where: { id: report.id }, data: { status: 'NEEDS_CHANGES', sendBackNote: input.note?.trim() || null } });
    await record(tx, projectId, access.portalUserId, 'REPORT_SENT_BACK', { comments: input.comments.length, note: input.note?.trim() || null });
  });
  await notifyProjectLeaders(project, 'REPORT_REVIEWED', {
    title: 'Report needs changes',
    body: `The ${project.isNational ? 'national team' : 'District Director'} left ${input.comments.length} comment${input.comments.length === 1 ? '' : 's'} on the ${project.title} report.`,
    link: `/reports/view/?projectId=${projectId}`,
  });
  return getReport(access, projectId, now);
}

/**
 * Approve: points reach every Volunteer who attended. Under the newer marks rules the reviewer also gives
 * the project its stars and rates each committee Volunteer, in the same step.
 */
export async function approveReport(access: PortalAccess, projectId: string, input: Partial<MarksInput> = {}, now = new Date()) {
  const project = await loadCompleted(access, projectId, now);
  requireReviewer(access, project);
  const report = await prisma.projectReport.findUnique({ where: { projectId } });
  if (!report || report.status !== 'WAITING_FOR_REVIEW') throw new ConflictError('Only reports waiting for review can be approved.');
  const marks = hasContributionMarks(project) ? await checkMarksInput(access, project, input) : null;
  const rows = await attendanceRows(project, now);
  const earners = await earnersFor(project, rows, marks);
  const before = await addedTotals(earners.map((r) => r.userId));
  await prisma.$transaction(async (tx) => {
    await lockProject(tx, projectId);
    // Only from the status that was checked, so a second click can't give the points twice.
    const done = await tx.projectReport.updateMany({ where: { id: report.id, status: 'WAITING_FOR_REVIEW' }, data: { status: 'APPROVED', approvedAt: now, approvedById: access.portalUserId } });
    if (!done.count) throw new ConflictError('This report was already approved or sent back. Reload the page.');
    for (const r of earners) {
      const data = { minutes: r.minutes, points: r.points, participation: r.participation, contribution: r.contribution, addedAt: now };
      await tx.pointsEntry.upsert({
        where: { userId_projectId: { userId: r.userId, projectId } },
        create: { userId: r.userId, projectId, ...data },
        update: { ...data, status: 'ADDED' },
      });
    }
    if (marks) await confirmMarks(tx, access, projectId, marks, earners, now);
    const sum = (key: 'points' | 'participation' | 'contribution') => earners.reduce((s, r) => s + (r[key] ?? 0), 0);
    await record(tx, projectId, access.portalUserId, 'REPORT_APPROVED', {
      volunteers: earners.length,
      points: sum('points'),
      ...(marks ? { stars: marks.stars, participation: sum('participation'), contribution: sum('contribution') } : {}),
    });
  }, { timeout: 30_000 });
  // 500 points unlocks the certificate; the app shows its popup on the next open.
  await issueDueCertificates(earners.map((r) => r.userId), now);
  logger.info(`Report for project ${projectId} approved; points for ${earners.length} volunteers`);
  await notifyApproved(project, earners, before);
  // A Volunteer's first verified activity earns whoever invited them their referral gems.
  for (const r of earners) await rewardInviter(r.userId, now);
  prepareAfterApproval(projectId);
  return getReport(access, projectId, now);
}

/** Keeps the reviewer's stars and ratings for later. Gives no marks. */
export async function saveMarksDraft(access: PortalAccess, projectId: string, input: { stars?: number | null; ratings?: MarksInput['ratings'] }, now = new Date()) {
  const project = await loadCompleted(access, projectId, now);
  requireReviewer(access, project);
  const report = await prisma.projectReport.findUnique({ where: { projectId } });
  if (report?.status !== 'WAITING_FOR_REVIEW') throw new ConflictError('Ratings can only be saved while the report waits for review.');
  await saveDraft(access, project, input);
  return getReport(access, projectId, now);
}

/** Corrects stars or ratings after the marks were given, with a reason. */
export async function correctReportMarks(access: PortalAccess, projectId: string, input: { stars: number; ratings: MarksInput['ratings']; reason: string }, now = new Date()) {
  const project = await loadCompleted(access, projectId, now);
  requireReviewer(access, project);
  const changes = await correctMarks(access, project, input, now);
  // Up over 500 gives the certificate; back under 500 it is withdrawn, like any other change of points.
  await issueDueCertificates(changes.map((c) => c.userId), now);
  for (const c of changes) {
    const diff = c.to - c.from;
    await notifyVolunteers([c.userId], 'POINTS_ADDED', {
      title: `Your marks were corrected: ${diff > 0 ? '+' : '−'}${Math.abs(diff)}`,
      body: `Contribution marks for ${project.title}: ${c.from} to ${c.to}. Reason: ${input.reason}`,
      link: 'points',
    });
  }
  return getReport(access, projectId, now);
}

// ---------- Reports list ----------

export async function listReports(
  access: PortalAccess,
  query: { clubId?: string; clubs?: ClubSide; status?: ReportListStatus; q?: string; page: number; pageSize: number },
  now = new Date(),
) {
  // A club asked for by id is shown whichever side it is on.
  const scope: Prisma.ProjectWhereInput = { AND: [visibleProjectsWhere(access), query.clubId ? {} : projectSideWhere(query.clubs)] };
  // Rough cut (started before now); exact "has ended" check below.
  const projects = await prisma.project.findMany({
    where: {
      deletedAt: null,
      status: 'APPROVED',
      startAt: { lte: now },
      AND: [scope],
      ...(query.clubId ? { clubId: query.clubId } : {}),
      ...(query.q ? { title: { contains: query.q, mode: 'insensitive' as const } } : {}),
    },
    include: { club: { select: { id: true, name: true } }, report: true },
    orderBy: { startAt: 'desc' },
  });
  const ended = projects.filter((p) => displayStatus(p, now) === 'COMPLETED');
  const all = ended.map((p) => ({
    projectId: p.id,
    title: p.title,
    startAt: p.startAt,
    coverUrl: p.coverUrl,
    club: p.club,
    status: listStatus(p, p.report, now),
    hasDraft: p.report?.status === 'DRAFT',
    dueAt: dueAt(p),
    submittedAt: p.report?.submittedAt ?? null,
    plasticKg: p.report ? toNumber(p.report.plasticKg) : null,
  }));
  const metrics = {
    total: all.length,
    waitingForReview: all.filter((r) => r.status === 'WAITING_FOR_REVIEW').length,
    overdue: all.filter((r) => r.status === 'OVERDUE').length,
    approved: all.filter((r) => r.status === 'APPROVED').length,
    plasticKg: Math.round(all.reduce((s, r) => s + (r.status === 'APPROVED' ? (r.plasticKg ?? 0) : 0), 0) * 100) / 100,
  };
  // Waiting strip: oldest first (DD journey 3).
  const waiting = all
    // National projects are approved by the national team, so they don't wait for a District Director.
    .filter((r) => r.status === 'WAITING_FOR_REVIEW' && (r.club || access.national))
    .sort((a, b) => (a.submittedAt?.getTime() ?? 0) - (b.submittedAt?.getTime() ?? 0));
  const filtered = query.status ? all.filter((r) => r.status === query.status) : all;
  const start = (query.page - 1) * query.pageSize;
  return {
    items: filtered.slice(start, start + query.pageSize),
    total: filtered.length,
    page: query.page,
    pageSize: query.pageSize,
    metrics,
    waiting,
  };
}

/** Report status per project, for the Projects list action ("Add report" / "View report"). */
export async function reportStatuses(projects: Array<Pick<Project, 'id' | 'startAt' | 'durationMinutes'>>, now = new Date()) {
  if (!projects.length) return new Map<string, ReportListStatus>();
  const reports = await prisma.projectReport.findMany({ where: { projectId: { in: projects.map((p) => p.id) } }, select: { projectId: true, status: true } });
  const by = new Map(reports.map((r) => [r.projectId, r]));
  return new Map(projects.map((p) => [p.id, listStatus(p, by.get(p.id) ?? null, now)]));
}

// ---------- feedback ----------

type FeedbackRow = Prisma.FeedbackGetPayload<object>;

function feedbackView(f: FeedbackRow) {
  return {
    id: f.id,
    rating: f.rating,
    organisation: f.organisation,
    safety: f.safety,
    leadership: f.leadership,
    volunteerAgain: f.volunteerAgain,
    comment: f.comment,
    createdAt: f.createdAt,
  };
}

const avg = (xs: Array<number | null>) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 10 : null;
};

/** Averages per survey question, "volunteer again" counts, and low scores to look at. */
export function feedbackSummary(feedback: Array<FeedbackRow & { user?: { profile: { name: string | null } | null } }>) {
  return {
    count: feedback.length,
    average: avg(feedback.map((f) => f.rating)),
    averages: {
      overall: avg(feedback.map((f) => f.rating)),
      organisation: avg(feedback.map((f) => f.organisation)),
      safety: avg(feedback.map((f) => f.safety)),
      leadership: avg(feedback.map((f) => f.leadership)),
    },
    volunteerAgain: {
      yes: feedback.filter((f) => f.volunteerAgain === 'YES').length,
      maybe: feedback.filter((f) => f.volunteerAgain === 'MAYBE').length,
      no: feedback.filter((f) => f.volunteerAgain === 'NO').length,
    },
    // Problems to look at: any answer of 2 or less.
    concerns: feedback.filter((f) => [f.rating, f.organisation, f.safety, f.leadership].some((x) => x !== null && x <= 2)).length,
    items: feedback.map((f) => ({ ...feedbackView(f), highlighted: f.highlighted, name: f.user?.profile?.name ?? 'Volunteer' })),
  };
}

// ---------- volunteer app ----------

export interface SurveyInput {
  rating: number;
  organisation?: number;
  safety?: number;
  leadership?: number;
  volunteerAgain?: 'YES' | 'MAYBE' | 'NO';
  comment?: string;
}

/**
 * Post-event survey, once, for Volunteers who attended: organisation, safety, team leadership and
 * overall experience (1 to 5), suggestions, and whether they'd volunteer again.
 */
export async function giveFeedback(userId: string, projectId: string, input: SurveyInput, now = new Date()) {
  const { rating, comment } = input;
  const project = await prisma.project.findFirst({ where: { id: projectId, deletedAt: null, status: 'APPROVED' } });
  if (!project) throw new NotFoundError('Project not found.');
  if (displayStatus(project, now) !== 'COMPLETED') throw new ConflictError('You can rate a project once it has ended.');
  const [att, fix] = await Promise.all([
    prisma.attendance.findUnique({ where: { projectId_userId: { projectId, userId } } }),
    prisma.attendanceFix.findUnique({ where: { projectId_userId: { projectId, userId } } }),
  ]);
  const attended = fix ? fix.status !== 'NO_SHOW' : !!att;
  if (!attended) throw new ForbiddenError('Only Volunteers who attended can rate this project.');
  const existing = await prisma.feedback.findUnique({ where: { projectId_userId: { projectId, userId } } });
  if (existing) throw new ConflictError('You have already rated this project.');
  const fb = await prisma.feedback.create({
    data: {
      projectId,
      userId,
      rating,
      organisation: input.organisation ?? null,
      safety: input.safety ?? null,
      leadership: input.leadership ?? null,
      volunteerAgain: input.volunteerAgain ?? null,
      comment: comment?.trim() || null,
    },
  });
  if (fb.safety !== null && fb.safety <= 2) {
    // A low safety score goes straight to the project's leaders and whoever looks after it.
    const p = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, include: scopeInclude });
    const msg = {
      title: `Safety concern: ${p.title}`,
      body: `A Volunteer rated safety ${fb.safety} out of 5${fb.comment ? `: "${fb.comment.slice(0, 140)}"` : '.'}`,
      link: `/reports/view/?projectId=${projectId}`,
    };
    await notifyProjectLeaders(p, 'SAFETY_CONCERN', msg);
    await notifyProjectOverseers(p, 'SAFETY_CONCERN', msg);
  }
  return feedbackView(fb);
}
