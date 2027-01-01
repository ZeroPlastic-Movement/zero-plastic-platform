import { noClubStateOf, requireNotSuspended } from './noClub';
import { refreshCheckIns } from './volunteerVerificationService';
import { Attendance, Prisma, Project, Rsvp, RsvpStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { rsvpConfirmed } from './reminderService';
import { PortalAccess } from './portalAccess';
import { displayStatus, endOf, loadForPortal, requireLeader } from './projectService';
import { ProjectScope, isProjectLeader } from './projectAccess';
import { policyOf } from './markingPolicy';
import { AppError, BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';

// RSVP and event day (plan section 2, build step 4).
// Volunteers RSVP until the start, check in inside the project's radius, and check out.
// Statuses (Attended, Left early, No-show) come from the attendance row and the project clock,
// so no background job is needed: a volunteer who forgets to check out counts as checked out at the end.

/** Check-in opens this long before the start, so early arrivals can check in. */
export const CHECK_IN_OPENS_MIN = 30;
/** "Join now" for online projects unlocks this long before the start. */
export const JOIN_OPENS_MIN = 15;
/** Checking out this close to the end counts as staying to the end. */
const NEAR_END_MIN = 15;
const MIN = 60 * 1000;
/** Trail projects: check-out at the finish stays open this long after the end time (late walkers). */
export const TRAIL_CHECK_OUT_GRACE_MIN = 120;

export class EarlyCheckOutError extends AppError {
  constructor() {
    super('The project hasn’t ended yet. Confirm to check out early.', 409, 'CONFIRM_EARLY_CHECK_OUT');
  }
}

export type AttendanceStatus =
  | 'CANT_GO'
  | 'GOING' // RSVP'd, project not started or not checked in yet
  | 'CHECKED_IN'
  | 'CHECKED_OUT'
  | 'ATTENDED'
  | 'LEFT_EARLY'
  | 'NO_SHOW'
  // Trail project ended and the Volunteer never checked out at the finish: no points until a leader fixes it.
  | 'NO_CHECK_OUT';

/** Distance in metres between two points (haversine). */
export function distanceMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

type Clock = Pick<Project, 'startAt' | 'durationMinutes' | 'markingPolicy'> & { fixedPoints?: number | null; extraMarks?: number; separateCheckOut?: boolean };

/**
 * When the volunteer counts as checked out: their own check-out, or the end time if they forgot.
 * Trail projects have no automatic check-out: the walk counts only once they check out at the finish
 * (or a leader marks them as finished with "Fix attendance").
 */
function effectiveCheckOut(project: Clock, att: Pick<Attendance, 'checkedOutAt'>, now: Date): Date | null {
  if (att.checkedOutAt) return att.checkedOutAt;
  if (project.separateCheckOut) return null;
  const end = endOf(project);
  return end && now >= end ? end : null;
}

/** Minutes inside the project window, rounded down to the step of the project's marks rules. */
export function attendedMinutes(project: Clock, att: Pick<Attendance, 'checkedInAt' | 'checkedOutAt'>, now = new Date()): number {
  const start = project.startAt;
  const end = endOf(project);
  if (!start || !end) return 0;
  const from = Math.max(att.checkedInAt.getTime(), start.getTime());
  // A trail walker who never checked out at the finish earns nothing until a leader fixes it.
  if (project.separateCheckOut && !att.checkedOutAt && end && now >= end) return 0;
  const out = effectiveCheckOut(project, att, now) ?? now;
  const to = Math.min(out.getTime(), end.getTime());
  if (to <= from) return 0;
  const step = policyOf(project).stepMinutes;
  return Math.floor((to - from) / MIN / step) * step;
}

/**
 * Points for time attended, by the project's marks rules: 1 a minute, or for projects from before 25 Dec 2026
 * 10 an hour unless the District Director set a number of points for the project.
 * Volunteer points (= volunteer hours) come only from in-person projects: people who attend an
 * online webinar or seminar get none. Only its organizing committee earns (see reportService).
 * A national project can have extra marks: all of them for the full time, a share for part of it.
 */
export function pointsFor(
  minutes: number,
  project: { markingPolicy: number; fixedPoints?: number | null; format?: Project['format'] | null; extraMarks?: number; durationMinutes?: number | null },
): number {
  if (minutes <= 0) return 0;
  if (project.format === 'ONLINE') return 0;
  const policy = policyOf(project);
  if (policy.allowsFixedPoints && project.fixedPoints != null) return project.fixedPoints;
  const extra = !policy.allowsFixedPoints && project.extraMarks && project.durationMinutes ? Math.round(project.extraMarks * Math.min(1, minutes / project.durationMinutes)) : 0;
  return Math.round((minutes / 60) * policy.pointsPerHour * 100) / 100 + extra;
}

export function attendanceStatus(
  project: Clock,
  rsvp: Pick<Rsvp, 'status'> | null,
  att: Pick<Attendance, 'checkedOutAt' | 'checkOutType'> | null,
  now = new Date(),
): AttendanceStatus | null {
  const end = endOf(project);
  const ended = !!end && now >= end;
  if (att) {
    if (att.checkOutType === 'EARLY') return ended ? 'LEFT_EARLY' : 'CHECKED_OUT';
    if (project.separateCheckOut && ended && !att.checkedOutAt) return 'NO_CHECK_OUT';
    if (ended) return 'ATTENDED';
    return att.checkedOutAt ? 'CHECKED_OUT' : 'CHECKED_IN';
  }
  if (!rsvp) return null;
  if (rsvp.status === 'CANT_GO') return 'CANT_GO';
  return ended ? 'NO_SHOW' : 'GOING';
}

function attendanceView(project: Clock, att: Attendance | null, now: Date) {
  if (!att) return null;
  const minutes = attendedMinutes(project, att, now);
  return {
    checkedInAt: att.checkedInAt,
    checkedOutAt: effectiveCheckOut(project, att, now),
    checkOutType: att.checkedOutAt ? att.checkOutType : effectiveCheckOut(project, att, now) ? 'AUTO' : null,
    checkOutDistanceM: att.checkOutDistanceM,
    // Where they checked in (portal Monitor map pins).
    checkInLat: att.checkInLat === null ? null : Number(att.checkInLat),
    checkInLng: att.checkInLng === null ? null : Number(att.checkInLng),
    markedByLeader: !!att.markedById,
    distanceM: att.distanceM,
    siteId: att.siteId,
    minutes,
    possiblePoints: pointsFor(minutes, project),
  };
}

// ---------- volunteer app ----------

async function loadForVolunteer(projectId: string) {
  const project = await prisma.project.findFirst({ where: { id: projectId, deletedAt: null, status: { in: ['APPROVED', 'CANCELLED'] } } });
  if (!project) throw new NotFoundError('Project not found.');
  return project;
}

async function requireActiveVolunteer(userId: string) {
  const m = await prisma.clubMembership.findFirst({ where: { userId, status: { in: ['ACTIVE', 'SUSPENDED', 'PENDING'] } } });
  if (!m && (await noClubStateOf(userId))) return requireNotSuspended(userId);
  if (!m || m.status === 'PENDING') throw new ForbiddenError('Join a chapter before you RSVP to projects.');
  if (m.status === 'SUSPENDED') throw new ForbiddenError('Your chapter has paused your account. Talk to your chapter leader.');
}

/** What the volunteer app shows for "my" part of a project. */
export async function myParticipation(userId: string, project: Project, now = new Date()) {
  const key = { projectId_userId: { projectId: project.id, userId } };
  const [rsvp, att, goingCount, fix, feedback, points] = await Promise.all([
    prisma.rsvp.findUnique({ where: key }),
    prisma.attendance.findUnique({ where: key }),
    prisma.rsvp.count({ where: { projectId: project.id, status: 'GOING' } }),
    prisma.attendanceFix.findUnique({ where: key }),
    prisma.feedback.findUnique({ where: key }),
    prisma.pointsEntry.findUnique({ where: { userId_projectId: { userId, projectId: project.id } } }),
  ]);
  const status = displayStatus(project, now);
  const start = project.startAt;
  const going = rsvp?.status === 'GOING';
  const inPerson = project.format === 'IN_PERSON';
  return {
    goingCount,
    myRsvp: rsvp ? { status: rsvp.status, cantGoReason: rsvp.cantGoReason, answers: rsvp.answers } : null,
    myAttendance: attendanceView(project, att, now),
    myStatus: fix ? fix.status : attendanceStatus(project, rsvp, att, now),
    // Points stay Pending ("possible points") until the report is approved.
    // A suspended project's points were taken back: shown in red as SUSPENDED, not counted.
    myPoints: points
      ? { status: points.status === 'REVERSED' ? ('SUSPENDED' as const) : ('ADDED' as const), points: Number(points.points), minutes: points.minutes }
      : (() => {
          const minutes = fix ? fix.minutes : att ? attendedMinutes(project, att, now) : 0;
          if (!minutes) return null;
          return { status: project.status === 'SUSPENDED' ? ('SUSPENDED' as const) : ('PENDING' as const), points: pointsFor(minutes, project), minutes };
        })(),
    myFeedback: feedback ? { rating: feedback.rating, comment: feedback.comment } : null,
    canGiveFeedback: status === 'COMPLETED' && !feedback && (fix ? fix.status !== 'NO_SHOW' : !!att),
    canRsvp: status === 'APPROVED' && !project.rsvpClosed,
    // Places left (null = no limit). "Going" is refused once it reaches 0.
    spotsLeft: project.maxVolunteers ? Math.max(0, project.maxVolunteers - goingCount) : null,
    // What the app asks before "going".
    rsvpQuestions: rsvpQuestions(project),
    canCheckIn:
      inPerson && !att && !!start && status !== 'CANCELLED' && status !== 'SUSPENDED' && now.getTime() >= start.getTime() - CHECK_IN_OPENS_MIN * MIN && status !== 'COMPLETED',
    canCheckOut: inPerson && !!att && !att.checkedOutAt && (status === 'LIVE' || (project.separateCheckOut && trailCheckOutOpen(project, now))),
    // The meeting link stays hidden until the volunteer says they're going.
    meetingUrl: !inPerson && going ? project.meetingUrl : null,
    joinOpensAt: !inPerson && start ? new Date(start.getTime() - JOIN_OPENS_MIN * MIN) : null,
  };
}

export interface RsvpAnswers {
  transport?: 'OWN' | 'PUBLIC' | 'NEED_RIDE';
  guests?: number;
  agreeGuidelines: true;
  custom?: string;
}

/**
 * Saying "going" is more than one tap: the Volunteer answers 2 to 4 short questions (the app
 * already has their personal details). Leaders see the answers on the project's Volunteers tab.
 */
export function rsvpQuestions(project: Pick<Project, 'format' | 'familyFriendly' | 'transportProvided' | 'transportNote' | 'rsvpQuestion'>) {
  const qs: Array<{ key: string; question: string; type: 'CHOICE' | 'NUMBER' | 'CONFIRM' | 'TEXT'; required: boolean; options?: Array<{ value: string; label: string }>; note?: string | null }> = [];
  if (project.format !== 'ONLINE') {
    qs.push({
      key: 'transport',
      question: 'How will you get there?',
      type: 'CHOICE',
      required: true,
      options: [
        { value: 'OWN', label: 'My own way' },
        { value: 'PUBLIC', label: 'Public transport' },
        { value: 'NEED_RIDE', label: project.transportProvided ? 'I’ll use the transport provided' : 'I need a ride' },
      ],
      note: project.transportProvided ? (project.transportNote ?? 'Transport is provided.') : null,
    });
  }
  if (project.familyFriendly) {
    qs.push({ key: 'guests', question: 'Are you bringing family members? How many (up to 5)?', type: 'NUMBER', required: false });
  }
  qs.push({
    key: 'agreeGuidelines',
    question: 'I’ll arrive on time, follow the leader’s safety instructions and take my own waste home.',
    type: 'CONFIRM',
    required: true,
  });
  if (project.rsvpQuestion) qs.push({ key: 'custom', question: project.rsvpQuestion, type: 'TEXT', required: true });
  return qs;
}

export async function setRsvp(
  userId: string,
  projectId: string,
  status: RsvpStatus,
  cantGoReason?: string,
  answers?: RsvpAnswers,
  now = new Date(),
) {
  const project = await loadForVolunteer(projectId);
  await requireActiveVolunteer(userId);
  if (displayStatus(project, now) !== 'APPROVED') throw new ConflictError('RSVP is closed because this project has started, ended or been cancelled.');
  if (project.rsvpClosed) throw new ConflictError('The chapter has closed RSVP for this project.');
  let saved: Prisma.InputJsonValue | typeof Prisma.DbNull = Prisma.DbNull;
  if (status === 'GOING') {
    if (!answers) throw new BadRequestError('Answer the questions before saying you’re going.');
    if (project.format !== 'ONLINE' && !answers.transport) throw new BadRequestError('Tell us how you’ll get there.');
    if (project.rsvpQuestion && !answers.custom?.trim()) throw new BadRequestError('Please answer the chapter’s question.');
    const existing = await prisma.rsvp.findUnique({ where: { projectId_userId: { projectId, userId } } });
    if (project.maxVolunteers && existing?.status !== 'GOING') {
      const going = await prisma.rsvp.count({ where: { projectId, status: 'GOING' } });
      if (going >= project.maxVolunteers) throw new ConflictError('This project is full.');
    }
    saved = {
      transport: project.format === 'ONLINE' ? null : answers.transport,
      guests: project.familyFriendly ? (answers.guests ?? 0) : 0,
      agreeGuidelines: true,
      custom: project.rsvpQuestion ? answers.custom!.trim() : null,
    };
  }
  const reason = status === 'CANT_GO' ? (cantGoReason?.trim() || null) : null;
  const before = await prisma.rsvp.findUnique({ where: { projectId_userId: { projectId, userId } }, select: { status: true } });
  await prisma.rsvp.upsert({
    where: { projectId_userId: { projectId, userId } },
    create: { projectId, userId, status, cantGoReason: reason, answers: saved },
    update: { status, cantGoReason: reason, answers: saved },
  });
  // "You're going" confirmation, once per project (changing answers doesn't send it again).
  if (status === 'GOING' && before?.status !== 'GOING') await rsvpConfirmed(project, userId, now);
  return myParticipation(userId, project, now);
}

export async function checkIn(userId: string, projectId: string, lat: number, lng: number, now = new Date()) {
  const project = await loadForVolunteer(projectId);
  await requireActiveVolunteer(userId);
  if (project.format !== 'IN_PERSON') throw new BadRequestError('Online projects don’t have check-in.');
  const status = displayStatus(project, now);
  if (status === 'CANCELLED') throw new ConflictError('This project was cancelled.');
  if (status === 'COMPLETED') throw new ConflictError('This project has ended.');
  if (!project.startAt || now.getTime() < project.startAt.getTime() - CHECK_IN_OPENS_MIN * MIN) {
    throw new ConflictError(`Check-in opens ${CHECK_IN_OPENS_MIN} minutes before the start.`);
  }
  const existing = await prisma.attendance.findUnique({ where: { projectId_userId: { projectId, userId } } });
  if (existing) throw new ConflictError('You have already checked in.');
  // The main location plus any extra check-in sites: the nearest one counts.
  const extra = await prisma.checkInSite.findMany({ where: { projectId }, orderBy: { sortOrder: 'asc' } });
  const sites = [
    ...(project.latitude !== null && project.longitude !== null && project.checkInRadiusM
      ? [{ id: null as string | null, name: project.locationName ?? 'the project', lat: Number(project.latitude), lng: Number(project.longitude), radius: project.checkInRadiusM }]
      : []),
    ...extra.map((x) => ({ id: x.id as string | null, name: x.name, lat: Number(x.latitude), lng: Number(x.longitude), radius: x.checkInRadiusM })),
  ];
  if (!sites.length) throw new ConflictError('This project has no check-in location.');
  const measured = sites
    .map((site) => ({ site, distance: Math.round(distanceMeters(site.lat, site.lng, lat, lng)) }))
    .sort((a, b) => a.distance - b.distance);
  // A site whose area the Volunteer is inside wins over a nearer site with a smaller radius.
  const nearest = measured.find((m) => m.distance <= m.site.radius) ?? measured[0];
  const distance = nearest.distance;
  if (distance > nearest.site.radius) {
    const where = sites.length > 1 ? `the nearest check-in point (${nearest.site.name})` : 'the project';
    throw new AppError(
      `You're ${distance} m from ${where}. Move within ${nearest.site.radius} m to check in, or ask your leader to mark you as here.`,
      422,
      'OUTSIDE_CHECK_IN_AREA',
    );
  }
  await prisma.$transaction([
    prisma.attendance.create({ data: { projectId, userId, checkedInAt: now, checkInLat: lat, checkInLng: lng, distanceM: distance, siteId: nearest.site.id } }),
    // Walk-ins count as going.
    prisma.rsvp.upsert({
      where: { projectId_userId: { projectId, userId } },
      create: { projectId, userId, status: 'GOING' },
      update: { status: 'GOING', cantGoReason: null },
    }),
  ]);
  await refreshCheckIns([userId]);
  return myParticipation(userId, project, now);
}

function trailCheckOutOpen(project: Clock, now: Date) {
  const end = endOf(project);
  return !!end && now.getTime() < end.getTime() + TRAIL_CHECK_OUT_GRACE_MIN * MIN;
}

/**
 * Trail projects: check out only inside the finish point's radius (not at the start). Reaching the
 * finish before the end time is a normal finish, not "left early". Open until 2 hours after the end;
 * time after the end doesn't count. Anyone who can't (phone died) is marked finished by a leader.
 */
async function trailCheckOut(project: Project, att: Attendance, lat: number | undefined, lng: number | undefined, now: Date) {
  if (project.status === 'CANCELLED') throw new ConflictError('This project was cancelled.');
  if (!trailCheckOutOpen(project, now)) {
    throw new ConflictError('Check-out at the finish has closed. Ask your leader to mark you as finished.');
  }
  if (lat === undefined || lng === undefined) throw new BadRequestError('We need your location to check you out at the finish point.');
  if (project.checkOutLatitude === null || project.checkOutLongitude === null || !project.checkOutRadiusM) {
    throw new ConflictError('This project has no finish point. Ask your leader to mark you as finished.');
  }
  const name = project.checkOutLocationName ?? 'the finish point';
  const distance = Math.round(distanceMeters(Number(project.checkOutLatitude), Number(project.checkOutLongitude), lat, lng));
  if (distance > project.checkOutRadiusM) {
    throw new AppError(
      `You're ${distance} m from the finish (${name}). Check out when you reach it (within ${project.checkOutRadiusM} m), or ask your leader to mark you as finished.`,
      422,
      'OUTSIDE_CHECK_OUT_AREA',
    );
  }
  await prisma.attendance.update({
    where: { id: att.id },
    data: { checkedOutAt: now, checkOutType: 'NORMAL', checkOutLat: lat, checkOutLng: lng, checkOutDistanceM: distance },
  });
}

export async function checkOut(userId: string, projectId: string, confirmEarly: boolean, now = new Date(), where: { latitude?: number; longitude?: number } = {}) {
  const project = await loadForVolunteer(projectId);
  const att = await prisma.attendance.findUnique({ where: { projectId_userId: { projectId, userId } } });
  if (!att) throw new ConflictError('You haven’t checked in.');
  if (att.checkedOutAt) throw new ConflictError('You have already checked out.');
  if (project.separateCheckOut) {
    await trailCheckOut(project, att, where.latitude, where.longitude, now);
    return myParticipation(userId, project, now);
  }
  const end = endOf(project);
  if (!end || now >= end) throw new ConflictError('This project has ended. You were checked out at the end time.');
  const early = now < new Date(end.getTime() - NEAR_END_MIN * MIN);
  if (early && !confirmEarly) throw new EarlyCheckOutError();
  await prisma.attendance.update({
    where: { id: att.id },
    data: { checkedOutAt: now, checkOutType: early ? 'EARLY' : 'NORMAL' },
  });
  return myParticipation(userId, project, now);
}

// ---------- web portal ----------

type PastMembership = { clubId: string; joinedAt: Date | null; createdAt: Date; endedAt: Date | null; club: { name: string } };

/**
 * The club someone was in at a moment, from their membership history, so changing club later doesn't
 * change past projects. Null: no club then. `clubs` are the memberships that were really joined.
 */
export function clubAt<T extends PastMembership>(clubs: T[], at: Date, accountCreatedAt: Date): T | null {
  const since = (m: T) => (m.joinedAt ?? m.createdAt).getTime();
  const sorted = [...clubs].sort((a, b) => since(b) - since(a));
  const then = sorted.find((m) => since(m) <= at.getTime() && (!m.endedAt || m.endedAt > at));
  if (then) return then;
  // On the project before their account existed (imported or demo projects): their first club.
  return accountCreatedAt > at ? (sorted[sorted.length - 1] ?? null) : null;
}

const JOINED_CLUBS = {
  where: { status: { in: ['ACTIVE', 'SUSPENDED', 'LEFT', 'REMOVED'] } },
  select: { userId: true, clubId: true, status: true, joinedAt: true, createdAt: true, decidedAt: true, endedAt: true, club: { select: { name: true } } },
} satisfies Prisma.ClubMembershipFindManyArgs;

/** One row per RSVP, with check-ins and any leader fix applied. Used by the Volunteers tab and the report. */
export async function attendanceRows(project: Project, now = new Date()) {
  const projectId = project.id;
  const [rsvps, atts, fixes] = await Promise.all([
    prisma.rsvp.findMany({
      where: { projectId },
      include: { user: { select: { id: true, email: true, phone: true, createdAt: true, verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } } } },
    }),
    prisma.attendance.findMany({ where: { projectId } }),
    prisma.attendanceFix.findMany({ where: { projectId } }),
  ]);
  const attBy = new Map(atts.map((a) => [a.userId, a]));
  const fixBy = new Map(fixes.map((f) => [f.userId, f]));
  // Volunteers in the hosting chapter link to their profile; others are guests ("Hosted by" on their side).
  // A national project has no hosting chapter, so everyone shows as a guest there.
  const memberships = project.clubId
    ? await prisma.clubMembership.findMany({
        where: { clubId: project.clubId, userId: { in: rsvps.map((r) => r.userId) }, status: { in: ['ACTIVE', 'SUSPENDED'] } },
        select: { id: true, userId: true },
      })
    : [];
  const membershipBy = new Map(memberships.map((m) => [m.userId, m.id]));
  const joined = await prisma.clubMembership.findMany({ ...JOINED_CLUBS, where: { ...JOINED_CLUBS.where, userId: { in: rsvps.map((r) => r.userId) } } });
  const clubsBy = new Map<string, PastMembership[]>();
  for (const m of joined) {
    // Deleting an account ends the membership without an end date.
    const endedAt = m.endedAt ?? (m.status === 'LEFT' || m.status === 'REMOVED' ? m.decidedAt : null);
    clubsBy.set(m.userId, [...(clubsBy.get(m.userId) ?? []), { ...m, endedAt }]);
  }
  // Their club is settled at check-in, or at the start for those who never checked in. Until then it's today's.
  const settledAt = project.startAt && project.startAt < now ? project.startAt : now;

  return rsvps
    .map((r) => {
      const att = attBy.get(r.userId) ?? null;
      const fix = fixBy.get(r.userId) ?? null;
      const view = attendanceView(project, att, now);
      const status: AttendanceStatus | null = fix ? fix.status : attendanceStatus(project, r, att, now);
      const minutes = fix ? fix.minutes : (view?.minutes ?? 0);
      const club = clubAt(clubsBy.get(r.userId) ?? [], att?.checkedInAt ?? settledAt, r.user.createdAt);
      return {
        userId: r.userId,
        membershipId: membershipBy.get(r.userId) ?? null,
        club: club ? { id: club.clubId, name: club.club.name } : null,
        // From another club than the one that published the project, or from none. Never on a national project.
        external: !!project.clubId && club?.clubId !== project.clubId,
        name: r.user.profile?.name ?? r.user.email ?? 'Volunteer',
        email: r.user.email,
        phone: r.user.phone,
        imageUrl: r.user.profile?.imageUrl ?? null,
        verified: isVerified(r.user),
        rsvp: r.status,
        cantGoReason: r.cantGoReason,
        answers: r.answers,
        rsvpAt: r.updatedAt,
        status,
        attendance: view,
        minutes,
        possiblePoints: pointsFor(minutes, project),
        fix: fix ? { status: fix.status, minutes: fix.minutes, reason: fix.reason, fixedAt: fix.updatedAt } : null,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export type AttendanceRow = Awaited<ReturnType<typeof attendanceRows>>[number];

export function attendanceCounts(rows: AttendanceRow[]) {
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  const totalMinutes = rows.reduce((sum, r) => sum + r.minutes, 0);
  const going = rows.filter((r) => r.rsvp === 'GOING').length;
  const attended = count('ATTENDED');
  const leftEarly = count('LEFT_EARLY');
  return {
    going,
    cantGo: count('CANT_GO'),
    checkedIn: rows.filter((r) => r.attendance).length,
    checkedOut: rows.filter((r) => r.attendance?.checkedOutAt).length,
    earlyCheckOuts: rows.filter((r) => r.attendance?.checkOutType === 'EARLY').length,
    attended,
    leftEarly,
    noShow: count('NO_SHOW'),
    volunteerHours: Math.round((totalMinutes / 60) * 100) / 100,
    // Share of Volunteers who said they were going and came (report section 1).
    turnoutPercent: going ? Math.round(((attended + leftEarly) / going) * 100) : 0,
  };
}

/** Volunteers tab on the project page: RSVPs, check-ins and attendance. */
export async function projectVolunteers(access: PortalAccess, projectId: string, now = new Date()) {
  const project = await loadForPortal(access, projectId);
  const status = displayStatus(project, now);
  const rows = await attendanceRows(project, now);
  return {
    projectStatus: status,
    format: project.format,
    canMarkHere: canMarkHere(access, project, status),
    // Monitor map: check-in zones (main pin and extra sites) with their radius.
    zones: [
      ...(project.latitude !== null && project.longitude !== null
        ? [{ name: project.locationName ?? 'Project', latitude: Number(project.latitude), longitude: Number(project.longitude), radiusM: project.checkInRadiusM ?? 150 }]
        : []),
      ...project.sites.map((s) => ({ name: s.name, latitude: Number(s.latitude), longitude: Number(s.longitude), radiusM: s.checkInRadiusM })),
    ],
    counts: attendanceCounts(rows),
    volunteers: rows,
  };
}

function canMarkHere(access: PortalAccess, project: ProjectScope, status: string) {
  return isProjectLeader(access, project) && status === 'LIVE';
}

/** Weak GPS: a leader marks an RSVP'd volunteer as here while the project is live. */
export async function markHere(access: PortalAccess, projectId: string, userId: string, now = new Date()) {
  const project = await loadForPortal(access, projectId);
  requireLeader(access, project);
  if (displayStatus(project, now) !== 'LIVE') throw new ConflictError('You can only mark Volunteers as here while the project is live.');
  const rsvp = await prisma.rsvp.findUnique({ where: { projectId_userId: { projectId, userId } } });
  if (!rsvp) throw new NotFoundError('This Volunteer hasn’t RSVP’d to the project.');
  const existing = await prisma.attendance.findUnique({ where: { projectId_userId: { projectId, userId } } });
  if (existing) throw new ConflictError('This Volunteer is already checked in.');
  await prisma.$transaction([
    prisma.attendance.create({ data: { projectId, userId, checkedInAt: now, markedById: access.portalUserId } }),
    prisma.rsvp.update({ where: { id: rsvp.id }, data: { status: 'GOING', cantGoReason: null } }),
  ]);
  await refreshCheckIns([userId]);
  return projectVolunteers(access, projectId, now);
}

/** RSVP counts for the portal list ("RSVPs" column). */
export async function goingCounts(projectIds: string[]): Promise<Map<string, number>> {
  if (!projectIds.length) return new Map();
  const groups = await prisma.rsvp.groupBy({ by: ['projectId'], where: { projectId: { in: projectIds }, status: 'GOING' }, _count: true });
  return new Map(groups.map((g) => [g.projectId, g._count]));
}

/** Moving or removing a volunteer cancels their RSVPs to projects that haven't started (decided 2026-12-19). */
export async function cancelUpcomingRsvps(userId: string, now = new Date()) {
  await prisma.rsvp.deleteMany({ where: { userId, project: { startAt: { gt: now } } } });
}
