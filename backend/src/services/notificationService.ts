import { NotificationChannel, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { sendEmail } from '../config/mailer';
import { env } from '../config/env';
import { PortalAccess, isDistrictLevel, requireManagedClub } from './portalAccess';
import { BadRequestError, ForbiddenError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { PushResult, sendFcm } from '../config/push';
import { sendApns } from '../config/apns';

// Notifications (plan build step 7). An in-app list for everyone, email for leaders and
// District Directors who pick it, and push for Volunteers (tokens and switches are stored;
// sending needs a push provider key, see sendPush). Alerts never break the action that
// caused them: every send here catches its own errors.

// ---------- alert catalogue (from the design's settings screens) ----------

export const CLUB_ALERTS = {
  VOLUNTEER_JOINED: { group: 'Volunteers', label: 'New volunteer joins', hint: 'Someone asks to join or joins your club.' },
  STUDENT_ID_WAITING: {
    group: 'Volunteers',
    label: 'Student ID to check',
    hint: 'A student sends their student ID number to verify their student profile.',
    universityOnly: true,
  },
  PROJECT_REVIEWED: { group: 'Projects', label: 'Project reviewed', hint: 'The District Director approves or rejects a project.' },
  PROJECT_TOMORROW: { group: 'Projects', label: 'Day before a project', hint: 'Reminder with RSVPs and check-in details.' },
  REPORT_DUE: { group: 'Reports', label: 'Report due', hint: 'Reminders 3 days before and on the due date.' },
  SAFETY_CONCERN: { group: 'Reports', label: 'Safety concerns', hint: 'A Volunteer rates safety 2 or less after a project.' },
  REPORT_REVIEWED: { group: 'Reports', label: 'Report reviewed', hint: 'The District Director approves a report or asks for changes.' },
  MONTH_CHAPTER: { group: 'Volunteers', label: 'Chapter Volunteer of the month', hint: 'Who became your chapter’s Volunteer of the month, early each month.' },
  LETTER_REQUEST: { group: 'Volunteers', label: 'Recommendation letter requests', hint: 'A Volunteer asks for a recommendation letter.' },
  OLD_APP_REQUEST: { group: 'Volunteers', label: 'Old app history requests', hint: 'A Volunteer asks for their history from the old app.' },
  GEM_CLAIM_NEW: { group: 'Kindness Quest', label: 'New gem claim', hint: 'A volunteer sends a gem claim to review.' },
  MESSAGE_REVIEWED: { group: 'Messages', label: 'Push message reviewed', hint: 'The coordinator approves or rejects a push message.' },
  PARTNER_REVIEWED: { group: 'Partners', label: 'Partner reviewed', hint: 'The District Director approves or rejects a partner or a project partner.' },
  MEETING_ABSENT: { group: 'Meetings', label: 'Missed Exco meeting', hint: 'Your chapter is marked absent from the Saturday Exco meeting.' },
  BONUS_REVIEWED: { group: 'Points', label: 'Manual points reviewed', hint: 'The District Director approves or rejects manual points over 100.' },
  EXCELLENCE_CLARIFICATION: { group: 'Project excellence', label: 'Clarification or evidence requested', hint: 'The national team asks for changes or more evidence on an Excellence report.' },
  EXCELLENCE_DISCUSSION: { group: 'Project excellence', label: 'Evaluation discussion', hint: 'The national team schedules a discussion about a project.' },
  EXCELLENCE_RESULT: { group: 'Project excellence', label: 'Results published', hint: 'A project’s excellence score is published or updated.' },
  EXCELLENCE_FOLLOW_UP: { group: 'Project excellence', label: 'Follow-up reviews', hint: 'A follow-up commitment is coming up or overdue.' },
  EXCELLENCE_UPDATE: { group: 'Project excellence', label: 'Target changes', hint: 'A change to an approved target is approved or rejected.' },
} as const;
export type ClubAlert = keyof typeof CLUB_ALERTS;

export const DISTRICT_ALERTS = {
  PROJECT_SUBMITTED: { group: 'Projects and reports', label: 'New project sent for review', hint: 'A chapter sends a project proposal for your approval.' },
  REPORT_SUBMITTED: { group: 'Projects and reports', label: 'Report sent for review', hint: 'A chapter sends a project report for your review.' },
  BONUS_APPROVAL: { group: 'Points', label: 'Manual points to approve', hint: 'A coordinator gives a Volunteer more than 100 points at once.' },
  PARTNER_APPROVAL: { group: 'Partners', label: 'Partners to approve', hint: 'A new partner, a partner edit, or a partner added to a project.' },
  MONTH_CANDIDATES: { group: 'Volunteers', label: 'Volunteer of the month', hint: 'Candidates are ready for you to pick from at the start of each month.' },
  SAFETY_CONCERN: { group: 'Projects and reports', label: 'Safety concerns', hint: 'A Volunteer rates safety 2 or less after a project.' },
  PROJECT_CHANGED: { group: 'Projects and reports', label: 'Approved project changed', hint: 'A chapter moves the time or place of an approved project.' },
  SCHOOL_SUGGESTED: { group: 'Clubs', label: 'New school suggested', hint: 'A student’s school has no club yet and waits for you to create it.' },
} as const;
export type DistrictAlert = keyof typeof DISTRICT_ALERTS;

export const VOLUNTEER_ALERTS = {
  NEW_PROJECT: { group: 'Projects', label: 'New projects in your club', hint: 'When your club or your interest university posts a new project' },
  PROJECT_REMINDER: { group: 'Projects', label: 'Reminders', hint: 'When you say you’re going, 3 days, 1 day and 2 hours before, and a feedback request after' },
  PROJECT_CANCELLED: { group: 'Projects', label: 'Cancellations', hint: 'Always on, so you never go to a cancelled project', locked: true },
  PROJECT_CHANGED: { group: 'Projects', label: 'Time or place changes', hint: 'Always on, so you go at the right time and place', locked: true },
  PROJECT_SUSPENDED: { group: 'Projects', label: 'Suspended projects', hint: 'Always on: a project you took part in is suspended (or the suspension is lifted) and your points change', locked: true },
  POINTS_ADDED: { group: 'Points and levels', label: 'Points added', hint: 'When your points are approved' },
  LEVEL_UP: { group: 'Points and levels', label: 'Level up and certificate', hint: 'When you reach a new level' },
  FEED_THANKS: { group: 'Feed', label: 'Thanks from Volunteers', hint: 'When someone you met at a project says thanks or well done' },
  GEM_CLAIM_UPDATE: { group: 'Gems', label: 'Claim updates', hint: 'Approved, not approved, or gems changed' },
  INVITE_GEMS: { group: 'Gems', label: 'Friends you invited', hint: 'When a friend joins with your invite code' },
  MEMBERSHIP_UPDATE: { group: 'Club', label: 'Membership updates', hint: 'When your club verifies your student profile, or moves you' },
  CLUB_MESSAGE: { group: 'Club', label: 'Messages from your club', hint: 'News and updates your club leaders send' },
  MOVEMENT_MESSAGE: { group: 'ZeroPlastic', label: 'Messages to all Volunteers', hint: 'Important news from ZeroPlastic National Movement' },
  LETTER_UPDATE: { group: 'Awards', label: 'Recommendation letters', hint: 'When your letter is ready or needs changes' },
  MONTH_AWARD: { group: 'Awards', label: 'Volunteer of the month', hint: 'When you are chosen as Volunteer of the month' },
  REWARD_UPDATE: { group: 'Gems', label: 'Rewards', hint: 'When a reward you got is cancelled and your gems come back' },
  POSITION_UPDATE: { group: 'Club', label: 'Your positions', hint: 'When you are appointed to, or leave, an Exco, board or project role' },
} as const;
export type VolunteerAlert = keyof typeof VOLUNTEER_ALERTS;

const NEEDS_ACTION = new Set<string>(['VOLUNTEER_WAITING', 'STUDENT_ID_WAITING', 'PROJECT_SUBMITTED', 'REPORT_SUBMITTED', 'GEM_CLAIM_NEW', 'MESSAGE_APPROVAL', 'BONUS_APPROVAL', 'PARTNER_APPROVAL', 'REGISTRATION_WAITING', 'FOUNDER_MESSAGE', 'LETTER_REQUEST', 'OLD_APP_REQUEST', 'MONTH_CANDIDATES', 'EXCELLENCE_SUBMITTED', 'EXCELLENCE_ASSIGNED', 'EXCELLENCE_MODERATION', 'EXCELLENCE_APPROVAL', 'EXCELLENCE_TARGET_CHANGE', 'EXCELLENCE_CLARIFICATION', 'EXCELLENCE_CONFLICT', 'PUBLISH_READY', 'SCHOOL_SUGGESTED']);

export interface Message {
  title: string;
  body: string;
  link?: string;
}

// ---------- sending ----------

async function safely(what: string, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (err) {
    logger.error(`Notification failed (${what}): ${err instanceof Error ? err.message : String(err)}`);
  }
}

async function toPortalUsers(portalUserIds: string[], type: string, msg: Message) {
  const active = await prisma.portalUser.findMany({ where: { id: { in: [...new Set(portalUserIds)] }, status: 'ACTIVE' }, select: { id: true } });
  const ids = active.map((u) => u.id);
  if (!ids.length) return;
  await prisma.notification.createMany({
    data: ids.map((portalUserId) => ({ portalUserId, type, ...msg, needsAction: NEEDS_ACTION.has(type) })),
  });
  const emailTo = await prisma.portalUser.findMany({
    where: { id: { in: ids }, status: 'ACTIVE', notificationChannel: 'EMAIL' },
    select: { email: true },
  });
  for (const u of emailTo) {
    const link = msg.link ? `\n\nOpen it in the portal: ${env.portal.url}${msg.link}` : '';
    await safely(`email ${type}`, () => sendEmail(u.email, msg.title, `${msg.body}${link}\n\nZero Plastic portal`));
  }
}

/** Alerts a chapter's leaders, unless the chapter switched this alert off. */
export function notifyClubLeaders(clubId: string, type: ClubAlert, msg: Message) {
  return safely(type, async () => {
    const club = await prisma.club.findUnique({ where: { id: clubId }, select: { alertsOff: true } });
    if (!club || club.alertsOff.includes(type)) return;
    const roles = await prisma.portalRole.findMany({ where: { scope: 'CLUB', scopeId: clubId }, select: { portalUserId: true } });
    await toPortalUsers(roles.map((r) => r.portalUserId), type, msg);
  });
}

/** Alerts the head office, i.e. the national team and super admins, about a Volunteer without a club. */
export function notifyHeadOffice(type: ClubAlert, msg: Message) {
  return safely(type, async () => {
    const users = await prisma.portalUser.findMany({ where: { OR: [{ isSuperAdmin: true }, { roles: { some: { scope: 'NATIONAL' } } }] }, select: { id: true } });
    await toPortalUsers(users.map((u) => u.id), type, msg);
  });
}

/** Alerts a district's team (District Directors), unless the district switched this alert off. */
export function notifyDistrictTeam(districtId: string, type: DistrictAlert, msg: Message) {
  return safely(type, async () => {
    const district = await prisma.district.findUnique({ where: { id: districtId }, select: { alertsOff: true } });
    if (!district || district.alertsOff.includes(type)) return;
    const roles = await prisma.portalRole.findMany({ where: { scope: 'DISTRICT', scopeId: districtId }, select: { portalUserId: true } });
    await toPortalUsers(roles.map((r) => r.portalUserId), type, msg);
  });
}

/** Alerts specific portal users (e.g. a chapter's coordinators about a push message to approve). */
export function notifyPortalUsers(portalUserIds: string[], type: string, msg: Message) {
  return safely(type, () => toPortalUsers(portalUserIds, type, msg));
}

/** Alerts Volunteers: always in the app list; a phone push unless they switched it off (or push is false). */
export function notifyVolunteers(userIds: string[], type: VolunteerAlert, msg: Message, opts: { push?: boolean } = {}) {
  return safely(type, async () => {
    const ids = [...new Set(userIds)];
    if (!ids.length) return;
    await prisma.notification.createMany({ data: ids.map((userId) => ({ userId, type, ...msg })) });
    if (opts.push === false) return;
    const locked = 'locked' in VOLUNTEER_ALERTS[type];
    const active = await prisma.user.findMany({
      where: { id: { in: ids }, status: 'ACTIVE' },
      select: { pushOff: true, pushTokens: { select: { token: true, platform: true } } },
    });
    // Checked here, not in the query: pushOff is NULL until a Volunteer changes a switch, and SQL's
    // NOT (NULL contains x) is never true, so a query filter silently skips those Volunteers.
    const pushTo = locked ? active : active.filter((u) => !u.pushOff.includes(type));
    logger.info(`Push ${type}: ${ids.length} Volunteer(s), ${pushTo.length} with this alert on, ${pushTo.filter((u) => u.pushTokens.length).length} with a registered phone`);
    await sendPush(pushTo.flatMap((u) => u.pushTokens), msg);
  });
}

// ---------- every Volunteer at once (super admin messages) ----------

const EVERYONE = { status: 'ACTIVE', deletedAt: null } satisfies Prisma.UserWhereInput;

/** Phones of active Volunteers signed in to the app who haven't switched this alert off. */
async function everyonesPhones(type: VolunteerAlert) {
  const users = await prisma.user.findMany({
    where: { ...EVERYONE, pushTokens: { some: {} } },
    select: { pushOff: true, pushTokens: { select: { token: true, platform: true } } },
  });
  // Filtered here, not in the query: see notifyVolunteers.
  return users.filter((u) => !u.pushOff.includes(type));
}

/** How many Volunteers a message to everyone reaches: in the app's list, and as a phone alert. */
export async function everyoneReach(type: VolunteerAlert) {
  const [volunteers, withPhone] = await Promise.all([prisma.user.count({ where: EVERYONE }), everyonesPhones(type)]);
  return { volunteers, withPhone: withPhone.length };
}

/** Puts a message in every active Volunteer's list with one statement, so it's all or nothing. Returns how many. */
export function listForEveryone(tx: Prisma.TransactionClient, type: VolunteerAlert, msg: Message, now: Date) {
  return tx.$executeRaw`
    INSERT INTO "notifications" ("id", "userId", "type", "title", "body", "link", "createdAt")
    SELECT gen_random_uuid(), "id", ${type}, ${msg.title}, ${msg.body}, ${msg.link ?? null}, ${now}
    FROM "users" WHERE "status" = 'ACTIVE' AND "deletedAt" IS NULL`;
}

/** The phone alerts of a message to everyone. Can take a while with many phones. */
export async function pushToEveryone(type: VolunteerAlert, msg: Message) {
  const tokens = (await everyonesPhones(type)).flatMap((u) => u.pushTokens);
  return { phones: tokens.length, accepted: await sendPush(tokens, msg) };
}

/** Removes an alert whose cause was taken back (e.g. a gem review undone within 10 minutes). */
export function withdrawVolunteerAlert(userId: string, type: VolunteerAlert, link: string) {
  return safely(`withdraw ${type}`, () => prisma.notification.deleteMany({ where: { userId, type, link } }));
}

/**
 * Phone push: Android through Firebase Cloud Messaging (config/push.ts), iPhones straight to
 * Apple (config/apns.ts). Tokens either service reports as gone are deleted. Returns how many were accepted.
 */
async function sendPush(tokens: { token: string; platform: string }[], msg: Message) {
  const android = tokens.filter((t) => t.platform === 'android').map((t) => t.token);
  const ios = tokens.filter((t) => t.platform === 'ios').map((t) => t.token);
  const results = await Promise.all([android.length ? sendFcm(android, msg) : null, ios.length ? sendApns(ios, msg) : null]);
  const dead = results.flatMap((r) => r?.deadTokens ?? []);
  const summary = (name: string, total: number, r: PushResult | null) => `${name} ${r?.sent ?? 0} of ${total} accepted, ${r?.deadTokens.length ?? 0} gone`;
  if (tokens.length) logger.info(`Push result: ${summary('Android', android.length, results[0])}; ${summary('iPhone', ios.length, results[1])}`);
  if (dead.length) await prisma.pushToken.deleteMany({ where: { token: { in: dead } } });
  return results.reduce((n, r) => n + (r?.sent ?? 0), 0);
}

// ---------- lists (portal and app) ----------

type Owner = { portalUserId: string } | { userId: string };

async function list(owner: Owner, filter: 'all' | 'action', before?: string, limit = 30) {
  const where: Prisma.NotificationWhereInput = {
    ...owner,
    ...(filter === 'action' ? { needsAction: true, readAt: null } : {}),
    ...(before ? { createdAt: { lt: new Date(before) } } : {}),
  };
  const [items, unread, needsAction] = await Promise.all([
    prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit + 1 }),
    prisma.notification.count({ where: { ...owner, readAt: null } }),
    prisma.notification.count({ where: { ...owner, needsAction: true, readAt: null } }),
  ]);
  const page = items.slice(0, limit);
  return {
    items: page.map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      link: n.link,
      needsAction: n.needsAction && !n.readAt,
      read: !!n.readAt,
      createdAt: n.createdAt,
    })),
    unread,
    needsAction,
    nextBefore: items.length > limit ? page[page.length - 1].createdAt.toISOString() : null,
  };
}

