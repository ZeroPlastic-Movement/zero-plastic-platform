import { ACTIVE_WITHOUT_CLUB, noClubStateOf } from './noClub';
import { refreshProjectCheckIns } from './volunteerVerificationService';
import { CAUSES, SKILLS, cleanTags } from '../utils/discover';
import { projectPartnerView } from './partnerService';
import { committeeInclude, committeeView } from './committeeService';
import { Prisma, Project, ProjectCancelReason, ProjectFormat, ProjectRejectReason } from '@prisma/client';
import { prisma } from '../config/prisma';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { lockProposal } from './excellence/reportService';
import { PortalAccess, ClubSide, projectSideWhere } from './portalAccess';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { goingCounts, myParticipation } from './participationService';
import { HOURLY_POLICY, policyOf } from './markingPolicy';
import { reportStatuses } from './reportService';
import { notifyVolunteers } from './notificationService';
import { TIME_KINDS, calendarEvent, when } from './reminderService';
import { daysOfNotice, MIN_DAYS_BEFORE_EVENT, noticeFor } from './shortNotice';
import { googleCalendarUrl, icsFor } from '../utils/calendar';
import {
  ProjectScope,
  canSeeProject,
  isProjectLeader,
  isProjectReviewer,
  notifyProjectLeaders,
  notifyProjectReviewers,
  notifyProjectOverseers,
  NATIONAL_ORGANISER,
  organiserName,
  scopeInclude,
  visibleProjectsWhere,
} from './projectAccess';

// Projects (design: chapter leader journeys 2-4, District Director journey 2,
// volunteer journey 2). Leaders draft and submit; District Directors approve or reject.

export const MIN_RADIUS_M = 25;
export const MAX_RADIUS_M = 400;
const DAY_MS = 24 * 60 * 60 * 1000;

export type DisplayStatus =
  | 'DRAFT'
  | 'PENDING_REVIEW'
  | 'APPROVED'
  | 'LIVE'
  | 'COMPLETED'
  | 'REJECTED'
  | 'WITHDRAWN'
  | 'CANCELLED'
  | 'SUSPENDED';

const EDITABLE = ['DRAFT', 'REJECTED', 'WITHDRAWN'] as const;

export function endOf(project: Pick<Project, 'startAt' | 'durationMinutes'>): Date | null {
  if (!project.startAt || !project.durationMinutes) return null;
  return new Date(project.startAt.getTime() + project.durationMinutes * 60 * 1000);
}

/** LIVE and COMPLETED come from the clock, so no background job is needed to flip them. */
export function displayStatus(project: Project, now = new Date()): DisplayStatus {
  if (project.status !== 'APPROVED') return project.status;
  const end = endOf(project);
  if (project.startAt && now >= project.startAt && end && now < end) return 'LIVE';
  if (end && now >= end) return 'COMPLETED';
  return 'APPROVED';
}

export interface ProjectFields {
  title?: string;
  coverUrl?: string;
  description?: string;
  format?: ProjectFormat;
  sdgGoals?: number[];
  startAt?: Date;
  durationMinutes?: number;
  locationName?: string;
  latitude?: number;
  longitude?: number;
  checkInRadiusM?: number;
  separateCheckOut?: boolean;
  checkOutLocationName?: string | null;
  checkOutLatitude?: number | null;
  checkOutLongitude?: number | null;
  checkOutRadiusM?: number | null;
  meetingUrl?: string;
  expectedParticipants?: number;
  causes?: string[];
  skillsNeeded?: string[];
  maxVolunteers?: number | null;
  familyFriendly?: boolean;
  transportProvided?: boolean;
  transportNote?: string | null;
  rsvpQuestion?: string | null;
  lastSavedStep?: number;
  documents?: Array<{ fileName: string; url: string }>;
  suggestedPoints?: number | null;
  extraMarks?: number;
  sites?: Array<{ name: string; latitude: number; longitude: number; checkInRadiusM: number }>;
}

export const detailInclude = {
  ...scopeInclude,
  partners: { orderBy: { sortOrder: 'asc' as const } },
  documents: { orderBy: { createdAt: 'asc' as const } },
  sites: { orderBy: { sortOrder: 'asc' as const } },
  reviews: { orderBy: { createdAt: 'asc' as const } },
  history: { orderBy: { createdAt: 'asc' as const } },
  committee: committeeInclude,
} satisfies Prisma.ProjectInclude;

type ProjectDetail = Prisma.ProjectGetPayload<{ include: typeof detailInclude }>;

function discoverFields(p: { causes: string[] | null; skillsNeeded: string[] | null; maxVolunteers: number | null; familyFriendly: boolean; transportProvided: boolean; transportNote: string | null; rsvpQuestion: string | null }) {
  return {
    causes: p.causes ?? [],
    skillsNeeded: p.skillsNeeded ?? [],
    maxVolunteers: p.maxVolunteers,
    familyFriendly: p.familyFriendly,
    transportProvided: p.transportProvided,
    transportNote: p.transportNote,
    rsvpQuestion: p.rsvpQuestion,
  };
}

function toPortalDto(p: ProjectDetail, now = new Date()) {
  const status = displayStatus(p, now);
  const daysToEvent = p.startAt ? Math.ceil((p.startAt.getTime() - now.getTime()) / DAY_MS) : null;
  return {
    id: p.id,
    status,
    // A national project has no chapter: ZeroPlastic National Movement organises it.
    organiser: { kind: p.isNational ? ('NATIONAL' as const) : ('CHAPTER' as const), name: organiserName(p) },
    isNational: p.isNational,
    club: p.club ? { id: p.club.id, name: p.club.name, type: p.club.type } : null,
    district: p.club ? p.club.district : null,
    districts: p.districts.map((d) => d.district),
    title: p.title,
    coverUrl: p.coverUrl,
    description: p.description,
    format: p.format,
    sdgGoals: p.sdgGoals,
    startAt: p.startAt,
    endAt: endOf(p),
    durationMinutes: p.durationMinutes,
    locationName: p.locationName,
    latitude: p.latitude === null ? null : Number(p.latitude),
    longitude: p.longitude === null ? null : Number(p.longitude),
    checkInRadiusM: p.checkInRadiusM,
    ...trailFields(p),
    meetingUrl: p.meetingUrl,
    expectedParticipants: p.expectedParticipants,
    ...discoverFields(p),
    lastSavedStep: p.lastSavedStep,
    rsvpClosed: p.rsvpClosed,
    submittedAt: p.submittedAt,
    // Sent less than 7 days before the event: marks off its Project Excellence score.
    shortNoticeMarks: p.shortNoticeMarks,
    inTimeStartAt: p.inTimeStartAt,
    approvedAt: p.approvedAt,
    cancelledAt: p.cancelledAt,
    cancelReason: p.cancelReason,
    cancelNote: p.cancelNote,
    // Suspended (fake or unethical): shown in red everywhere, with the reason.
    suspendedAt: p.suspendedAt,
    suspendReason: p.suspendReason,
    // Portal sees every link with its status; the app only gets approved ones.
    partners: p.partners.map(projectPartnerView),
    documents: p.documents.map(({ fileName, url }) => ({ fileName, url })),
    sites: p.sites.map(siteView),
    suggestedPoints: p.suggestedPoints,
    fixedPoints: p.fixedPoints,
    markingPolicy: p.markingPolicy,
    extraMarks: p.extraMarks,
    latestReview: p.reviews.length ? p.reviews[p.reviews.length - 1] : null,
    // Pending past its date: approve is disabled, only reject (DD journey 2, screen 8).
    datePassed: p.status === 'PENDING_REVIEW' && !!p.startAt && p.startAt <= now,
    daysToEvent,
    resubmitted: p.status === 'PENDING_REVIEW' && p.reviews.some((r) => !r.approved),
    history: p.history.map(({ type, actorId, data, createdAt }) => ({ type, actorId, data, createdAt })),
    committee: p.committee.map(committeeView),
  };
}

