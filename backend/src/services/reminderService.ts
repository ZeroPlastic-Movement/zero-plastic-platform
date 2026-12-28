import { Project, ReminderKind } from '@prisma/client';
import { prisma } from '../config/prisma';
import { logger } from '../utils/logger';
import { CalendarEvent } from '../utils/calendar';
import { endOf } from './projectService';
import { notifyVolunteers } from './notificationService';
import { notifyProjectLeaders, scopeInclude } from './projectAccess';
import { dueAt } from './reportService';

// Event reminders for Volunteers who said they're going:
//  - right after they say "going" (with add-to-calendar)
//  - 3 days, 1 day and 2 hours before the start
//  - when the project's time or place changes, or it is cancelled (projectService)
//  - after the project, asking for feedback (those who attended)
// A job runs every few minutes; a table of sent reminders stops repeats.

const HOUR = 60 * 60 * 1000;
const WINDOWS: Array<{ kind: ReminderKind; within: number }> = [
  { kind: 'HOURS_2', within: 2 * HOUR },
  { kind: 'DAY_1', within: 24 * HOUR },
  { kind: 'DAYS_3', within: 72 * HOUR },
];
/** Feedback reminders go out up to this long after the end. */
const FEEDBACK_WITHIN = 48 * HOUR;

export const TIME_KINDS: ReminderKind[] = ['DAYS_3', 'DAY_1', 'HOURS_2'];

const colombo = (d: Date, opts: Intl.DateTimeFormatOptions) => d.toLocaleString('en-GB', { timeZone: 'Asia/Colombo', ...opts });
export const when = (d: Date) =>
  `${colombo(d, { weekday: 'short', day: 'numeric', month: 'short' })} at ${colombo(d, { hour: 'numeric', minute: '2-digit' })}`;

export function calendarEvent(p: Pick<Project, 'id' | 'title' | 'description' | 'locationName' | 'startAt' | 'durationMinutes' | 'format'>): CalendarEvent | null {
  const end = endOf(p);
  if (!p.startAt || !end) return null;
  return {
    id: p.id,
    title: p.title ?? 'Zero Plastic project',
    description: p.description,
    location: p.format === 'ONLINE' ? 'Online (link in the ZeroPlastic One app)' : p.locationName,
    start: p.startAt,
    end,
  };
}

/** Records the reminder; false when it was already sent. */
async function claim(projectId: string, userId: string, kind: ReminderKind, now: Date) {
  const r = await prisma.projectReminder.createMany({ data: [{ projectId, userId, kind, sentAt: now }], skipDuplicates: true });
  return r.count > 0;
}

/** Right after a Volunteer says they're going. */
export async function rsvpConfirmed(project: Pick<Project, 'id' | 'title' | 'startAt' | 'locationName' | 'format'>, userId: string, now = new Date()) {
  if (!project.startAt || !(await claim(project.id, userId, 'RSVP_CONFIRMED', now))) return;
  const place = project.format === 'ONLINE' ? 'online' : (project.locationName ?? 'the meeting point');
  await notifyVolunteers([userId], 'PROJECT_REMINDER', {
    title: `You're going: ${project.title}`,
    body: `${when(project.startAt)}, ${place}. Add it to your calendar from the project page.`,
    link: `project:${project.id}`,
  });
}

function timeMessage(kind: ReminderKind, p: Pick<Project, 'title' | 'startAt' | 'locationName' | 'format'>) {
  const at = when(p.startAt!);
  const place = p.format === 'ONLINE' ? 'Online: the link is on the project page.' : `Meet at ${p.locationName ?? 'the meeting point'}.`;
  if (kind === 'HOURS_2') return { title: `Starting soon: ${p.title}`, body: `Starts ${at}. ${place}${p.format === 'ONLINE' ? '' : ' Check in when you arrive.'}` };
  if (kind === 'DAY_1') return { title: `Tomorrow: ${p.title}`, body: `${at}. ${place}` };
  return { title: `In 3 days: ${p.title}`, body: `${at}. ${place} Can't make it any more? Change your RSVP so someone else can go.` };
}