async function markRead(owner: Owner, id: string | null, now = new Date()) {
  if (id) {
    const res = await prisma.notification.updateMany({ where: { id, ...owner, readAt: null }, data: { readAt: now } });
    if (!res.count && !(await prisma.notification.count({ where: { id, ...owner } }))) throw new NotFoundError('Notification not found.');
  } else {
    await prisma.notification.updateMany({ where: { ...owner, readAt: null }, data: { readAt: now } });
  }
}

export const portalList = (portalUserId: string, filter: 'all' | 'action', before?: string) => list({ portalUserId }, filter, before);
export const portalMarkRead = (portalUserId: string, id: string | null) => markRead({ portalUserId }, id);
export const myList = (userId: string, before?: string) => list({ userId }, 'all', before);
export const myMarkRead = (userId: string, id: string | null) => markRead({ userId }, id);

// ---------- settings ----------

export async function getPortalChannel(portalUserId: string) {
  const u = await prisma.portalUser.findUniqueOrThrow({ where: { id: portalUserId }, select: { notificationChannel: true, email: true } });
  return { channel: u.notificationChannel, email: u.email };
}

export async function setPortalChannel(portalUserId: string, channel: NotificationChannel) {
  await prisma.portalUser.update({ where: { id: portalUserId }, data: { notificationChannel: channel } });
  return getPortalChannel(portalUserId);
}

