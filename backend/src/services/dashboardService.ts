import { Prisma, Project } from '@prisma/client';
import { prisma } from '../config/prisma';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { PortalAccess, isDistrictLevel, requireManagedClub, ClubSide, clubSideWhere } from './portalAccess';
import { BadRequestError, ForbiddenError, NotFoundError } from '../utils/errors';
import { attendedMinutes } from './participationService';
import { displayStatus } from './projectService';
import { listStatus } from './reportService';
import { organiserName } from './projectAccess';

// Dashboards (plan build step 7, design: chapter leader and District Director "Dashboard - 1 Overview").
// Months are calendar months in Sri Lanka time. Per the design, the month filter drives
// projects, hours, plastic, new Volunteers, activity and gem stats; totals, engagement and
// "needs attention" always show today.

const DAY = 24 * 60 * 60 * 1000;
const SL_OFFSET = 330 * 60 * 1000;
const ACTIVE_DAYS = 30;
const SLOWING_DAYS = 60;

// ---------- months ----------

export interface Month {
  key: string; // YYYY-MM
  start: Date;
  end: Date;
}

export function monthOf(date: Date): string {
  const local = new Date(date.getTime() + SL_OFFSET);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function parseMonth(key: string | undefined, now = new Date()): Month {
  const k = key ?? monthOf(now);
  const m = /^(\d{4})-(\d{2})$/.exec(k);
  if (!m || +m[2] < 1 || +m[2] > 12) throw new BadRequestError('Month must look like 2026-12.');
  const y = +m[1];
  const mo = +m[2] - 1;
  return {
    key: k,
    start: new Date(Date.UTC(y, mo, 1) - SL_OFFSET),
    end: new Date(Date.UTC(y, mo + 1, 1) - SL_OFFSET),
  };
}

function shiftMonth(month: Month, by: number): Month {
  const [y, m] = month.key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return parseMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
}

const inMonth = (month: Month) => ({ gte: month.start, lt: month.end });

// ---------- shared numbers ----------

type Clocked = Pick<Project, 'id' | 'startAt' | 'durationMinutes' | 'markingPolicy'>;

/** Attended minutes per project (attendance, with leader fixes taking over), like the report's attendance table. */
export async function minutesByProject(projects: Clocked[], now = new Date()): Promise<Map<string, number>> {
  const ids = projects.map((p) => p.id);
  const out = new Map<string, number>(ids.map((id) => [id, 0]));
  if (!ids.length) return out;
  const [atts, fixes] = await Promise.all([
    prisma.attendance.findMany({ where: { projectId: { in: ids } }, select: { projectId: true, userId: true, checkedInAt: true, checkedOutAt: true } }),
    prisma.attendanceFix.findMany({ where: { projectId: { in: ids } }, select: { projectId: true, userId: true, status: true, minutes: true } }),
  ]);
  const byId = new Map(projects.map((p) => [p.id, p]));
  const fixed = new Map(fixes.map((f) => [`${f.projectId}:${f.userId}`, f]));
  for (const a of atts) {
    if (fixed.has(`${a.projectId}:${a.userId}`)) continue;
    out.set(a.projectId, out.get(a.projectId)! + attendedMinutes(byId.get(a.projectId)!, a, now));
  }
  for (const f of fixes) if (f.status !== 'NO_SHOW') out.set(f.projectId, out.get(f.projectId)! + f.minutes);
  return out;
}

const hours = (minutes: number) => Math.round((minutes / 60) * 10) / 10;
const kg = (n: number) => Math.round(n * 100) / 100;

/**
 * Volunteer engagement as of today, from each active Volunteer's last activity: an RSVP,
 * a check-in or a gem claim (or joining, if they haven't done anything yet).
 * Active: last 30 days. Slowing: 31 to 60. Inactive: over 60. Slipping soon: hits 60 days within a week.
 */
async function engagement(clubIds: string[], now: Date) {
  const members = await prisma.clubMembership.findMany({
    where: { clubId: { in: clubIds }, status: 'ACTIVE' },
    select: { userId: true, joinedAt: true, requestedAt: true },
  });
  const userIds = members.map((m) => m.userId);
  const [rsvps, atts, claims] = userIds.length
    ? await Promise.all([
        prisma.rsvp.groupBy({ by: ['userId'], where: { userId: { in: userIds } }, _max: { updatedAt: true } }),
        prisma.attendance.groupBy({ by: ['userId'], where: { userId: { in: userIds } }, _max: { checkedInAt: true } }),
        prisma.gemClaim.groupBy({ by: ['userId'], where: { userId: { in: userIds } }, _max: { createdAt: true } }),
      ])
    : [[], [], []];
  const last = new Map<string, number>();
  const bump = (userId: string, d: Date | null | undefined) => {
    if (d && d.getTime() > (last.get(userId) ?? 0)) last.set(userId, d.getTime());
  };
  for (const m of members) bump(m.userId, m.joinedAt ?? m.requestedAt);
  for (const r of rsvps) bump(r.userId, r._max.updatedAt);
  for (const a of atts) bump(a.userId, a._max.checkedInAt);
  for (const c of claims) bump(c.userId, c._max.createdAt);
  const result = { total: members.length, active: 0, slowing: 0, inactive: 0, slippingSoon: 0 };
  for (const m of members) {
    const days = (now.getTime() - (last.get(m.userId) ?? 0)) / DAY;
    if (days <= ACTIVE_DAYS) result.active++;
    else if (days <= SLOWING_DAYS) {
      result.slowing++;
      if (days > SLOWING_DAYS - 7) result.slippingSoon++;
    } else result.inactive++;
  }
  return result;
}

async function goingByProject(ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const rows = await prisma.rsvp.groupBy({ by: ['projectId'], where: { projectId: { in: ids }, status: 'GOING' }, _count: { _all: true } });
  return new Map(rows.map((r) => [r.projectId, r._count._all]));
}

// ---------- chapter leader ----------

export async function clubDashboard(access: PortalAccess, clubId: string, monthKey?: string, now = new Date()) {
  const club = await requireManagedClub(access, clubId);
  const month = parseMonth(monthKey, now);
  const prev = shiftMonth(month, -1);
  const ownClub = access.clubIds.includes(clubId) || access.superAdmin;

  const projectWhere = (m: Month): Prisma.ProjectWhereInput => ({
    clubId,
    deletedAt: null,
    startAt: inMonth(m),
    status: { notIn: ownClub ? ['WITHDRAWN'] : ['WITHDRAWN', 'DRAFT'] },
  });
  const [projects, prevProjects] = await Promise.all([
    prisma.project.findMany({ where: projectWhere(month), orderBy: { startAt: 'asc' } }),
    prisma.project.findMany({ where: { ...projectWhere(prev), status: 'APPROVED' } }),
  ]);
  const held = projects.filter((p) => p.status === 'APPROVED');
  const [minutes, prevMinutes, going] = await Promise.all([
    minutesByProject(held, now),
    minutesByProject(prevProjects, now),
    goingByProject(projects.map((p) => p.id)),
  ]);
  const sum = (m: Map<string, number>) => [...m.values()].reduce((s, v) => s + v, 0);

  const [totalVolunteers, joinedToday, newVolunteers, prevNewVolunteers, waitingApproval, engage] = await Promise.all([
    prisma.clubMembership.count({ where: { clubId, status: { in: ['ACTIVE', 'SUSPENDED'] } } }),
    prisma.clubMembership.count({ where: { clubId, status: 'ACTIVE', joinedAt: { gte: new Date(now.getTime() - DAY) } } }),
    prisma.clubMembership.count({ where: { clubId, joinedAt: inMonth(month) } }),
    prisma.clubMembership.count({ where: { clubId, joinedAt: inMonth(prev) } }),
    prisma.clubMembership.count({ where: { clubId, status: 'PENDING' } }),
    engagement([clubId], now),
  ]);

  // Needs attention (today).
  const ended = await prisma.project.findMany({
    where: { clubId, deletedAt: null, status: 'APPROVED', startAt: { lte: now } },
    include: { report: { select: { status: true } } },
  });
  const reportStates = ended.filter((p) => displayStatus(p, now) === 'COMPLETED').map((p) => listStatus(p, p.report, now));
  const rejected = await prisma.project.count({ where: { clubId, deletedAt: null, status: 'REJECTED' } });
  const attention = [
    waitingApproval && { kind: 'VOLUNTEERS_WAITING', count: waitingApproval, text: `${waitingApproval} volunteer${s(waitingApproval)} waiting for approval`, link: `/volunteers/?clubId=${clubId}` },
    count(reportStates, 'OVERDUE') && { kind: 'REPORTS_OVERDUE', count: count(reportStates, 'OVERDUE'), text: `${count(reportStates, 'OVERDUE')} report${s(count(reportStates, 'OVERDUE'))} overdue`, link: '/reports/' },
    count(reportStates, 'NEEDS_CHANGES') && { kind: 'REPORTS_NEED_CHANGES', count: count(reportStates, 'NEEDS_CHANGES'), text: `${count(reportStates, 'NEEDS_CHANGES')} report${s(count(reportStates, 'NEEDS_CHANGES'))} sent back for changes`, link: '/reports/' },
    count(reportStates, 'DUE') && { kind: 'REPORTS_DUE', count: count(reportStates, 'DUE'), text: `${count(reportStates, 'DUE')} report${s(count(reportStates, 'DUE'))} to add`, link: '/reports/' },
    rejected && { kind: 'PROJECTS_REJECTED', count: rejected, text: `${rejected} project${s(rejected)} to revise`, link: '/projects/' },
  ].filter(present);

  // Gems: month stats, claims waiting today.
  const [approvedClaims, claimsWaiting, collecting] = await Promise.all([
    prisma.gemClaim.findMany({ where: { clubId, status: 'APPROVED', reviewedAt: inMonth(month) }, select: { gems: true } }),
    prisma.gemClaim.count({ where: { clubId, status: 'WAITING' } }),
    prisma.gemClaim.groupBy({ by: ['userId'], where: { clubId, createdAt: { gte: new Date(now.getTime() - 91 * DAY) } } }),
  ]);

  return {
    club: { id: club.id, name: club.name, type: club.type },
    month: month.key,
    metrics: {
      totalVolunteers,
      joinedToday,
      projects: projects.filter((p) => p.status !== 'DRAFT').length,
      volunteerHours: hours(sum(minutes)),
      volunteerHoursPrev: hours(sum(prevMinutes)),
      newVolunteers,
      newVolunteersPrev: prevNewVolunteers,
    },
    needsAttention: attention,
    engagement: engage,
    activity: await clubActivity(clubId, month),
    gems: {
      gemsCollected: approvedClaims.reduce((t, c) => t + (c.gems ?? 0), 0),
      claimsApproved: approvedClaims.length,
      // Share of active Volunteers with a claim in the last 3 months (the Gems page "Collecting" bucket).
      activePercent: engage.total ? Math.round((collecting.length / engage.total) * 100) : 0,
      claimsWaiting,
      canReview: ownClub,
    },
    projects: projects.map((p) => ({
      id: p.id,
      title: p.title,
      startAt: p.startAt,
      format: p.format,
      status: displayStatus(p, now),
      going: going.get(p.id) ?? 0,
    })),
  };
}

const present = <T>(x: T | 0 | false): x is T => !!x;
const s = (n: number) => (n === 1 ? '' : 's');
const count = <T>(list: T[], v: T) => list.filter((x) => x === v).length;

/** "Volunteer activity": the 5 latest RSVPs, check-ins, gems granted, certificates and joins in the month. */
async function clubActivity(clubId: string, month: Month) {
  const name = { select: { verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } } } as const;
  const [rsvps, checkIns, gems, joins] = await Promise.all([
    prisma.rsvp.findMany({
      where: { status: 'GOING', updatedAt: inMonth(month), project: { clubId, status: 'APPROVED' } },
      include: { user: name, project: { select: { title: true } } },
      orderBy: { updatedAt: 'desc' },
      take: 5,
    }),
    prisma.attendance.findMany({
      where: { checkedInAt: inMonth(month), project: { clubId } },
      include: { user: name, project: { select: { title: true } } },
      orderBy: { checkedInAt: 'desc' },
      take: 5,
    }),
    prisma.gemClaim.findMany({
      where: { clubId, status: 'APPROVED', reviewedAt: inMonth(month) },
      include: { user: name },
      orderBy: { reviewedAt: 'desc' },
      take: 5,
    }),
    prisma.clubMembership.findMany({
      where: { clubId, joinedAt: inMonth(month) },
      include: { user: name },
      orderBy: { joinedAt: 'desc' },
      take: 5,
    }),
  ]);
  const certs = await prisma.certificate.findMany({
    where: { issuedAt: inMonth(month), user: { memberships: { some: { clubId, status: 'ACTIVE' } } } },
    include: { user: name },
    orderBy: { issuedAt: 'desc' },
    take: 5,
  });
  type U = Prisma.UserGetPayload<typeof name>;
  const who = (u: U) => ({ name: u.profile?.name ?? 'Volunteer', photoUrl: u.profile?.imageUrl ?? null, verified: isVerified(u) });
  const items = [
    ...rsvps.map((r) => ({ ...who(r.user), at: r.updatedAt, text: `RSVP'd to ${r.project.title ?? 'a project'}` })),
    ...checkIns.map((a) => ({ ...who(a.user), at: a.checkedInAt, text: `Checked in to ${a.project.title ?? 'a project'}` })),
    ...gems.map((g) => ({ ...who(g.user), at: g.reviewedAt!, text: `Collected ${g.gems} gem${s(g.gems ?? 0)}` })),
    ...certs.map((c) => ({ ...who(c.user), at: c.issuedAt, text: 'Reached 500 points' })),
    ...joins.map((m) => ({ ...who(m.user), at: m.joinedAt!, text: 'Joined the club' })),
  ];
  return items.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, 5);
}