/** Trail projects: the finish point where Volunteers check out (null when check-out is where they checked in). */
export function trailFields(p: Pick<Project, 'separateCheckOut' | 'checkOutLocationName' | 'checkOutLatitude' | 'checkOutLongitude' | 'checkOutRadiusM'>) {
  return {
    separateCheckOut: p.separateCheckOut,
    checkOutPoint: p.separateCheckOut
      ? {
          name: p.checkOutLocationName,
          latitude: p.checkOutLatitude === null ? null : Number(p.checkOutLatitude),
          longitude: p.checkOutLongitude === null ? null : Number(p.checkOutLongitude),
          radiusM: p.checkOutRadiusM,
        }
      : null,
  };
}

export function siteView(s: { id: string; name: string; latitude: Prisma.Decimal; longitude: Prisma.Decimal; checkInRadiusM: number }) {
  return { id: s.id, name: s.name, latitude: Number(s.latitude), longitude: Number(s.longitude), checkInRadiusM: s.checkInRadiusM };
}

async function record(tx: Prisma.TransactionClient, projectId: string, actorId: string | null, type: string, data?: object) {
  await tx.projectEvent.create({ data: { projectId, actorId, type, data: data as Prisma.InputJsonValue } });
}

export async function loadForPortal(access: PortalAccess, projectId: string) {
  const project = await prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, include: detailInclude });
  if (!project) throw new NotFoundError('Project not found.');
  if (!canSeeProject(access, project)) throw new ForbiddenError('You can only see projects of your own chapter.');
  // District Directors never see drafts (DD journey, status tags).
  if (project.status === 'DRAFT' && !isProjectLeader(access, project)) throw new NotFoundError('Project not found.');
  return project;
}

export function requireLeader(access: PortalAccess, project: ProjectScope) {
  if (!isProjectLeader(access, project)) {
    throw new ForbiddenError(project.isNational ? "Only the project's heads can do this" : "Only the chapter's leaders can do this");
  }
}

export function requireReviewer(access: PortalAccess, project: ProjectScope) {
  if (!isProjectReviewer(access, project)) {
    throw new ForbiddenError(project.isNational ? 'Only the national team can review this project.' : 'Only the District Director can review projects.');
  }
}

function fieldData(fields: ProjectFields): Prisma.ProjectUncheckedUpdateInput {
  const { documents: _d, sites: _s, causes, skillsNeeded, transportNote, rsvpQuestion, ...rest } = fields;
  return {
    ...rest,
    ...(causes ? { causes: cleanTags(causes, CAUSES) } : {}),
    ...(skillsNeeded ? { skillsNeeded: cleanTags(skillsNeeded, SKILLS) } : {}),
    ...(transportNote !== undefined ? { transportNote: transportNote?.trim() || null } : {}),
    ...(rsvpQuestion !== undefined ? { rsvpQuestion: rsvpQuestion?.trim() || null } : {}),
    ...(fields.checkOutLocationName !== undefined ? { checkOutLocationName: fields.checkOutLocationName?.trim() || null } : {}),
  };
}

async function replaceChildren(tx: Prisma.TransactionClient, projectId: string, fields: ProjectFields) {
  if (fields.documents) {
    await tx.projectDocument.deleteMany({ where: { projectId } });
    await tx.projectDocument.createMany({ data: fields.documents.map((d) => ({ projectId, ...d })) });
  }
  if (fields.sites) {
    await tx.checkInSite.deleteMany({ where: { projectId } });
    await tx.checkInSite.createMany({ data: fields.sites.map((site, i) => ({ projectId, ...site, sortOrder: i })) });
  }
}

function checkRadius(fields: ProjectFields) {
  const radii = [fields.checkInRadiusM, fields.checkOutRadiusM ?? undefined, ...(fields.sites ?? []).map((s) => s.checkInRadiusM)];
  if (radii.some((r) => r !== undefined && (r < MIN_RADIUS_M || r > MAX_RADIUS_M))) {
    throw new BadRequestError(`Check-in radius must be between ${MIN_RADIUS_M} and ${MAX_RADIUS_M} m.`);
  }
}

/** Extra marks are for national projects, set by the super admin, until the project's marks are given. */
async function checkExtraMarks(access: PortalAccess, fields: ProjectFields, project: Pick<Project, 'id' | 'isNational' | 'markingPolicy' | 'extraMarks'> | null, isNational: boolean) {
  if (fields.extraMarks === undefined || fields.extraMarks === (project?.extraMarks ?? 0)) return;
  if (!isNational) throw new BadRequestError('Only national projects can have extra marks.');
  if (!access.superAdmin) throw new ForbiddenError('Only the super admin can change the extra marks.');
  if (!project) return;
  if (policyOf(project).allowsFixedPoints) throw new ConflictError('This project uses the earlier points rules, so it can’t have extra marks.');
  const report = await prisma.projectReport.findUnique({ where: { projectId: project.id }, select: { status: true } });
  if (report?.status === 'APPROVED') throw new ConflictError('The marks for this project were already given, so the extra marks can’t be changed.');
}

// ---------- leader: create, edit, submit ----------

