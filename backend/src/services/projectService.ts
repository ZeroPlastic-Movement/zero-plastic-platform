import { projectPartnerView } from './partnerService';
import { committeeInclude, committeeView } from './committeeService';
import { Prisma, Project, ProjectCancelReason, ProjectFormat, ProjectRejectReason } from '@prisma/client';
import { prisma } from '../config/prisma';
import { PortalAccess, canManageClub, isDistrictLevel } from './portalAccess';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { goingCounts, myParticipation } from './participationService';
import { reportStatuses } from './reportService';
import { notifyClubLeaders, notifyDistrictTeam, notifyVolunteers } from './notificationService';

// Projects (design: chapter leader journeys 2-4, District Director journey 2,
// volunteer journey 2). Leaders draft and submit; District Directors approve or reject.

export const MIN_DAYS_BEFORE_EVENT = 7;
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
  | 'CANCELLED';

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
  meetingUrl?: string;
  expectedParticipants?: number;
  lastSavedStep?: number;
  documents?: Array<{ fileName: string; url: string }>;
  suggestedPoints?: number | null;
  sites?: Array<{ name: string; latitude: number; longitude: number; checkInRadiusM: number }>;
}

const detailInclude = {
  club: { select: { id: true, name: true, type: true, districtId: true, district: { select: { id: true, name: true } } } },
  partners: { orderBy: { sortOrder: 'asc' as const } },
  documents: { orderBy: { createdAt: 'asc' as const } },
  sites: { orderBy: { sortOrder: 'asc' as const } },
  reviews: { orderBy: { createdAt: 'asc' as const } },
  history: { orderBy: { createdAt: 'asc' as const } },
  committee: committeeInclude,
} satisfies Prisma.ProjectInclude;

type ProjectDetail = Prisma.ProjectGetPayload<{ include: typeof detailInclude }>;