// ---------- District Director ----------

async function districtScope(access: PortalAccess, districtId: string | undefined) {
  if (districtId) {
    if (!isDistrictLevel(access, districtId)) throw new ForbiddenError('You can only see your own district.');
    const d = await prisma.district.findUnique({ where: { id: districtId } });
    if (!d) throw new NotFoundError('District not found.');
    return d;
  }
  if (access.districtIds.length) return prisma.district.findUniqueOrThrow({ where: { id: access.districtIds[0] } });
  if (access.national) return null; // every district
  throw new ForbiddenError('Only District Directors and the national team see this dashboard.');
}

export async function districtDashboard(access: PortalAccess, districtId: string | undefined, monthKey?: string, now = new Date(), side?: ClubSide) {
  const district = await districtScope(access, districtId);
  const month = parseMonth(monthKey, now);
  const prev = shiftMonth(month, -1);
  const clubs = await prisma.club.findMany({
    where: { deletedAt: null, ...clubSideWhere(side), ...(district ? { districtId: district.id } : {}) },
    select: { id: true, name: true, type: true, status: true, shownInApp: true, performing: true, createdAt: true },
    orderBy: { name: 'asc' },
  });
  const clubIds = clubs.map((c) => c.id);
  const clubName = new Map(clubs.map((c) => [c.id, c.name]));
  const inScope: Prisma.ProjectWhereInput = { clubId: { in: clubIds }, deletedAt: null };

  // Metrics (month) and impact trend (6 months to the selected one).
  const first = shiftMonth(month, -5);
  const held = await prisma.project.findMany({
    where: { ...inScope, status: 'APPROVED', startAt: { gte: first.start, lt: month.end } },
    include: { report: { select: { status: true, plasticKg: true } } },
  });
  const minutes = await minutesByProject(held, now);
  const trend = Array.from({ length: 6 }, (_, i) => shiftMonth(first, i)).map((m) => {
    const ps = held.filter((p) => p.startAt! >= m.start && p.startAt! < m.end);
    return {
      month: m.key,
      // Plastic counts once the District Director approves the report.
      plasticKg: kg(ps.reduce((t, p) => t + (p.report?.status === 'APPROVED' ? Number(p.report.plasticKg ?? 0) : 0), 0)),
      volunteerHours: hours(ps.reduce((t, p) => t + (minutes.get(p.id) ?? 0), 0)),
      projects: ps.length,
    };
  });
  const thisMonth = trend[5];
  const lastMonth = trend[4];
  const monthIds = held.filter((p) => p.startAt! >= month.start && p.startAt! < month.end).map((p) => p.id);
  const [activeVolunteers, prevActive] = await Promise.all([
    prisma.attendance.groupBy({ by: ['userId'], where: { projectId: { in: monthIds } } }),
    prisma.attendance.groupBy({
      by: ['userId'],
      where: { projectId: { in: held.filter((p) => p.startAt! >= prev.start && p.startAt! < prev.end).map((p) => p.id) } },
    }),
  ]);

  // Waiting for you (today).
  const [pending, ended, leaders] = await Promise.all([
    prisma.project.findMany({ where: { ...inScope, status: 'PENDING_REVIEW' }, orderBy: { startAt: 'asc' }, select: { id: true, title: true, startAt: true, clubId: true } }),
    prisma.project.findMany({
      where: { ...inScope, status: 'APPROVED', startAt: { lte: now } },
      include: { report: { select: { status: true, submittedAt: true } } },
    }),
    prisma.portalRole.findMany({ where: { scope: 'CLUB', scopeId: { in: clubIds }, portalUser: { status: 'ACTIVE' } }, select: { scopeId: true } }),
  ]);
  const completed = ended.filter((p) => displayStatus(p, now) === 'COMPLETED').map((p) => ({ p, status: listStatus(p, p.report, now) }));
  const waitingReports = completed
    .filter((r) => r.status === 'WAITING_FOR_REVIEW')
    .sort((a, b) => (a.p.report!.submittedAt?.getTime() ?? 0) - (b.p.report!.submittedAt?.getTime() ?? 0));
  const overdue = completed.filter((r) => r.status === 'OVERDUE');
  const led = new Set(leaders.map((l) => l.scopeId));
  // Clubs hidden from the app aren't running yet, so they don't need a leader now.
  // That goes for pending clubs too.
  const noLeader = clubs.filter((c) => (!(access.superAdmin || side) || c.performing) && c.status === 'ACTIVE' && (c.type === 'DISTRICT' || c.shownInApp) && !led.has(c.id));
  const longWait = waitingReports.filter((r) => now.getTime() - (r.p.report!.submittedAt?.getTime() ?? now.getTime()) > 7 * DAY).length;
  const names = (ids: string[]) => [...new Set(ids.map((id) => clubName.get(id) ?? ''))].slice(0, 3).join(', ');
  const waiting = [
    pending.length && {
      kind: 'PROJECTS_PENDING',
      count: pending.length,
      text: `${pending.length} project${s(pending.length)} waiting for approval`,
      detail: pending[0].startAt ? `Soonest: ${pending[0].title} on ${dayLabel(pending[0].startAt)} · ${clubName.get(pending[0].clubId ?? '')}` : null,
      link: pending.length === 1 ? `/projects/view/?id=${pending[0].id}` : '/projects/',
      action: 'Review',
    },
    waitingReports.length && {
      kind: 'REPORTS_WAITING',
      count: waitingReports.length,
      text: `${waitingReports.length} project report${s(waitingReports.length)} waiting for review`,
      detail: `${longWait ? `${longWait} waiting more than 7 days · ` : ''}oldest from ${clubName.get(waitingReports[0].p.clubId ?? '')}`,
      link: waitingReports.length === 1 ? `/reports/view/?projectId=${waitingReports[0].p.id}` : '/reports/',
      action: 'Review',
    },
    noLeader.length && {
      kind: 'CHAPTERS_NO_LEADER',
      count: noLeader.length,
      text: `${noLeader.length} chapter${s(noLeader.length)} ${noLeader.length === 1 ? 'has' : 'have'} no leader`,
      detail: names(noLeader.map((c) => c.id)),
      link: noLeader.length === 1 ? `/chapters/view/?id=${noLeader[0].id}` : '/chapters/',
      action: 'Assign leader',
    },
    overdue.length && {
      kind: 'REPORTS_OVERDUE',
      count: overdue.length,
      text: `${overdue.length} project report${s(overdue.length)} overdue`,
      detail: `${names(overdue.map((r) => r.p.clubId ?? ''))} · past the 7 day due date`,
      link: '/reports/',
      action: 'View',
    },
  ].filter(present);

  // Upcoming: next 14 days, approved and pending.
  const upcoming = await prisma.project.findMany({
    where: { ...inScope, status: { in: ['APPROVED', 'PENDING_REVIEW'] }, startAt: { gte: now, lt: new Date(now.getTime() + 14 * DAY) } },
    orderBy: { startAt: 'asc' },
    take: 20,
    select: { id: true, title: true, startAt: true, clubId: true, status: true },
  });

  return {
    district: district ? { id: district.id, name: district.name } : null,
    month: month.key,
    metrics: {
      plasticKg: thisMonth.plasticKg,
      plasticKgPrev: lastMonth.plasticKg,
      volunteerHours: thisMonth.volunteerHours,
      volunteerHoursPrev: lastMonth.volunteerHours,
      projects: thisMonth.projects,
      projectsPrev: lastMonth.projects,
      activeVolunteers: activeVolunteers.length,
      activeVolunteersPrev: prevActive.length,
    },
    waiting,
    waitingTotal: waiting.reduce((t, w) => t + w.count, 0),
    trend,
    engagement: await engagement(clubIds.filter((id) => clubs.find((c) => c.id === id)?.status === 'ACTIVE'), now),
    upcoming: upcoming.map((p) => ({ ...p, club: { id: p.clubId, name: clubName.get(p.clubId ?? '') ?? '' } })),
    chapterActivity: await chapterActivity(clubs, led, now),
  };
}