export async function createDraft(access: PortalAccess, clubId: string, fields: ProjectFields) {
  const club = await prisma.club.findFirst({ where: { id: clubId, deletedAt: null } });
  if (!club) throw new NotFoundError('Chapter not found.');
  requireLeader(access, { id: '', clubId, isNational: false, club, districts: [] });
  if (club.status !== 'ACTIVE') throw new ConflictError("A deactivated chapter can't create projects");
  checkRadius(fields);
  await checkExtraMarks(access, fields, null, false);

  const id = await prisma.$transaction(async (tx) => {
    const project = await tx.project.create({
      data: { ...(fieldData(fields) as Prisma.ProjectUncheckedCreateInput), clubId, createdById: access.portalUserId },
    });
    await replaceChildren(tx, project.id, fields);
    await record(tx, project.id, access.portalUserId, 'CREATED');
    return project.id;
  });
  return getProject(access, id);
}

/** National team creates a national project: no chapter. Assigned districts are optional; their Directors help on the ground. */
export async function createNationalDraft(access: PortalAccess, districtIds: string[], fields: ProjectFields) {
  if (!access.national) throw new ForbiddenError('Only the national team can create national projects.');
  await requireDistricts(districtIds);
  checkRadius(fields);
  await checkExtraMarks(access, fields, null, true);
  const id = await prisma.$transaction(async (tx) => {
    const project = await tx.project.create({
      data: {
        ...(fieldData(fields) as Prisma.ProjectUncheckedCreateInput),
        isNational: true,
        createdById: access.portalUserId,
        districts: { create: districtIds.map((districtId) => ({ districtId })) },
      },
    });
    await replaceChildren(tx, project.id, fields);
    await record(tx, project.id, access.portalUserId, 'CREATED');
    return project.id;
  });
  return getProject(access, id);
}

async function requireDistricts(districtIds: string[]) {
  const found = await prisma.district.count({ where: { id: { in: districtIds } } });
  if (found !== new Set(districtIds).size) throw new BadRequestError('Pick districts that exist.');
}

/** National team changes which District Directors help with a national project. */
export async function setProjectDistricts(access: PortalAccess, projectId: string, districtIds: string[]) {
  const project = await loadForPortal(access, projectId);
  if (!project.isNational) throw new BadRequestError('Only national projects have assigned districts.');
  if (!access.national) throw new ForbiddenError('Only the national team can assign districts.');
  await requireDistricts(districtIds);
  await prisma.$transaction(async (tx) => {
    await tx.projectDistrict.deleteMany({ where: { projectId } });
    await tx.projectDistrict.createMany({ data: districtIds.map((districtId) => ({ projectId, districtId })) });
    await record(tx, projectId, access.portalUserId, 'DISTRICTS_SET', { districtIds });
  });
  return getProject(access, projectId);
}

/** Who to tell about a newly approved project: its chapter, or every Volunteer for a national project. */
/** Volunteers of other clubs who chose this project's club as their interest university. */
async function interestedIn(project: ProjectScope): Promise<string[]> {
  if (project.isNational || !project.clubId) return [];
  const rows = await prisma.profile.findMany({
    where: {
      interestClubId: project.clubId,
      user: { deletedAt: null, status: 'ACTIVE' },
      OR: [{ user: { memberships: { some: { status: 'ACTIVE' }, none: { status: 'ACTIVE', clubId: project.clubId } } } }, { independentAt: { not: null } }],
    },
    select: { userId: true },
  });
  return rows.map((p) => p.userId);
}

async function audienceFor(project: ProjectScope): Promise<string[]> {
  const where = project.isNational
    ? { status: 'ACTIVE' as const }
    : { status: 'ACTIVE' as const, clubId: project.clubId! };
  const rows = await prisma.clubMembership.findMany({ where, select: { userId: true } });
  // National projects are also for Volunteers who take part without a club.
  const without = project.isNational
    ? await prisma.profile.findMany({ where: { ...ACTIVE_WITHOUT_CLUB, user: { deletedAt: null, status: 'ACTIVE' } }, select: { userId: true } })
    : [];
  return [...rows, ...without].map((m) => m.userId);
}