/** One pass of the reminder job. Returns how many reminders went out. */
export async function runReminders(now = new Date()) {
  let sent = 0;
  // Time reminders: approved projects starting in the next 3 days.
  const upcoming = await prisma.project.findMany({
    where: { deletedAt: null, status: 'APPROVED', startAt: { gt: now, lte: new Date(now.getTime() + 72 * HOUR) } },
    include: { rsvps: { where: { status: 'GOING' }, select: { userId: true } } },
  });
  for (const p of upcoming) {
    const left = p.startAt!.getTime() - now.getTime();
    // Only the nearest window: someone who said "going" a day before gets the 1-day and 2-hour ones.
    const kind = WINDOWS.find((w) => left <= w.within)!.kind;
    const msg = timeMessage(kind, p);
    for (const r of p.rsvps) {
      if (await claim(p.id, r.userId, kind, now)) {
        await notifyVolunteers([r.userId], 'PROJECT_REMINDER', { ...msg, link: `project:${p.id}` });
        sent++;
      }
    }
  }
  // Feedback: projects that ended in the last 2 days, to everyone who attended and hasn't rated it.
  const recent = await prisma.project.findMany({
    where: { deletedAt: null, status: 'APPROVED', startAt: { gte: new Date(now.getTime() - FEEDBACK_WITHIN - 24 * HOUR), lte: now } },
    include: { attendances: { select: { userId: true } }, feedback: { select: { userId: true } } },
  });
  for (const p of recent) {
    const end = endOf(p);
    if (!end || end > now || now.getTime() - end.getTime() > FEEDBACK_WITHIN) continue;
    const rated = new Set(p.feedback.map((f) => f.userId));
    for (const a of p.attendances) {
      if (rated.has(a.userId)) continue;
      if (await claim(p.id, a.userId, 'FEEDBACK', now)) {
        await notifyVolunteers([a.userId], 'PROJECT_REMINDER', {
          title: `How was ${p.title}?`,
          body: 'Tell your chapter in a few taps: organisation, safety, leadership and your ideas.',
          link: `feedback:${p.id}`,
        });
        sent++;
      }
    }
  }
  sent += await leaderReminders(now);
  if (sent) logger.info(`Reminders sent: ${sent}`);
  return sent;
}

async function claimLeader(projectId: string, kind: string, now: Date) {
  const r = await prisma.projectLeaderReminder.createMany({ data: [{ projectId, kind, sentAt: now }], skipDuplicates: true });
  return r.count > 0;
}

/** Project leaders: the day before (with RSVPs), and the report 3 days before it's due and on the due date. */
async function leaderReminders(now: Date) {
  let sent = 0;
  const tomorrow = await prisma.project.findMany({
    where: { deletedAt: null, status: 'APPROVED', startAt: { gt: now, lte: new Date(now.getTime() + 24 * HOUR) } },
    include: { ...scopeInclude, _count: { select: { rsvps: { where: { status: 'GOING' } } } } },
  });
  for (const p of tomorrow) {
    if (!(await claimLeader(p.id, 'TOMORROW', now))) continue;
    const place = p.format === 'ONLINE' ? 'online' : (p.locationName ?? 'the meeting point');
    await notifyProjectLeaders(p, 'PROJECT_TOMORROW', {
      title: `Tomorrow: ${p.title}`,
      body: `${when(p.startAt!)}, ${place}. ${p._count.rsvps} Volunteer${p._count.rsvps === 1 ? '' : 's'} going. ${p.format === 'ONLINE' ? 'Mark who joined on the Volunteers tab.' : 'Check-in opens 30 minutes before the start.'}`,
      link: `/projects/view/?id=${p.id}&tab=volunteers`,
    });
    sent++;
  }
  // Reports: projects that ended in the last 8 days without a report sent.
  const ended = await prisma.project.findMany({
    where: {
      deletedAt: null,
      status: 'APPROVED',
      startAt: { gte: new Date(now.getTime() - 9 * 24 * HOUR), lte: now },
      OR: [{ report: null }, { report: { status: { in: ['DRAFT', 'NEEDS_CHANGES'] } } }],
    },
    include: scopeInclude,
  });
  for (const p of ended) {
    const due = dueAt(p);
    if (!due || endOf(p)! > now) continue;
    const left = due.getTime() - now.getTime();
    const kind = left <= 0 ? (left > -24 * HOUR ? 'REPORT_DUE_0' : null) : left <= 3 * 24 * HOUR ? 'REPORT_DUE_3' : null;
    if (!kind || !(await claimLeader(p.id, kind, now))) continue;
    await notifyProjectLeaders(p, 'REPORT_DUE', {
      title: kind === 'REPORT_DUE_0' ? `Report due today: ${p.title}` : `Report due in 3 days: ${p.title}`,
      body: 'Volunteers get their points once the District Director approves the report.',
      link: `/reports/view/?projectId=${p.id}`,
    });
    sent++;
  }
  return sent;
}

let timer: NodeJS.Timeout | null = null;

/** Started by server.ts (not in tests). Runs every 5 minutes. */
export function startReminderJob(everyMs = 5 * 60 * 1000) {
  if (timer) return;
  const fail = (err: unknown) => logger.error(`Reminder job failed: ${err instanceof Error ? err.message : String(err)}`);
  const tick = () => {
    runReminders().catch(fail);
    import('./excellence/reminderService')
      .then((m) => m.runExcellenceReminders())
      .catch(fail);
    // Signed up a day ago and still no club: they take part as an independent Volunteer.
    import('./independentService')
      .then((m) => m.settleWithoutClub())
      .catch(fail);
    // The email to old Volunteers, only while the super admin has it switched on.
    import('./oldAppInviteService')
      .then((m) => m.sendInvites())
      .catch(fail);
    // Early each month: District Directors pick last month's Volunteer of the month.
    import('./monthService')
      .then(async (m) => {
        await m.settleAllChapters();
        await m.remindDistrictDirectors();
      })
      .catch(fail);
  };
  timer = setInterval(tick, everyMs);
  timer.unref();
  setTimeout(tick, 30_000).unref();
}