function dayLabel(d: Date) {
  return new Date(d.getTime() + SL_OFFSET).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
}

/** Projects per week for each chapter, last 12 weeks (Monday starts, Sri Lanka time). */
async function chapterActivity(clubs: Array<{ id: string; name: string; status: string }>, led: Set<string | null>, now: Date) {
  const local = new Date(now.getTime() + SL_OFFSET);
  const dow = (local.getUTCDay() + 6) % 7; // Monday = 0
  const thisWeek = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - dow) - SL_OFFSET;
  const weeks = Array.from({ length: 12 }, (_, i) => new Date(thisWeek - (11 - i) * 7 * DAY));
  const projects = await prisma.project.findMany({
    where: { clubId: { in: clubs.map((c) => c.id) }, deletedAt: null, status: 'APPROVED', startAt: { gte: weeks[0], lt: new Date(thisWeek + 7 * DAY) } },
    select: { clubId: true, startAt: true },
  });
  const rows = clubs.map((c) => {
    const counts = weeks.map((w) =>
      projects.filter((p) => p.clubId === c.id && p.startAt!.getTime() >= w.getTime() && p.startAt!.getTime() < w.getTime() + 7 * DAY).length,
    );
    return { clubId: c.id, name: c.name, noLeader: c.status === 'ACTIVE' && !led.has(c.id), deactivated: c.status !== 'ACTIVE', counts, total: counts.reduce((t, n) => t + n, 0) };
  });
  rows.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  return { weeks: weeks.map((w) => new Date(w.getTime() + SL_OFFSET).toISOString().slice(0, 10)), rows };
}