function toPortalDto(p: ProjectDetail, now = new Date()) {
  const status = displayStatus(p, now);
  const daysToEvent = p.startAt ? Math.ceil((p.startAt.getTime() - now.getTime()) / DAY_MS) : null;
  return {
    id: p.id,
    status,
    club: { id: p.club.id, name: p.club.name, type: p.club.type },
    district: p.club.district,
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
    meetingUrl: p.meetingUrl,
    expectedParticipants: p.expectedParticipants,
    lastSavedStep: p.lastSavedStep,
    rsvpClosed: p.rsvpClosed,
    submittedAt: p.submittedAt,
    approvedAt: p.approvedAt,
    cancelledAt: p.cancelledAt,
    cancelReason: p.cancelReason,
    cancelNote: p.cancelNote,
    // Portal sees every link with its status; the app only gets approved ones.
    partners: p.partners.map(projectPartnerView),
    documents: p.documents.map(({ fileName, url }) => ({ fileName, url })),
    sites: p.sites.map(siteView),
    suggestedPoints: p.suggestedPoints,
    fixedPoints: p.fixedPoints,
    latestReview: p.reviews.length ? p.reviews[p.reviews.length - 1] : null,
    // Pending past its date: approve is disabled, only reject (DD journey 2, screen 8).
    datePassed: p.status === 'PENDING_REVIEW' && !!p.startAt && p.startAt <= now,
    daysToEvent,
    resubmitted: p.status === 'PENDING_REVIEW' && p.reviews.some((r) => !r.approved),
    history: p.history.map(({ type, actorId, data, createdAt }) => ({ type, actorId, data, createdAt })),
    committee: p.committee.map(committeeView),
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
  if (!project) throw new NotFoundError('Project not found');
  if (!canManageClub(access, project.club)) throw new ForbiddenError('You can only see projects of your own chapter');
  // District Directors never see drafts (DD journey, status tags).
  const ownClub = access.clubIds.includes(project.clubId);
  if (project.status === 'DRAFT' && !ownClub && !access.superAdmin) throw new NotFoundError('Project not found');
  return project;
}

export function requireLeader(access: PortalAccess, project: { clubId: string }) {
  if (!access.clubIds.includes(project.clubId) && !access.superAdmin) {
    throw new ForbiddenError("Only the chapter's leaders can do this");
  }
}

function requireReviewer(access: PortalAccess, project: { club: { districtId: string } }) {
  if (!isDistrictLevel(access, project.club.districtId)) {
    throw new ForbiddenError('Only the District Director can review projects');
  }
}

function fieldData(fields: ProjectFields): Prisma.ProjectUncheckedUpdateInput {
  const { documents: _d, sites: _s, ...rest } = fields;
  return rest;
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
  const radii = [fields.checkInRadiusM, ...(fields.sites ?? []).map((s) => s.checkInRadiusM)];
  if (radii.some((r) => r !== undefined && (r < MIN_RADIUS_M || r > MAX_RADIUS_M))) {
    throw new BadRequestError(`Check-in radius must be between ${MIN_RADIUS_M} and ${MAX_RADIUS_M} m`);
  }
}

// ---------- leader: create, edit, submit ----------

export async function createDraft(access: PortalAccess, clubId: string, fields: ProjectFields) {
  const club = await prisma.club.findFirst({ where: { id: clubId, deletedAt: null } });
  if (!club) throw new NotFoundError('Chapter not found');
  requireLeader(access, { clubId });
  if (club.status !== 'ACTIVE') throw new ConflictError("A deactivated chapter can't create projects");
  checkRadius(fields);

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

export async function updateDraft(access: PortalAccess, projectId: string, fields: ProjectFields) {
  const project = await loadForPortal(access, projectId);
  requireLeader(access, project);
  if (!(EDITABLE as readonly string[]).includes(project.status)) {
    throw new ConflictError('Approved, pending and completed projects can’t be edited');
  }
  checkRadius(fields);
  await prisma.$transaction(async (tx) => {
    await tx.project.update({ where: { id: projectId }, data: fieldData(fields) });
    await replaceChildren(tx, projectId, fields);
  });
  return getProject(access, projectId);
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
  if (p.format === 'ONLINE') need(p.meetingUrl, 'meetingUrl');
  return missing;
}

export async function submitForReview(access: PortalAccess, projectId: string, now = new Date()) {
  const project = await loadForPortal(access, projectId);
  requireLeader(access, project);
  if (!(EDITABLE as readonly string[]).includes(project.status)) {
    throw new ConflictError('This project has already been sent');
  }
  const missing = missingForSubmit(project);
  if (missing.length) throw new BadRequestError(`Please fill in: ${missing.join(', ')}`);
  if (project.startAt!.getTime() < now.getTime() + MIN_DAYS_BEFORE_EVENT * DAY_MS) {
    throw new BadRequestError(`Projects must be sent at least ${MIN_DAYS_BEFORE_EVENT} days before the event`);
  }
  const resubmit = project.status !== 'DRAFT';
  await prisma.$transaction(async (tx) => {
    await tx.project.update({ where: { id: projectId }, data: { status: 'PENDING_REVIEW', submittedAt: now } });
    await record(tx, projectId, access.portalUserId, resubmit ? 'RESUBMITTED' : 'SUBMITTED');
  });
  logger.info(`Project ${projectId} sent for review`);
  await notifyDistrictTeam(project.club.districtId, 'PROJECT_SUBMITTED', {
    title: resubmit ? 'Project sent again for review' : 'New project sent for review',
    body: `${project.title} · ${project.club.name}. Approve or reject it.`,
    link: `/projects/view/?id=${projectId}`,
  });
  return getProject(access, projectId);
}

export async function withdraw(access: PortalAccess, projectId: string) {
  const project = await loadForPortal(access, projectId);
  requireLeader(access, project);
  if (project.status !== 'PENDING_REVIEW') throw new ConflictError('Only projects waiting for review can be withdrawn');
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
    throw new ConflictError('Only drafts, rejected and withdrawn projects can be deleted');
  }
  await prisma.project.update({ where: { id: projectId }, data: { deletedAt: new Date() } });
}

// ---------- District Director: review ----------

export async function approve(access: PortalAccess, projectId: string, input: { fixedPoints?: number | null } = {}, now = new Date()) {
  const project = await loadForPortal(access, projectId);
  requireReviewer(access, project);
  if (project.status !== 'PENDING_REVIEW') throw new ConflictError('This project is not waiting for review');
  if (project.startAt && project.startAt <= now) {
    throw new ConflictError('The event date has passed. You can only reject it so the leader can pick a new date');
  }
  await prisma.$transaction(async (tx) => {
    // The District Director sets the points; without a choice the creator's suggestion stands.
    const fixedPoints = input.fixedPoints !== undefined ? input.fixedPoints : project.suggestedPoints;
    await tx.project.update({ where: { id: projectId }, data: { status: 'APPROVED', approvedAt: now, fixedPoints } });
    await tx.projectReview.create({ data: { projectId, reviewerId: access.portalUserId, approved: true } });
    await record(tx, projectId, access.portalUserId, 'APPROVED', fixedPoints !== null ? { fixedPoints } : undefined);
  });
  logger.info(`Project ${projectId} approved by ${access.portalUserId}`);
  await notifyClubLeaders(project.clubId, 'PROJECT_REVIEWED', {
    title: 'Project approved',
    body: `${project.title} is approved and now open for RSVPs.`,
    link: `/projects/view/?id=${projectId}`,
  });
  const volunteers = await prisma.clubMembership.findMany({ where: { clubId: project.clubId, status: 'ACTIVE' }, select: { userId: true } });
  await notifyVolunteers(volunteers.map((m) => m.userId), 'NEW_PROJECT', {
    title: 'New project in your club',
    body: `${project.title}. RSVP to save your spot.`,
    link: `project:${projectId}`,
  });
  return getProject(access, projectId);
}

/** District Director changes the project's points (any time before its report is approved). */
export async function setPoints(access: PortalAccess, projectId: string, fixedPoints: number | null) {
  const project = await loadForPortal(access, projectId);
  requireReviewer(access, project);
  const report = await prisma.projectReport.findUnique({ where: { projectId }, select: { status: true } });
  if (report?.status === 'APPROVED') throw new ConflictError('Points are already added for this project');
  await prisma.$transaction(async (tx) => {
    await tx.project.update({ where: { id: projectId }, data: { fixedPoints } });
    await record(tx, projectId, access.portalUserId, 'POINTS_SET', { fixedPoints });
  });
  return getProject(access, projectId);
}

export async function reject(access: PortalAccess, projectId: string, reason: ProjectRejectReason, note: string) {
  const project = await loadForPortal(access, projectId);
  requireReviewer(access, project);
  if (project.status !== 'PENDING_REVIEW') throw new ConflictError('This project is not waiting for review');
  await prisma.$transaction(async (tx) => {
    await tx.project.update({ where: { id: projectId }, data: { status: 'REJECTED' } });
    await tx.projectReview.create({ data: { projectId, reviewerId: access.portalUserId, approved: false, reason, note } });
    await record(tx, projectId, access.portalUserId, 'REJECTED', { reason, note });
  });
  await notifyClubLeaders(project.clubId, 'PROJECT_REVIEWED', {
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
  if (status !== 'APPROVED' && status !== 'LIVE') throw new ConflictError('Only approved projects that haven’t ended can be cancelled');
  await prisma.$transaction(async (tx) => {
    await tx.project.update({
      where: { id: projectId },
      data: { status: 'CANCELLED', cancelledAt: now, cancelReason: reason, cancelNote: note },
    });
    await record(tx, projectId, access.portalUserId, 'CANCELLED', { reason, note });
  });
  const going = await prisma.rsvp.findMany({ where: { projectId, status: 'GOING' }, select: { userId: true } });
  await notifyVolunteers(going.map((r) => r.userId), 'PROJECT_CANCELLED', {
    title: 'Project cancelled',
    body: `${project.title} has been cancelled.${note ? ` ${note}` : ''}`,
    link: `project:${projectId}`,
  });
  return getProject(access, projectId);
}

export async function setRsvpClosed(access: PortalAccess, projectId: string, closed: boolean) {
  const project = await loadForPortal(access, projectId);
  requireLeader(access, project);
  if (displayStatus(project) !== 'APPROVED') throw new ConflictError('RSVP can only be changed before the project starts');
  await prisma.$transaction(async (tx) => {
    await tx.project.update({ where: { id: projectId }, data: { rsvpClosed: closed } });
    await record(tx, projectId, access.portalUserId, closed ? 'RSVP_CLOSED' : 'RSVP_OPENED');
  });
  return getProject(access, projectId);
}

// ---------- portal reads ----------

export async function getProject(access: PortalAccess, projectId: string) {
  return toPortalDto(await loadForPortal(access, projectId));
}

export type PortalTab = 'ALL' | 'UPCOMING' | 'LIVE' | 'PAST' | 'DRAFTS' | 'WAITING';

export async function listForPortal(
  access: PortalAccess,
  query: { tab?: PortalTab; clubId?: string; districtId?: string; format?: ProjectFormat; q?: string; month?: string; page: number; pageSize: number },
  now = new Date(),
) {
  const scope: Prisma.ProjectWhereInput = access.national
    ? {}
    : { OR: [{ clubId: { in: access.clubIds } }, { club: { districtId: { in: access.districtIds } } }] };
  // Drafts only for the chapter's own leaders.
  const draftsVisible: Prisma.ProjectWhereInput = access.superAdmin
    ? {}
    : { OR: [{ status: { not: 'DRAFT' } }, { clubId: { in: access.clubIds } }] };

  const tab = query.tab ?? 'ALL';
  const tabWhere: Record<PortalTab, Prisma.ProjectWhereInput> = {
    ALL: {},
    DRAFTS: { status: 'DRAFT' },
    WAITING: { status: 'PENDING_REVIEW' },
    UPCOMING: { status: { in: ['APPROVED', 'PENDING_REVIEW'] }, startAt: { gt: now } },
    // Narrowed to "now inside start..end" below.
    LIVE: { status: 'APPROVED', startAt: { lte: now } },
    PAST: { OR: [{ status: 'APPROVED', startAt: { lte: now } }, { status: 'CANCELLED' }] },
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
    ...(query.districtId ? { club: { districtId: query.districtId } } : {}),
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
  if (tab === 'PAST') items = items.filter((p) => p.status === 'COMPLETED' || p.status === 'CANCELLED');

  const waitingForReview = await prisma.project.count({ where: { deletedAt: null, status: 'PENDING_REVIEW', AND: [scope] } });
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

function toVolunteerDto(p: ProjectDetail, myClubId: string | null, now = new Date()) {
  const full = toPortalDto(p, now);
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
    // Points for attending: a set number, or null for 10 points an hour.
    fixedPoints: full.fixedPoints,
    expectedParticipants: full.expectedParticipants,
    rsvpClosed: full.rsvpClosed,
    partners: full.partners.filter((x) => x.status === 'APPROVED'),
    // Organizing committee with contact numbers (shown on the project page).
    committee: full.committee,
    club: full.club,
    district: full.district,
    // "Hosted by" tag when it's another club's project.
    hostedByOtherClub: myClubId !== null && p.clubId !== myClubId,
    cancelReason: full.cancelReason,
    cancelNote: full.cancelNote,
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
  query: { when?: 'UPCOMING' | 'PAST'; where?: 'MY_CLUB' | 'DISTRICT' | 'ALL'; districtId?: string; from?: Date; to?: Date; format?: ProjectFormat; q?: string },
  now = new Date(),
) {
  const mine = await myClubId(userId);
  const where = query.where ?? 'MY_CLUB';
  if (!mine && where === 'MY_CLUB') return [];

  const place: Prisma.ProjectWhereInput =
    where === 'MY_CLUB'
      ? { clubId: mine!.clubId }
      : where === 'DISTRICT'
        ? { club: { districtId: query.districtId ?? mine?.districtId ?? '00000000-0000-0000-0000-000000000000' } }
        : {};
  const rows = await prisma.project.findMany({
    where: {
      deletedAt: null,
      status: { in: ['APPROVED', 'CANCELLED'] },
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
    : items.filter((p) => p.status === 'COMPLETED' || (p.status === 'CANCELLED' && p.endAt && p.endAt <= now));
}

export async function getForVolunteer(userId: string, projectId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, deletedAt: null, status: { in: ['APPROVED', 'CANCELLED'] } },
    include: detailInclude,
  });
  if (!project) throw new NotFoundError('Project not found');
  const mine = await myClubId(userId);
  return { ...toVolunteerDto(project, mine?.clubId ?? null), ...(await myParticipation(userId, project)) };
}