function switches<T extends Record<string, { group: string; label: string; hint: string }>>(catalogue: T, off: string[], skip: (k: string) => boolean = () => false) {
  return Object.entries(catalogue)
    .filter(([type]) => !skip(type))
    .map(([type, a]) => ({ type, group: a.group, label: a.label, hint: a.hint, on: !off.includes(type), locked: 'locked' in a }));
}

export async function getClubAlerts(access: PortalAccess, clubId: string) {
  const club = await requireManagedClub(access, clubId);
  // District clubs have no approval step, so that alert is hidden there.
  const skip = (t: string) => club.type !== 'UNIVERSITY' && 'universityOnly' in CLUB_ALERTS[t as ClubAlert];
  return { canEdit: access.clubIds.includes(clubId) || access.superAdmin, alerts: switches(CLUB_ALERTS, club.alertsOff, skip) };
}

export async function setClubAlert(access: PortalAccess, clubId: string, type: string, on: boolean) {
  await requireManagedClub(access, clubId);
  if (!access.clubIds.includes(clubId) && !access.superAdmin) throw new ForbiddenError('Only the chapter’s leaders can change its alerts.');
  if (!(type in CLUB_ALERTS)) throw new BadRequestError('This alert doesn’t exist.');
  await setOff('club', clubId, type, on);
  return getClubAlerts(access, clubId);
}