// ---------- exports ----------

function csvCell(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? '' : String(v);
  // Quote every cell, and stop spreadsheet apps from running values as formulas.
  const safe = /^(=|@|[+\-](?!\d))/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

const slDate = (d: Date | null | undefined) => (d ? new Date(d.getTime() + SL_OFFSET).toISOString().slice(0, 10) : '');

const STATUS_LABEL: Record<string, string> = {
  DUE: 'Report due',
  OVERDUE: 'Overdue',
  WAITING_FOR_REVIEW: 'Waiting for review',
  NEEDS_CHANGES: 'Needs changes',
  APPROVED: 'Report approved',
};

/** Reports list Export (CSV): one row per completed project with its impact numbers. */
export async function reportsCsv(
  access: PortalAccess,
  query: { clubId?: string; clubs?: ClubSide; status?: ReportListStatusFilter; q?: string },
  now = new Date(),
) {
  const { listReports } = await import('./reportService');
  const list = await listReports(access, { ...query, page: 1, pageSize: 100_000 }, now);
  const ids = list.items.map((r) => r.projectId);
  const [projects, attendees] = await Promise.all([
    prisma.project.findMany({ where: { id: { in: ids } }, include: { report: true } }),
    prisma.attendance.groupBy({ by: ['projectId'], where: { projectId: { in: ids } }, _count: { _all: true } }),
  ]);
  const minutes = await minutesByProject(projects, now);
  const byId = new Map(projects.map((p) => [p.id, p]));
  const attended = new Map(attendees.map((a) => [a.projectId, a._count._all]));
  const header = ['Project', 'Chapter', 'Date', 'Status', 'Due', 'Submitted', 'Approved', 'Plastic (kg)', 'Bags', 'Waste sent to', 'People reached', 'Volunteers checked in', 'Volunteer hours'];
  const lines = list.items.map((r) => {
    const p = byId.get(r.projectId);
    const rep = p?.report;
    return [
      r.title,
      organiserName(r),
      slDate(r.startAt),
      STATUS_LABEL[r.status] ?? r.status,
      slDate(r.dueAt),
      slDate(rep?.status !== 'DRAFT' ? rep?.submittedAt : null),
      slDate(rep?.approvedAt),
      rep?.plasticKg != null ? Number(rep.plasticKg) : '',
      rep?.bags ?? '',
      rep?.wasteSentTo ?? '',
      rep?.peopleReached ?? '',
      attended.get(r.projectId) ?? 0,
      hours(minutes.get(r.projectId) ?? 0),
    ]
      .map(csvCell)
      .join(',');
  });
  return { filename: `reports-${slDate(now)}.csv`, csv: '\uFEFF' + [header.map(csvCell).join(','), ...lines].join('\r\n') };
}

type ReportListStatusFilter = 'DUE' | 'OVERDUE' | 'WAITING_FOR_REVIEW' | 'NEEDS_CHANGES' | 'APPROVED';