export async function updateDraft(access: PortalAccess, projectId: string, input: ProjectFields & { clearShortNotice?: boolean }) {
  const { clearShortNotice, ...fields } = input;
  const project = await loadForPortal(access, projectId);
  requireLeader(access, project);
  await checkExtraMarks(access, fields, project, project.isNational);
  if (!(EDITABLE as readonly string[]).includes(project.status)) {
    if (access.superAdmin) return editSubmitted(access, project, fields, !!clearShortNotice);
    throw new ConflictError('Approved, pending and completed projects can’t be edited.');
  }
  checkRadius(fields);
  await prisma.$transaction(async (tx) => {
    await tx.project.update({ where: { id: projectId }, data: fieldData(fields) });
    await replaceChildren(tx, projectId, fields);
  });
  return getProject(access, projectId);
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const plain = (v: unknown) => (v instanceof Date ? v.getTime() : v instanceof Prisma.Decimal ? Number(v) : v === '' ? null : v);

/**
 * The super admin edits a project that was already sent, at any stage, and can pick any date. Its status stays.
 * Volunteers going are told when the time or place of a project that hasn't ended changes.
 */
async function editSubmitted(access: PortalAccess, project: ProjectDetail, fields: ProjectFields, clearShortNotice: boolean, now = new Date()) {
  checkRadius(fields);
  const projectId = project.id;
  const { lastSavedStep: _step, ...data } = fieldData(fields);
  const before = project as unknown as Record<string, unknown>;
  const changed = Object.keys(data).filter((k) => !sameJson(plain(before[k]), plain((data as Record<string, unknown>)[k])));
  // Only what really changed is written: check-ins point at their site, so unchanged sites are kept.
  const children: ProjectFields = {};
  if (fields.sites && !sameJson(fields.sites.map(siteKey), project.sites.map(siteView).map(siteKey))) children.sites = fields.sites;
  if (fields.documents && !sameJson(fields.documents.map((d) => [d.fileName, d.url]), project.documents.map((d) => [d.fileName, d.url]))) children.documents = fields.documents;
  changed.push(...Object.keys(children));
  const cleared = clearShortNotice && project.shortNoticeMarks > 0;
  if (!changed.length && !cleared) return getProject(access, projectId);

  const timeMoved = changed.includes('startAt');
  const timeChanged = timeMoved || changed.includes('durationMinutes');
  if (timeMoved && fields.startAt! > now) {
    const [checkIns, report] = await Promise.all([
      prisma.attendance.count({ where: { projectId } }),
      prisma.projectReport.count({ where: { projectId, status: { not: 'DRAFT' } } }),
    ]);
    if (checkIns || report) throw new ConflictError('Volunteers have already checked in, or the report was sent, so this project can’t move to a future date.');
  }
  const notice = timeMoved ? noticeFor(access, project, fields.startAt!, now, false) : {};
  const updated = await prisma.$transaction(async (tx) => {
    // Only from the status that was checked, so an approval or cancellation at the same moment isn't lost.
    const done = await tx.project.updateMany({
      where: { id: projectId, status: project.status },
      data: {
        ...(Object.fromEntries(Object.entries(data).filter(([k]) => changed.includes(k))) as Prisma.ProjectUncheckedUpdateManyInput),
        ...notice,
        ...(cleared ? { shortNoticeMarks: 0, inTimeStartAt: fields.startAt ?? project.startAt } : {}),
      },
    });
    if (!done.count) throw new ConflictError('This project was just changed. Reload the page and try again.');
    await replaceChildren(tx, projectId, children);
    const p = await tx.project.findUniqueOrThrow({ where: { id: projectId } });
    // Details may have been missing already (older projects); an edit must not remove any more.
    const had = missingForSubmit(project);
    const missing = missingForSubmit(p).filter((m) => !had.includes(m));
    if (missing.length) throw new BadRequestError(`Please fill in: ${missing.join(', ')}.`);
    if (timeChanged) await tx.projectReminder.deleteMany({ where: { projectId, kind: { in: TIME_KINDS } } });
    await record(tx, projectId, access.portalUserId, 'EDITED', {
      fields: [...changed, ...(cleared ? ['shortNoticeMarks'] : [])],
      ...(timeMoved ? { from: project.startAt, to: fields.startAt } : {}),
      ...(changed.includes('extraMarks') ? { extraMarksFrom: project.extraMarks, extraMarksTo: fields.extraMarks } : {}),
    });
    return p;
  });
  logger.info(`Project ${projectId} edited by super admin ${access.portalUserId}`);
  const what = {
    time: timeChanged,
    place: changed.some((k) => ['locationName', 'latitude', 'longitude'].includes(k)),
    link: changed.includes('meetingUrl'),
  };
  const end = endOf(updated);
  if (updated.status === 'APPROVED' && end && end > now && (what.time || what.place || what.link)) await tellScheduleChanged(project, updated, what);
  await notifyProjectLeaders(project, 'PROJECT_REVIEWED', {
    title: 'Project edited by head office',
    body: `${updated.title} was edited. Open it to see the details.`,
    link: `/projects/view/?id=${projectId}`,
  });
  return getProject(access, projectId);
}

function siteKey(s: { name: string; latitude: number; longitude: number; checkInRadiusM: number }) {
  return [s.name, s.latitude, s.longitude, s.checkInRadiusM];
}

/** Everything the District Director needs must be filled in before submitting. */
export function missingForSubmit(p: Project): string[] {
  const missing: string[] = [];
  const need = (ok: unknown, field: string) => {
    if (ok === null || ok === undefined || ok === '' || (Array.isArray(ok) && ok.length === 0)) missing.push(field);
  };
  need(p.title, 'title');
  need(p.coverUrl, 'coverUrl');
  need(p.description, 'description');
  need(p.format, 'format');
  need(p.sdgGoals, 'sdgGoals');
  need(p.startAt, 'startAt');
  need(p.durationMinutes, 'durationMinutes');
  need(p.expectedParticipants, 'expectedParticipants');
  if (p.format === 'IN_PERSON') {
    need(p.locationName, 'locationName');
    need(p.latitude, 'latitude');
    need(p.longitude, 'longitude');
    need(p.checkInRadiusM, 'checkInRadiusM');
  }
  if (p.format === 'IN_PERSON' && p.separateCheckOut) {
    need(p.checkOutLocationName, 'checkOutLocationName');
    need(p.checkOutLatitude, 'checkOutLatitude');
    need(p.checkOutLongitude, 'checkOutLongitude');
    need(p.checkOutRadiusM, 'checkOutRadiusM');
  }
  if (p.format === 'ONLINE') need(p.meetingUrl, 'meetingUrl');
  return missing;
}

/**
 * Sends the project for review. When the national team sends a national project there is nobody
 * above them to ask, so it's published straight away.
 */
export async function submitForReview(access: PortalAccess, projectId: string, now = new Date()) {
  const project = await loadForPortal(access, projectId);
  requireLeader(access, project);
  if (!(EDITABLE as readonly string[]).includes(project.status)) {
    throw new ConflictError('This project has already been sent.');
  }
  const missing = missingForSubmit(project);
  if (missing.length) throw new BadRequestError(`Please fill in: ${missing.join(', ')}.`);
  // The super admin can pick any date, also today or one that has passed.
  if (!access.superAdmin && project.startAt! <= now) throw new BadRequestError('Pick a date and time in the future.');
  const notice = noticeFor(access, project, project.startAt!, now, true);
  if (project.isNational && access.national) {
    await prisma.project.update({ where: { id: projectId }, data: notice });
    await publish(access, project, project.suggestedPoints, 'PUBLISHED', now);
    return getProject(access, projectId);
  }
  const resubmit = project.status !== 'DRAFT';
  await prisma.$transaction(async (tx) => {
    await tx.project.update({ where: { id: projectId }, data: { status: 'PENDING_REVIEW', submittedAt: now, ...notice } });
    await record(tx, projectId, access.portalUserId, resubmit ? 'RESUBMITTED' : 'SUBMITTED', notice.shortNoticeMarks ? { shortNoticeMarks: notice.shortNoticeMarks } : undefined);
  });
  logger.info(`Project ${projectId} sent for review`);
  const waiting = project.partners.filter((l) => l.status === 'PENDING' && l.partnerId).length;
  await notifyProjectReviewers(project, 'PROJECT_SUBMITTED', {
    title: resubmit ? 'Project sent again for review' : 'New project sent for review',
    body: `${project.title} · ${organiserName(project)}. ${daysOfNotice(project.startAt!, now) < MIN_DAYS_BEFORE_EVENT ? `It is soon: ${when(project.startAt!)}. ` : ''}Approve or reject it.${waiting ? ` It also has ${waiting === 1 ? 'a partner' : `${waiting} partners`} to approve.` : ''}`,
    link: `/projects/view/?id=${projectId}`,
  });
  return getProject(access, projectId);
}

export async function withdraw(access: PortalAccess, projectId: string) {
  const project = await loadForPortal(access, projectId);
  requireLeader(access, project);
  if (project.status !== 'PENDING_REVIEW') throw new ConflictError('Only projects waiting for review can be withdrawn.');
  await prisma.$transaction(async (tx) => {
    await tx.project.update({ where: { id: projectId }, data: { status: 'WITHDRAWN' } });
    await record(tx, projectId, access.portalUserId, 'WITHDRAWN');
  });
  return getProject(access, projectId);
}

export async function deleteProject(access: PortalAccess, projectId: string) {
  const project = await loadForPortal(access, projectId);
  requireLeader(access, project);
  if (!(EDITABLE as readonly string[]).includes(project.status)) {
    throw new ConflictError('Only drafts, rejected and withdrawn projects can be deleted.');
  }
  await prisma.project.update({ where: { id: projectId }, data: { deletedAt: new Date() } });
}

// ---------- District Director: review ----------

export async function approve(access: PortalAccess, projectId: string, input: { fixedPoints?: number | null } = {}, now = new Date()) {
  const project = await loadForPortal(access, projectId);
  requireReviewer(access, project);
  if (project.status !== 'PENDING_REVIEW') throw new ConflictError('This project is not waiting for review.');
  // The super admin can also approve one that is happening now or has ended.
  if (!access.superAdmin && project.startAt && project.startAt <= now) {
    throw new ConflictError('The event date has passed. You can only reject it, so the leader can pick a new date.');
  }
  // The reviewer sets the points; without a choice the creator's suggestion stands.
  await publish(access, project, input.fixedPoints !== undefined ? input.fixedPoints : project.suggestedPoints, 'APPROVED', now);
  return getProject(access, projectId);
}

/** Puts a project live in the app and tells whoever runs it and the Volunteers it's for. */
async function publish(access: PortalAccess, project: ProjectDetail, points: number | null, event: 'APPROVED' | 'PUBLISHED', now: Date) {
  const projectId = project.id;
  const fixedPoints = policyOf(project).allowsFixedPoints ? points : null;
  await prisma.$transaction(async (tx) => {
    // Only from the status that was checked, so a double click can't publish (and alert everyone) twice.
    const done = await tx.project.updateMany({
      where: { id: projectId, status: project.status },
      data: { status: 'APPROVED', approvedAt: now, fixedPoints, ...(event === 'PUBLISHED' ? { submittedAt: now } : {}) },
    });
    if (!done.count) throw new ConflictError('This project was just changed. Reload the page and try again.');
    await tx.projectReview.create({ data: { projectId, reviewerId: access.portalUserId, approved: true } });
    await record(tx, projectId, access.portalUserId, event, fixedPoints !== null ? { fixedPoints } : undefined);
    // ZPERS: the proposal and its objectives become the approved originals.
    await lockProposal(tx, projectId, now);
  });
  logger.info(`Project ${projectId} ${event.toLowerCase()} by ${access.portalUserId}`);
  await notifyProjectLeaders(project, 'PROJECT_REVIEWED', {
    title: 'Project approved',
    body: `${project.title} is approved${endOf(project)! > now ? ' and now open for RSVPs' : ''}.`,
    link: `/projects/view/?id=${projectId}`,
  });
  // Added after it took place: nothing left for Volunteers to join.
  const end = endOf(project);
  if (end && end <= now) return;
  await notifyVolunteers(await audienceFor(project), 'NEW_PROJECT', {
    title: project.isNational ? 'New national project' : 'New project in your club',
    body: `${project.title}${project.isNational ? `, organised by ${NATIONAL_ORGANISER}` : ''}. RSVP to save your spot.`,
    link: `project:${projectId}`,
  });
  const interested = await interestedIn(project);
  if (interested.length) {
    const club = await prisma.club.findUnique({ where: { id: project.clubId! }, select: { name: true } });
    await notifyVolunteers(interested, 'NEW_PROJECT', {
      title: 'New project at your interest university',
      body: `${project.title}, by ${club?.name}. RSVP to save your spot.`,
      link: `project:${projectId}`,
    });
  }
}

/** The reviewer changes the project's points (any time before its report is approved). */
export async function setPoints(access: PortalAccess, projectId: string, fixedPoints: number | null) {
  const project = await loadForPortal(access, projectId);
  requireReviewer(access, project);
  const report = await prisma.projectReport.findUnique({ where: { projectId }, select: { status: true } });
  if (report?.status === 'APPROVED') throw new ConflictError('Points have already been added for this project.');
  if (!policyOf(project).allowsFixedPoints) throw new ConflictError('This project gives 1 mark a minute, so a set number of points can’t be used.');
  await prisma.$transaction(async (tx) => {
    await tx.project.update({ where: { id: projectId }, data: { fixedPoints } });
    await record(tx, projectId, access.portalUserId, 'POINTS_SET', { fixedPoints });
  });
  return getProject(access, projectId);
}

export async function reject(access: PortalAccess, projectId: string, reason: ProjectRejectReason, note: string) {
  const project = await loadForPortal(access, projectId);
  requireReviewer(access, project);
  if (project.status !== 'PENDING_REVIEW') throw new ConflictError('This project is not waiting for review.');
  await prisma.$transaction(async (tx) => {
    await tx.project.update({ where: { id: projectId }, data: { status: 'REJECTED' } });
    await tx.projectReview.create({ data: { projectId, reviewerId: access.portalUserId, approved: false, reason, note } });
    await record(tx, projectId, access.portalUserId, 'REJECTED', { reason, note });
  });
  await notifyProjectLeaders(project, 'PROJECT_REVIEWED', {
    title: 'Project not approved',
    body: `${project.title} needs changes before it can go live.${note ? ` Note: ${note}` : ''}`,
    link: `/projects/view/?id=${projectId}`,
  });
  return getProject(access, projectId);
}

// ---------- leader: after approval ----------

/** Can't be undone. Volunteers who RSVP'd going are told (this alert is always on). */
export async function cancel(access: PortalAccess, projectId: string, reason: ProjectCancelReason, note: string, now = new Date()) {
  const project = await loadForPortal(access, projectId);
  requireLeader(access, project);
  const status = displayStatus(project, now);
  if (status !== 'APPROVED' && status !== 'LIVE') throw new ConflictError('Only approved projects that haven’t ended can be cancelled.');
  await prisma.$transaction(async (tx) => {
    await tx.project.update({
      where: { id: projectId },
      data: { status: 'CANCELLED', cancelledAt: now, cancelReason: reason, cancelNote: note },
    });
    await record(tx, projectId, access.portalUserId, 'CANCELLED', { reason, note });
  });
  await refreshProjectCheckIns(projectId);
  const going = await prisma.rsvp.findMany({ where: { projectId, status: 'GOING' }, select: { userId: true } });
  await notifyVolunteers(going.map((r) => r.userId), 'PROJECT_CANCELLED', {
    title: 'Project cancelled',
    body: `${project.title} has been cancelled.${note ? ` ${note}` : ''}`,
    link: `project:${projectId}`,
  });
  return getProject(access, projectId);
}

export interface ScheduleChange {
  startAt?: Date;
  durationMinutes?: number;
  locationName?: string;
  latitude?: number;
  longitude?: number;
  meetingUrl?: string;
  note?: string;
}

/**
 * Change the time or place of an approved project before it starts. No new review (Claude's choice):
 * the District Director is told and can cancel it if the change isn't acceptable. Volunteers going
 * are told (always-on alert) and get their reminders again for the new time.
 */
export async function changeSchedule(access: PortalAccess, projectId: string, change: ScheduleChange, now = new Date()) {
  const project = await loadForPortal(access, projectId);
  requireLeader(access, project);
  if (displayStatus(project, now) !== 'APPROVED') throw new ConflictError('Only approved projects that haven’t started can be changed.');
  if (!access.superAdmin && change.startAt && change.startAt.getTime() <= now.getTime()) throw new BadRequestError('Pick a time in the future.');
  if (project.format === 'ONLINE' && (change.latitude !== undefined || change.longitude !== undefined || change.locationName !== undefined)) {
    throw new BadRequestError('Online projects have a meeting link, not a place.');
  }
  if (project.format !== 'ONLINE' && change.meetingUrl !== undefined) throw new BadRequestError('Only online projects have a meeting link.');
  const data = {
    ...(change.startAt ? { startAt: change.startAt } : {}),
    ...(change.durationMinutes ? { durationMinutes: change.durationMinutes } : {}),
    ...(change.locationName !== undefined ? { locationName: change.locationName.trim() } : {}),
    ...(change.latitude !== undefined ? { latitude: change.latitude } : {}),
    ...(change.longitude !== undefined ? { longitude: change.longitude } : {}),
    ...(change.meetingUrl !== undefined ? { meetingUrl: change.meetingUrl.trim() } : {}),
  };
  const timeMoved = !!change.startAt && change.startAt.getTime() !== project.startAt?.getTime();
  // Moving it earlier, to less than 7 days from now, costs the same marks as sending it late.
  const notice = timeMoved ? noticeFor(access, project, change.startAt!, now, false) : {};
  const changed = Object.entries(data).filter(([k, v]) => {
    const old = (project as unknown as Record<string, unknown>)[k];
    if (old instanceof Date && v instanceof Date) return old.getTime() !== v.getTime();
    if (old !== null && typeof old === 'object') return Number(old) !== v; // Decimal
    return old !== v;
  });
  if (!changed.length) throw new BadRequestError('Nothing changed.');
  const updated = await prisma.$transaction(async (tx) => {
    const p = await tx.project.update({ where: { id: projectId }, data: { ...data, ...notice } });
    // Reminders go out again for the new time.
    if (timeMoved || change.durationMinutes) await tx.projectReminder.deleteMany({ where: { projectId, kind: { in: TIME_KINDS } } });
    await record(tx, projectId, access.portalUserId, 'SCHEDULE_CHANGED', {
      fields: changed.map(([k]) => k),
      ...(timeMoved ? { from: project.startAt, to: change.startAt } : {}),
      note: change.note?.trim() || null,
    });
    return p;
  });
  const end = endOf(updated);
  // Moved into the past by the super admin: nothing left to come to.
  if (end && end <= now) return getProject(access, projectId);
  await tellScheduleChanged(
    project,
    updated,
    { time: timeMoved || !!change.durationMinutes, place: change.locationName !== undefined || change.latitude !== undefined, link: change.meetingUrl !== undefined },
    change.note,
  );
  return getProject(access, projectId);
}

/** Tells Volunteers going, and whoever looks after the project, its new time or place. */
async function tellScheduleChanged(project: ProjectDetail, updated: Project, changed: { time: boolean; place: boolean; link: boolean }, note?: string) {
  const projectId = project.id;
  const what = [
    changed.time ? `now ${when(updated.startAt!)}` : null,
    changed.place ? `meet at ${updated.locationName ?? 'the new place'}` : null,
    changed.link ? 'new meeting link on the project page' : null,
  ]
    .filter(Boolean)
    .join(', ');
  const going = await prisma.rsvp.findMany({ where: { projectId, status: 'GOING' }, select: { userId: true } });
  await notifyVolunteers(going.map((r) => r.userId), 'PROJECT_CHANGED', {
    title: `Changed: ${updated.title}`,
    body: `${what}.${note?.trim() ? ` ${note.trim()}` : ''}`,
    link: `project:${projectId}`,
  });
  await notifyProjectOverseers(project, 'PROJECT_CHANGED', {
    title: `${project.title} was changed`,
    body: `${organiserName(project)}: ${what}. Cancel it from the project page if this isn’t acceptable.`,
    link: `/projects/view/?id=${projectId}`,
  });
}

export async function setRsvpClosed(access: PortalAccess, projectId: string, closed: boolean) {
  const project = await loadForPortal(access, projectId);
  requireLeader(access, project);
  if (displayStatus(project) !== 'APPROVED') throw new ConflictError('RSVP can only be changed before the project starts.');
  await prisma.$transaction(async (tx) => {
    await tx.project.update({ where: { id: projectId }, data: { rsvpClosed: closed } });
    await record(tx, projectId, access.portalUserId, closed ? 'RSVP_CLOSED' : 'RSVP_OPENED');
  });
  return getProject(access, projectId);
}

/** Committee picker: active Volunteers of the chapter; for a national project of any chapter, or without a club. */
export async function searchVolunteers(access: PortalAccess, projectId: string, q?: string) {
  const project = await loadForPortal(access, projectId);
  const matching: Prisma.UserWhereInput = q
    ? { OR: [{ email: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }, { profile: { name: { contains: q, mode: 'insensitive' } } }] }
    : {};
  const include = { memberships: verifiedMemberships, profile: true } as const;
  const [rows, noClub] = await Promise.all([
    prisma.clubMembership.findMany({
      where: { status: 'ACTIVE', ...(project.clubId ? { clubId: project.clubId } : {}), user: matching },
      include: { user: { include }, club: { select: { name: true } } },
      orderBy: { joinedAt: 'desc' },
      take: 8,
    }),
    project.clubId
      ? []
      : prisma.user.findMany({
          where: { ...matching, deletedAt: null, status: 'ACTIVE', profile: { is: ACTIVE_WITHOUT_CLUB }, memberships: { none: { status: { in: ['ACTIVE', 'SUSPENDED'] } } } },
          include,
          orderBy: { createdAt: 'desc' },
          take: 8,
        }),
  ]);
  const view = (user: (typeof rows)[number]['user'], membershipId: string | null, clubName: string) => ({
    membershipId,
    userId: user.id,
    name: user.profile?.name ?? null,
    email: user.email,
    phone: user.phone,
    photoUrl: user.profile?.imageUrl ?? null,
    verified: isVerified(user),
    clubName,
  });
  return { items: [...rows.map((m) => view(m.user, m.id, m.club.name)), ...noClub.map((u) => view(u, null, 'No club'))] };
}

// ---------- portal reads ----------

export async function getProject(access: PortalAccess, projectId: string) {
  return toPortalDto(await loadForPortal(access, projectId));
}

export type PortalTab = 'ALL' | 'UPCOMING' | 'LIVE' | 'PAST' | 'DRAFTS' | 'WAITING';

export async function listForPortal(
  access: PortalAccess,
  query: { tab?: PortalTab; clubId?: string; clubs?: ClubSide; districtId?: string; national?: boolean; format?: ProjectFormat; q?: string; month?: string; page: number; pageSize: number },
  now = new Date(),
) {
  // A club asked for by id is shown whichever side it is on.
  const scope: Prisma.ProjectWhereInput = { AND: [visibleProjectsWhere(access), query.clubId ? {} : projectSideWhere(query.clubs)] };
  // Drafts only for the chapter's own leaders (or a national project's heads and the national team).
  const draftsVisible: Prisma.ProjectWhereInput = access.superAdmin
    ? {}
    : {
        OR: [
          { status: { not: 'DRAFT' } },
          { clubId: { in: access.clubIds } },
          { id: { in: access.projectIds } },
          ...(access.national ? [{ isNational: true }] : []),
        ],
      };

  // National projects wait for the national team, not for District Directors.
  const waitingWhere: Prisma.ProjectWhereInput = { status: 'PENDING_REVIEW', ...(access.national ? {} : { isNational: false }) };
  const tab = query.tab ?? 'ALL';
  const tabWhere: Record<PortalTab, Prisma.ProjectWhereInput> = {
    ALL: {},
    DRAFTS: { status: 'DRAFT' },
    WAITING: waitingWhere,
    UPCOMING: { status: { in: ['APPROVED', 'PENDING_REVIEW'] }, startAt: { gt: now } },
    // Narrowed to "now inside start..end" below.
    LIVE: { status: 'APPROVED', startAt: { lte: now } },
    PAST: { OR: [{ status: 'APPROVED', startAt: { lte: now } }, { status: { in: ['CANCELLED', 'SUSPENDED'] } }] },
  };

  let monthWhere: Prisma.ProjectWhereInput = {};
  if (query.month) {
    const [y, m] = query.month.split('-').map(Number);
    monthWhere = { startAt: { gte: new Date(Date.UTC(y, m - 1, 1)), lt: new Date(Date.UTC(y, m, 1)) } };
  }

  const where: Prisma.ProjectWhereInput = {
    deletedAt: null,
    AND: [scope, draftsVisible, tabWhere[tab], monthWhere],
    ...(query.clubId ? { clubId: query.clubId } : {}),
    ...(query.national ? { isNational: true } : {}),
    ...(query.districtId
      ? { OR: [{ club: { districtId: query.districtId } }, { districts: { some: { districtId: query.districtId } } }] }
      : {}),
    ...(query.format ? { format: query.format } : {}),
    ...(query.q ? { title: { contains: query.q, mode: 'insensitive' as const } } : {}),
  };

  const rows = await prisma.project.findMany({
    where,
    include: detailInclude,
    // Review queue: soonest event first (DD journey 2).
    orderBy: tab === 'WAITING' ? { startAt: 'asc' } : [{ startAt: 'desc' }, { updatedAt: 'desc' }],
  });
  const going = await goingCounts(rows.map((p) => p.id));
  const reports = await reportStatuses(rows.filter((p) => displayStatus(p, now) === 'COMPLETED'), now);
  let items = rows.map((p) => ({ ...toPortalDto(p, now), rsvpCount: going.get(p.id) ?? 0, reportStatus: reports.get(p.id) ?? null }));
  if (tab === 'LIVE') items = items.filter((p) => p.status === 'LIVE');
  if (tab === 'PAST') items = items.filter((p) => p.status === 'COMPLETED' || p.status === 'CANCELLED' || p.status === 'SUSPENDED');

  const waitingForReview = await prisma.project.count({ where: { deletedAt: null, AND: [scope, waitingWhere] } });
  const start = (query.page - 1) * query.pageSize;
  return {
    items: items.slice(start, start + query.pageSize).map(({ history: _h, ...rest }) => rest),
    total: items.length,
    page: query.page,
    pageSize: query.pageSize,
    waitingForReview,
  };
}

// ---------- volunteer app ----------

export function toVolunteerDto(p: ProjectDetail, myClubId: string | null, now = new Date()) {
  const full = toPortalDto(p, now);
  const minuteMarks = full.markingPolicy !== HOURLY_POLICY && full.format !== 'ONLINE';
  const extraMarks = minuteMarks ? full.extraMarks : 0;
  return {
    id: full.id,
    status: full.status,
    title: full.title,
    coverUrl: full.coverUrl,
    description: full.description,
    format: full.format,
    sdgGoals: full.sdgGoals,
    startAt: full.startAt,
    endAt: full.endAt,
    durationMinutes: full.durationMinutes,
    locationName: full.locationName,
    latitude: full.latitude,
    longitude: full.longitude,
    checkInRadiusM: full.checkInRadiusM,
    sites: full.sites,
    // Trail: check out at the finish point.
    separateCheckOut: full.separateCheckOut,
    checkOutPoint: full.checkOutPoint,
    // Points for attending: a set number, or null for pointsPerHour. App versions up to 2.0.2 don't know
    // pointsPerHour and would show 10 an hour, so newer projects also send their full marks here.
    fixedPoints: minuteMarks ? (full.durationMinutes ?? 0) + extraMarks : full.fixedPoints,
    // With extra marks the total isn't 1 a minute. The app works out the total itself for version 2, so these
    // projects are sent as version 1: every app version then shows fixedPoints, "Set by the national team".
    markingPolicy: extraMarks ? HOURLY_POLICY : full.markingPolicy,
    pointsPerHour: policyOf(full).pointsPerHour,
    expectedParticipants: full.expectedParticipants,
    causes: full.causes,
    skillsNeeded: full.skillsNeeded,
    maxVolunteers: full.maxVolunteers,
    familyFriendly: full.familyFriendly,
    transportProvided: full.transportProvided,
    transportNote: full.transportNote,
    rsvpClosed: full.rsvpClosed,
    partners: full.partners.filter((x) => x.status === 'APPROVED'),
    // Organizing committee with contact numbers (shown on the project page).
    committee: full.committee,
    club: full.club,
    district: full.district,
    // "Hosted by" tag when it's another club's project.
    hostedByOtherClub: !p.isNational && myClubId !== null && p.clubId !== myClubId,
    isNational: p.isNational,
    // Shown as "Organised by …".
    organiser: full.organiser,
    districts: full.districts,
    cancelReason: full.cancelReason,
    cancelNote: full.cancelNote,
    suspendedAt: full.suspendedAt,
    suspendReason: full.suspendReason,
    // Lists never carry the meeting link; the detail shows it once the volunteer is going.
    meetingUrl: null as string | null,
  };
}

async function myClubId(userId: string): Promise<{ clubId: string; districtId: string } | null> {
  const m = await prisma.clubMembership.findFirst({
    where: { userId, status: { in: ['ACTIVE', 'SUSPENDED'] } },
    include: { club: { select: { districtId: true } } },
  });
  return m ? { clubId: m.clubId, districtId: m.club.districtId } : null;
}

export async function listForVolunteer(
  userId: string,
  query: { when?: 'UPCOMING' | 'PAST'; where?: 'MY_CLUB' | 'INTEREST' | 'DISTRICT' | 'ALL'; districtId?: string; from?: Date; to?: Date; format?: ProjectFormat; q?: string },
  now = new Date(),
) {
  const mine = await myClubId(userId);
  const where = query.where ?? 'MY_CLUB';
  // Without a club (independent, or waiting for a school club) every project is theirs to join.
  const anywhere = !mine && where === 'MY_CLUB' && !!(await noClubStateOf(userId));
  if (!mine && where === 'MY_CLUB' && !anywhere) return [];

  const interestClubId =
    where === 'MY_CLUB' || where === 'INTEREST'
      ? (await prisma.profile.findUnique({ where: { userId }, select: { interestClubId: true } }))?.interestClubId
      : null;
  if (where === 'INTEREST' && !interestClubId) return [];

  const place: Prisma.ProjectWhereInput =
    where === 'INTEREST'
      ? { clubId: interestClubId }
      : anywhere
      ? {}
      : where === 'MY_CLUB'
      ? // My club's projects and my interest university's, plus national projects (open to Volunteers
        // of every chapter and district).
        { OR: [{ clubId: mine!.clubId }, ...(interestClubId ? [{ clubId: interestClubId }] : []), { isNational: true }] }
      : where === 'DISTRICT'
        ? (() => {
            const districtId = query.districtId ?? mine?.districtId ?? '00000000-0000-0000-0000-000000000000';
            return { OR: [{ club: { districtId } }, { isNational: true }] };
          })()
        : {};
  const rows = await prisma.project.findMany({
    where: {
      deletedAt: null,
      // Suspended projects stay in Past (in red) but never show as upcoming.
      status: { in: ['APPROVED', 'CANCELLED', 'SUSPENDED'] },
      ...place,
      ...(query.format ? { format: query.format } : {}),
      ...(query.q ? { title: { contains: query.q, mode: 'insensitive' as const } } : {}),
      // Rough cut in the database (no event runs longer than a day); exact end check below.
      AND: [
        (query.when ?? 'UPCOMING') === 'UPCOMING'
          ? { startAt: { gt: new Date(now.getTime() - DAY_MS) } }
          : { startAt: { lte: now } },
        query.from || query.to ? { startAt: { gte: query.from, lte: query.to } } : {},
      ],
    },
    include: detailInclude,
    orderBy: { startAt: (query.when ?? 'UPCOMING') === 'UPCOMING' ? 'asc' : 'desc' },
  });
  const myRsvps = await prisma.rsvp.findMany({ where: { userId, projectId: { in: rows.map((p) => p.id) } } });
  const rsvpBy = new Map(myRsvps.map((r) => [r.projectId, r.status]));
  const going = await goingCounts(rows.map((p) => p.id));
  const items = rows.map((p) => ({
    ...toVolunteerDto(p, mine?.clubId ?? null, now),
    myRsvp: rsvpBy.get(p.id) ?? null,
    goingCount: going.get(p.id) ?? 0,
  }));
  return (query.when ?? 'UPCOMING') === 'UPCOMING'
    ? items.filter((p) => (p.status === 'APPROVED' || p.status === 'LIVE' || p.status === 'CANCELLED') && p.endAt && p.endAt > now)
    : items.filter((p) => p.status === 'COMPLETED' || ((p.status === 'CANCELLED' || p.status === 'SUSPENDED') && p.endAt && p.endAt <= now));
}

export async function getForVolunteer(userId: string, projectId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, deletedAt: null, status: { in: ['APPROVED', 'CANCELLED', 'SUSPENDED'] } },
    include: detailInclude,
  });
  if (!project) throw new NotFoundError('Project not found.');
  const mine = await myClubId(userId);
  const event = calendarEvent(project);
  return {
    ...toVolunteerDto(project, mine?.clubId ?? null),
    ...(await myParticipation(userId, project)),
    // Add to calendar: Google Calendar link, or the .ics file (Apple Calendar, Outlook) at GET /projects/:id/calendar.ics.
    calendar: event ? { googleUrl: googleCalendarUrl(event), icsPath: `/projects/${project.id}/calendar.ics` } : null,
  };
}

/** .ics file for "Add to calendar" (approved projects only). */
export async function projectIcs(projectId: string) {
  const project = await prisma.project.findFirst({ where: { id: projectId, deletedAt: null, status: 'APPROVED' } });
  if (!project) throw new NotFoundError('Project not found.');
  const event = calendarEvent(project);
  if (!event) throw new NotFoundError('This project has no date yet.');
  return { filename: `${(project.title ?? 'project').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.ics`, ics: icsFor(event) };
}
