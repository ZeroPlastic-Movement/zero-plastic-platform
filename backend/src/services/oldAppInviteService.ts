import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { Prisma } from '@prisma/client';
import { bulkEmailReady, EmailRefused, sendBulkEmail } from '../config/bulkMailer';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { notifyPortalUsers } from './notificationService';
import { repairedEmail } from './oldAppImport';
import { inviteEmail } from './oldAppInviteText';

// One email to each old Volunteer who isn't in the new app yet (founder, 28 Dec 2026). It goes out in
// small daily groups, so it stays below the email service's limit of 100 an hour, builds trust with
// Gmail slowly, and never brings more people to the sign-in codes than Google Workspace can send.

const SL_OFFSET = 330 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
/** The first sending days are small. After them, the last number repeats. */
const PER_DAY = [100, 300, 500, 900];
const PER_HOUR = 90;
/** The job runs every 5 minutes. */
const PER_RUN = 8;
/** Sri Lanka time. */
const FROM_HOUR = 8;
const TO_HOUR = 20;
/** Pause when more than this share of the emails since the last start failed. Judged from 50 emails on. */
const MAX_PROBLEMS = 0.02;
const JUDGE_FROM = 50;

const KEY = 'OLD_APP_INVITES';
const PROBLEMS = ['BOUNCED', 'SPAM', 'FAILED'];

interface State {
  on: boolean;
  /** Set each time it is started: the stopping rule looks at emails since then. */
  startedAt?: string;
  /** Why it paused by itself. */
  pausedBecause?: string;
  testedAt?: string;
}

async function readState(): Promise<State> {
  const row = await prisma.appSetting.findUnique({ where: { key: KEY } });
  return (row?.value as unknown as State | undefined) ?? { on: false };
}

async function writeState(change: Partial<State>, portalUserId?: string): Promise<State> {
  const value = { ...(await readState()), ...change };
  const json = value as unknown as Prisma.InputJsonValue;
  await prisma.appSetting.upsert({
    where: { key: KEY },
    create: { key: KEY, value: json, updatedById: portalUserId },
    update: { value: json, ...(portalUserId ? { updatedById: portalUserId } : {}) },
  });
  return value;
}

// ---------- who gets it ----------