export async function getDistrictAlerts(access: PortalAccess, districtId: string) {
  if (!isDistrictLevel(access, districtId)) throw new ForbiddenError('Only the district team can see its alerts.');
  const d = await prisma.district.findUnique({ where: { id: districtId } });
  if (!d) throw new NotFoundError('District not found.');
  return { canEdit: true, alerts: switches(DISTRICT_ALERTS, d.alertsOff) };
}

export async function setDistrictAlert(access: PortalAccess, districtId: string, type: string, on: boolean) {
  if (!isDistrictLevel(access, districtId)) throw new ForbiddenError('Only the district team can change its alerts.');
  if (!(type in DISTRICT_ALERTS)) throw new BadRequestError('This alert doesn’t exist.');
  await setOff('district', districtId, type, on);
  return getDistrictAlerts(access, districtId);
}

async function setOff(kind: 'club' | 'district', id: string, type: string, on: boolean) {
  const row = kind === 'club'
    ? await prisma.club.findUniqueOrThrow({ where: { id }, select: { alertsOff: true } })
    : await prisma.district.findUniqueOrThrow({ where: { id }, select: { alertsOff: true } });
  const off = new Set(row.alertsOff);
  if (on) off.delete(type);
  else off.add(type);
  const data = { alertsOff: [...off] };
  if (kind === 'club') await prisma.club.update({ where: { id }, data });
  else await prisma.district.update({ where: { id }, data });
}

/** `feed`: asked by app 2.1.0 and later. Older versions have no Feed, so they don't get its switch. */
export async function getMySettings(userId: string, feed = false) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { pushOff: true } });
  return { alerts: switches(VOLUNTEER_ALERTS, u.pushOff).filter((a) => feed || a.type !== 'FEED_THANKS') };
}

export async function setMySetting(userId: string, type: string, on: boolean, feed = false) {
  if (!(type in VOLUNTEER_ALERTS)) throw new BadRequestError('This alert doesn’t exist.');
  if ('locked' in VOLUNTEER_ALERTS[type as VolunteerAlert]) throw new BadRequestError('Cancellations are always on.');
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { pushOff: true } });
  const off = new Set(u.pushOff);
  if (on) off.delete(type);
  else off.add(type);
  await prisma.user.update({ where: { id: userId }, data: { pushOff: [...off] } });
  return getMySettings(userId, feed);
}

export async function savePushToken(userId: string, token: string, platform: string) {
  await prisma.pushToken.upsert({ where: { token }, create: { userId, token, platform }, update: { userId, platform } });
}

export async function deletePushToken(userId: string, token: string) {
  await prisma.pushToken.deleteMany({ where: { userId, token } });
}