const VALID = /^[a-z0-9_%+'-]+(\.[a-z0-9_%+'-]+)*@([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/;
const TEST_ACCOUNT = /^(test|demo|admin|user)\d*@|demouser|@(test|example)\.com$/;
/** Misspelt domains found in the old records that the import's repairs don't know. */
const DEAD_DOMAIN =
  /@(\d+ga?mail\.com|\d+gamil\.com|dmail\.com|gmai\.lcom|gmaul\.com|gmqil\.com|hotmsil\.com|outliok\.com|ac\.pdn\.lk|agri\.ac\.pdn\.lk|agri\.pdn\.lk|arts\.(ac|dn\.ac|pd\.ac|pdn\.as|pnd\.ac)\.lk|arys\.pdn\.ac\.lk|atrs\.pdn\.ac\.lk|sci\.pdnac\.lk|scipdn\.ac\.lk|ms\.ac\.lk|tec\.rjr\.ac\.lk|fot\.rug\.ac\.lk|edu\.vncrc\.lk)$/;
const UNIVERSITY = /(\.ac\.lk|ousl\.lk|\.edu|\.edu\.[a-z]{2})$/;

/** Broken, misspelt and test addresses are left out: a corrected guess could reach a stranger. */
export function canEmail(email: string): boolean {
  return VALID.test(email) && !TEST_ACCOUNT.test(email) && !DEAD_DOMAIN.test(email) && repairedEmail(email) === email;
}

/** Gmail sees "a.b@gmail.com" and "ab@gmail.com" as one mailbox. */
export function mailbox(email: string): string {
  const [local, domain] = email.split('@');
  return domain === 'gmail.com' ? `${local.split('+')[0].replace(/\./g, '')}@${domain}` : email;
}

/** Gmail first, then other personal addresses. University addresses last: many close after graduation. */
const group = (email: string) => (email.endsWith('@gmail.com') ? 0 : UNIVERSITY.test(email) ? 2 : 1);

interface Waiting {
  id: number;
  firstName: string;
  email: string;
}

async function audience(): Promise<{ usable: number; joined: number; optedOut: number; waiting: Waiting[] }> {
  const [old, invites, optOuts, users] = await Promise.all([
    prisma.$queryRaw<{ id: number; firstName: string; email: string; joined: boolean; last: Date | null }[]>`
      SELECT v."id", v."firstName", v."email", v."userId" IS NOT NULL AS "joined", MAX(e."happenedAt") AS "last"
      FROM "old_app_volunteers" v LEFT JOIN "old_app_entries" e ON e."volunteerId" = v."id"
      WHERE v."email" IS NOT NULL AND v."erasedAt" IS NULL
      GROUP BY v."id"`,
    prisma.oldAppInvite.findMany({ select: { email: true } }),
    prisma.emailOptOut.findMany({ select: { email: true } }),
    prisma.user.findMany({ where: { email: { not: null } }, select: { email: true } }),
  ]);
  const invited = new Set(invites.map((i) => mailbox(i.email)));
  const out = new Set(optOuts.map((o) => mailbox(o.email)));
  const inApp = new Set(users.map((u) => mailbox(u.email!.toLowerCase())));

  const people = new Map<string, (typeof old)[number]>();
  for (const v of old) {
    if (!canEmail(v.email)) continue;
    const box = mailbox(v.email);
    const other = people.get(box);
    if (!other) people.set(box, v);
    else {
      // Registered twice: one email, and joined if either record is.
      const newer = (v.last?.getTime() ?? 0) > (other.last?.getTime() ?? 0) ? v : other;
      people.set(box, { ...newer, joined: v.joined || other.joined });
    }
  }
  let joined = 0;
  const waiting: (typeof old)[number][] = [];
  for (const [box, v] of people) {
    if (v.joined || inApp.has(box)) joined++;
    else if (!out.has(box) && !invited.has(box)) waiting.push(v);
  }
  waiting.sort((a, b) => group(a.email) - group(b.email) || (b.last?.getTime() ?? 0) - (a.last?.getTime() ?? 0) || b.id - a.id);
  return { usable: people.size, joined, optedOut: optOuts.length, waiting: waiting.map(({ id, firstName, email }) => ({ id, firstName, email })) };
}

// ---------- how many now ----------

const startOfDay = (now: Date) => new Date(Math.floor((now.getTime() + SL_OFFSET) / (24 * HOUR)) * 24 * HOUR - SL_OFFSET);

async function room(now: Date) {
  const today = startOfDay(now);
  const [sentToday, sentThisHour, days] = await Promise.all([
    prisma.oldAppInvite.count({ where: { sentAt: { gte: today } } }),
    prisma.oldAppInvite.count({ where: { sentAt: { gt: new Date(now.getTime() - HOUR) } } }),
    prisma.$queryRaw<{ n: number }[]>`
      SELECT COUNT(DISTINCT ("sentAt" + interval '330 minutes')::date)::int AS n FROM "old_app_invites" WHERE "sentAt" < ${today}`,
  ]);
  const dayLimit = PER_DAY[Math.min(days[0].n, PER_DAY.length - 1)];
  return { sentToday, dayLimit, now: Math.max(0, Math.min(PER_RUN, dayLimit - sentToday, PER_HOUR - sentThisHour)) };
}

async function pause(because: string) {
  await writeState({ on: false, pausedBecause: because });
  logger.warn(`Email to old Volunteers paused: ${because}`);
  const admins = await prisma.portalUser.findMany({ where: { isSuperAdmin: true }, select: { id: true } });
  await notifyPortalUsers(admins.map((a) => a.id), 'OLD_APP_INVITES', { title: 'The email to old Volunteers is paused', body: because, link: '/messages/?tab=old' });
}

/** Too many since the last start didn't arrive: stop before it hurts the movement's name with Gmail. */
async function pauseIfTooManyProblems(state: State): Promise<boolean> {
  const since = { sentAt: { gte: new Date(state.startedAt ?? 0) } };
  const [sent, problems] = await Promise.all([
    prisma.oldAppInvite.count({ where: since }),
    prisma.oldAppInvite.count({ where: { ...since, status: { in: PROBLEMS } } }),
  ]);
  if (sent < JUDGE_FROM || problems / sent <= MAX_PROBLEMS) return false;
  await pause(`${problems} of the last ${sent} emails didn't arrive.`);
  return true;
}

let running = false;

/** Called every 5 minutes by the reminder job. Does nothing unless the super admin has started it. */
export async function sendInvites(now = new Date()): Promise<number> {
  if (running) return 0;
  running = true;
  try {
    const state = await readState();
    if (!state.on || !bulkEmailReady()) return 0;
    const hour = new Date(now.getTime() + SL_OFFSET).getUTCHours();
    if (hour < FROM_HOUR || hour >= TO_HOUR) return 0;
    if (await pauseIfTooManyProblems(state)) return 0;
    const n = (await room(now)).now;
    if (!n) return 0;

    const { waiting } = await audience();
    if (!waiting.length) {
      await writeState({ on: false, pausedBecause: 'Everyone on the list has been emailed.' });
      return 0;
    }
    let sent = 0;
    for (const v of waiting.slice(0, n)) {
      const id = randomUUID();
      try {
        await prisma.oldAppInvite.create({ data: { id, email: v.email, oldVolunteerId: v.id, status: 'SENDING', sentAt: now } });
      } catch (err) {
        // Another server took this one a moment ago.
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue;
        throw err;
      }
      const unsubscribeUrl = `${env.publicApiUrl}/public/unsubscribe/${id}`;
      try {
        await sendBulkEmail({ id, to: v.email, unsubscribeUrl, ...inviteEmail(v.firstName, unsubscribeUrl) });
        // Only from SENDING: a quick delivery report may already have come in.
        await prisma.oldAppInvite.updateMany({ where: { id, status: 'SENDING' }, data: { status: 'SENT' } });
        sent++;
      } catch (err) {
        const problem = err instanceof Error ? err.message.slice(0, 300) : 'Unknown error';
        if (err instanceof EmailRefused && !err.badAddress) {
          // It surely didn't go out, so this person stays on the list.
          await prisma.oldAppInvite.delete({ where: { id } });
          if (!err.tooMany) await pause('The email service refused to send. Ask Claude to check the settings.');
          logger.warn(`Email to old Volunteers refused: ${problem}`);
          break;
        }
        await prisma.oldAppInvite.updateMany({ where: { id }, data: { status: 'FAILED', problem } });
        if (err instanceof EmailRefused) continue;
        // No clear answer: it may have gone out, so never try this person again.
        await pause('The email service didn’t answer. Check it, then start again.');
        break;
      }
    }
    if (sent) logger.info(`Email to old Volunteers: ${sent} sent, ${waiting.length - sent} to go`);
    return sent;
  } finally {
    running = false;
  }
}

// ---------- super admin page ----------

/** Made from the connection string, so there is no extra secret to set up. */
function reportKey(): string {
  return createHmac('sha256', env.bulkEmail.connectionString).update('email-events').digest('hex');
}

export async function invitesPage(now = new Date()) {
  const [state, people, r, byStatus] = await Promise.all([
    readState(),
    audience(),
    room(now),
    prisma.oldAppInvite.groupBy({ by: ['status'], _count: true }),
  ]);
  const count = (...s: string[]) => byStatus.filter((b) => s.includes(b.status)).reduce((n, b) => n + b._count, 0);
  const mail = inviteEmail('Kamal', '#');
  return {
    ready: bulkEmailReady(),
    from: env.bulkEmail.from || null,
    on: state.on,
    pausedBecause: state.on ? null : (state.pausedBecause ?? null),
    testedAt: state.testedAt ?? null,
    usable: people.usable,
    joined: people.joined,
    waiting: people.waiting.length,
    optedOut: people.optedOut,
    sent: count('SENDING', 'SENT', 'DELIVERED', ...PROBLEMS),
    delivered: count('DELIVERED'),
    problems: count(...PROBLEMS),
    // Why: an address that no longer exists is normal for an old list, spam is a reason to stop.
    why: { noAddress: count('BOUNCED'), spam: count('SPAM'), other: count('FAILED') },
    today: { sent: r.sentToday, limit: r.dayLimit },
    reportsUrl: bulkEmailReady() ? `${env.publicApiUrl}/public/email-events?key=${reportKey()}` : null,
    email: { subject: mail.subject, html: mail.html },
  };
}

export async function setInvites(on: boolean, portalUserId: string) {
  if (on) {
    if (!bulkEmailReady()) throw new BadRequestError('The email service isn’t connected yet.');
    if (!(await readState()).testedAt) throw new ConflictError('Send yourself a test email first.');
    await writeState({ on: true, startedAt: new Date().toISOString(), pausedBecause: undefined }, portalUserId);
  } else await writeState({ on: false, pausedBecause: undefined }, portalUserId);
  return invitesPage();
}

const TEST_ID = '00000000-0000-4000-8000-000000000000';

/** Goes only to the super admin who asks, at the address they sign in with. */
export async function sendTestInvite(portalUserId: string) {
  if (!bulkEmailReady()) throw new BadRequestError('The email service isn’t connected yet.');
  const me = await prisma.portalUser.findUniqueOrThrow({ where: { id: portalUserId }, select: { email: true, name: true } });
  const unsubscribeUrl = `${env.publicApiUrl}/public/unsubscribe/${TEST_ID}`;
  try {
    await sendBulkEmail({ id: randomUUID(), to: me.email, unsubscribeUrl, ...inviteEmail(me.name ?? '', unsubscribeUrl) });
  } catch (err) {
    logger.warn(`Test email to old Volunteers failed: ${err instanceof Error ? err.message : String(err)}`);
    throw new ConflictError(`The email service couldn’t send it: ${err instanceof Error ? err.message.slice(0, 200) : 'no answer'}`);
  }
  await writeState({ testedAt: new Date().toISOString() });
  return { sentTo: me.email };
}

// ---------- public: unsubscribe and delivery reports ----------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const page = (title: string, body: string) =>
  `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head>` +
  `<body style="max-width:480px;margin:0 auto;padding:48px 24px;font-family:system-ui,sans-serif;line-height:1.5;color:#1d2733"><h1 style="font-size:24px">${title}</h1>${body}</body></html>`;

const DONE = page('You’re unsubscribed', '<p>We won’t send you emails like this again. You can still use the ZeroPlastic One app.</p>');

async function findInvite(id: string) {
  if (!UUID.test(id)) throw new NotFoundError('This unsubscribe link isn’t valid.');
  return prisma.oldAppInvite.findUnique({ where: { id }, select: { email: true } });
}

export async function unsubscribePage(id: string): Promise<string> {
  const invite = await findInvite(id);
  if (invite && (await prisma.emailOptOut.findUnique({ where: { email: invite.email } }))) return DONE;
  return page(
    'Unsubscribe',
    '<p>Press the button and we won’t send you emails like this again.</p><form method="post"><button style="padding:12px 20px;border:0;border-radius:8px;background:#0b2a4a;color:#fff;font:inherit;font-weight:bold;cursor:pointer">Unsubscribe</button></form>',
  );
}

export async function unsubscribe(id: string): Promise<string> {
  const invite = await findInvite(id);
  // No row: the test email, or someone whose details were deleted. Nothing more will reach them.
  if (invite) await prisma.emailOptOut.upsert({ where: { email: invite.email }, create: { email: invite.email }, update: {} });
  return DONE;
}

const REPORTED: Record<string, string> = {
  Delivered: 'DELIVERED',
  Expanded: 'DELIVERED',
  Bounced: 'BOUNCED',
  Suppressed: 'BOUNCED',
  Quarantined: 'SPAM',
  FilteredSpam: 'SPAM',
  Failed: 'FAILED',
};

interface GridEvent {
  eventType?: string;
  data?: { validationCode?: string; messageId?: string; status?: string; deliveryStatusDetails?: { statusMessage?: string } };
}

export async function deliveryReports(key: unknown, body: unknown): Promise<{ validationResponse?: string }> {
  const given = Buffer.from(typeof key === 'string' ? key : '');
  const right = Buffer.from(reportKey());
  if (!bulkEmailReady() || given.length !== right.length || !timingSafeEqual(given, right)) throw new ForbiddenError('Not allowed.');
  for (const e of Array.isArray(body) ? (body as GridEvent[]) : []) {
    // Azure asks once whether this address is really ours.
    if (e.eventType === 'Microsoft.EventGrid.SubscriptionValidationEvent') return { validationResponse: e.data?.validationCode };
    if (e.eventType !== 'Microsoft.Communication.EmailDeliveryReportReceived') continue;
    const status = REPORTED[e.data?.status ?? ''];
    const id = e.data?.messageId ?? '';
    if (!status || !UUID.test(id)) continue;
    const problem = status === 'DELIVERED' ? null : `${e.data!.status}: ${e.data!.deliveryStatusDetails?.statusMessage ?? ''}`.slice(0, 300);
    await prisma.oldAppInvite.updateMany({ where: { id }, data: { status, problem, reportedAt: new Date() } });
  }
  return {};
}
