import { isUnder18 } from '../utils/age';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';
import { verifiedIds } from '../utils/verified';
import { PortalAccess, requireCoordinatorClub } from './portalAccess';
import { currentTitles } from './positionService';
import { LEVELS, addedTotals, levelFor } from './pointsService';
import { notifyVolunteers } from './notificationService';
import { send as sendToFounder } from './founderInboxService';

// The Feed (approved by the founder on 25 Dec 2026, rules in docs/DECISIONS.md "Volunteer Feed").
// A Volunteer sees only people they have met: both checked in to the same in-person project, or
// both served on its committee. Being in the same club or university is not enough. They show to
// each other from the moment both have checked in. Online projects never count here.
// Phone, email and birthday never leave this file, and neither does the public profile link
// (that page shows the email). Every request about a person checks again that the two have met.

const DAY = 24 * 60 * 60 * 1000;
const SL_OFFSET = 330 * 60 * 1000;
/** News, the "New" tag and "for Sunday" cover this many days. */
const NEWS_DAYS = 7;
const MAX_NEWS = 8;
const GOING_DAYS = 14;
/** Fewer than this and "people you know" would point at one person. */
const GOING_MIN = 2;
const SEARCH_MAX = 50;
const ADULT_AGE = 18;

// ---------- who can be seen ----------

const visibilityFields = {
  feedShow: true,
  feedHiddenAt: true,
  profile: { select: { name: true, imageUrl: true, birthday: true } },
} satisfies Prisma.UserSelect;
type VisibilityFields = { feedShow: boolean | null; feedHiddenAt: Date | null; profile: { birthday: Date | null } | null };

/** Under 18, or we don't know their age: they start hidden until they switch it on themselves. */
function startsHidden(u: VisibilityFields, now: Date) {
  return !u.profile?.birthday || isUnder18(u.profile.birthday, now);
}

/** Staff's choice wins, then the Volunteer's own, then the starting position. */
export function showsInFeed(u: VisibilityFields, now: Date) {
  if (u.feedHiddenAt) return false;
  return u.feedShow ?? !startsHidden(u, now);
}

// ---------- the projects someone took part in ----------

interface Part {
  /** "project:<id>", or "old:<id>" for a project from the old app. */
  key: string;
  title: string;
  date: Date | null;
  ended: boolean;
  checkedIn: boolean;
  committee: boolean;
}

/** Project ids where they were there: checked in or marked by the leaders, and not a no-show. */
async function attendedIds(where: { userId?: string; projectId?: { in: string[] } }) {
  const [atts, fixes] = await Promise.all([
    prisma.attendance.findMany({ where, select: { projectId: true, userId: true } }),
    prisma.attendanceFix.findMany({ where, select: { projectId: true, userId: true, status: true } }),
  ]);
  const at = new Map<string, { projectId: string; userId: string }>();
  for (const a of atts) at.set(`${a.projectId}/${a.userId}`, a);
  for (const f of fixes) {
    if (f.status === 'NO_SHOW') at.delete(`${f.projectId}/${f.userId}`);
    else at.set(`${f.projectId}/${f.userId}`, f);
  }
  return [...at.values()];
}

const oldCounted = { checkedIn: true, excluded: false } satisfies Prisma.OldAppEntryWhereInput;

/**
 * Everything a Volunteer took part in, newest first: in-person projects of this app and everything
 * from the old app (which doesn't say what was online). Being on a committee counts from the start.
 */
async function partsOf(userId: string, now: Date): Promise<Map<string, Part>> {
  const [attended, roles, old] = await Promise.all([
    attendedIds({ userId }),
    prisma.projectRole.findMany({ where: { userId }, select: { projectId: true } }),
    prisma.oldAppEntry.findMany({ where: { userId, ...oldCounted }, select: { happenedAt: true, project: { select: { id: true, name: true, startAt: true } } } }),
  ]);
  const there = new Set(attended.map((a) => a.projectId));
  const committee = new Set(roles.map((r) => r.projectId));
  const projects = await prisma.project.findMany({
    where: { id: { in: [...new Set([...there, ...committee])] }, deletedAt: null, status: 'APPROVED', format: 'IN_PERSON' },
    select: { id: true, title: true, startAt: true, durationMinutes: true },
  });
  const started = projects.filter((p) => there.has(p.id) || (p.startAt && p.startAt <= now));
  const parts: Part[] = started.map((p) => ({
    key: `project:${p.id}`,
    title: p.title ?? 'Project',
    date: p.startAt,
    ended: !!p.startAt && p.startAt.getTime() + (p.durationMinutes ?? 0) * 60_000 <= now.getTime(),
    checkedIn: there.has(p.id),
    committee: committee.has(p.id),
  }));
  for (const e of old) {
    parts.push({
      key: `old:${e.project.id}`,
      title: e.project.name ?? 'Old app project (name not kept)',
      date: e.project.startAt ?? e.happenedAt,
      ended: true,
      checkedIn: true,
      committee: false,
    });
  }
  parts.sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0) || a.key.localeCompare(b.key));
  return new Map(parts.map((p) => [p.key, p]));
}

// ---------- the known network ----------

interface Known {
  id: string;
  name: string;
  imageUrl: string | null;
  /** Projects both were at, newest first. */
  shared: Part[];
  /** The two were on the committee of the most recent one together. */
  committeeWithYou: boolean;
}

/** Everyone this Volunteer has met and may see. With `onlyId`, just that person. */
async function networkOf(userId: string, now: Date, onlyId?: string): Promise<{ parts: Map<string, Part>; people: Known[] }> {
  const parts = await partsOf(userId, now);
  const all = [...parts.values()];
  const ids = (list: Part[], kind: 'project' | 'old') => list.filter((p) => p.key.startsWith(`${kind}:`)).map((p) => p.key.slice(kind.length + 1));
  const other = onlyId ?? { not: userId };
  const [attended, roles, old, blocks] = await Promise.all([
    attendedIds({ projectId: { in: ids(all.filter((p) => p.checkedIn), 'project') }, ...(onlyId ? { userId: onlyId } : {}) }),
    prisma.projectRole.findMany({ where: { projectId: { in: ids(all.filter((p) => p.committee), 'project') }, userId: other }, select: { projectId: true, userId: true } }),
    prisma.oldAppEntry.findMany({
      where: { projectId: { in: ids(all, 'old').map(Number) }, userId: onlyId ?? { not: null }, ...oldCounted },
      select: { projectId: true, userId: true },
    }),
    prisma.feedBlock.findMany({ where: { OR: [{ blockerId: userId }, { blockedId: userId }] }, select: { blockerId: true, blockedId: true } }),
  ]);

  const hidden = new Set([userId, ...blocks.map((b) => (b.blockerId === userId ? b.blockedId : b.blockerId))]);
  const met = new Map<string, Set<string>>();
  const add = (person: string, key: string) => {
    if (hidden.has(person)) return;
    met.set(person, (met.get(person) ?? new Set()).add(key));
  };
  for (const a of attended) add(a.userId, `project:${a.projectId}`);
  for (const r of roles) add(r.userId, `project:${r.projectId}`);
  for (const o of old) add(o.userId!, `old:${o.projectId}`);
  const served = new Set(roles.map((r) => `${r.userId}/project:${r.projectId}`));

  const users = await prisma.user.findMany({
    where: { id: { in: [...met.keys()] }, deletedAt: null, status: 'ACTIVE' },
    select: { id: true, ...visibilityFields },
  });
  const people: Known[] = [];
  for (const u of users) {
    if (!u.profile?.name || !showsInFeed(u, now)) continue;
    const keys = met.get(u.id)!;
    // `parts` is newest first, so this is too.
    const shared = all.filter((p) => keys.has(p.key));
    people.push({ id: u.id, name: u.profile.name, imageUrl: u.profile.imageUrl, shared, committeeWithYou: served.has(`${u.id}/${shared[0].key}`) });
  }
  const order = new Map(all.map((p, i) => [p.key, i]));
  people.sort((a, b) => order.get(a.shared[0].key)! - order.get(b.shared[0].key)! || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return { parts, people };
}

/** The person, if the two have met and they may be seen. The same answer whatever the reason, so it gives nothing away. */
async function requireKnown(userId: string, personId: string, now: Date) {
  const { people } = await networkOf(userId, now, personId);
  if (!people.length) throw new NotFoundError('You can only see Volunteers you’ve met at a project.');
  return people[0];
}

/** Photo, name, level and marks: what a card in the Feed shows. */
async function cards(people: Known[]) {
  const ids = people.map((p) => p.id);
  const [totals, verified] = await Promise.all([addedTotals(ids), verifiedIds(ids)]);
  return people.map((p) => {
    const marks = totals.get(p.id)?.points ?? 0;
    return { id: p.id, name: p.name, imageUrl: p.imageUrl, verified: verified.has(p.id), level: levelFor(marks).level.name, marks };
  });
}

// ---------- wording ----------

const local = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Colombo', ...o }).format(d);
const dayNo = (d: Date) => Math.floor((d.getTime() + SL_OFFSET) / DAY);
const dayLabel = (d: Date) => local(d, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');

/** "a Super Hero", "a Certified Volunteer": some level names are nouns, some aren't. */
const levelWords = (name: string) => (/(Hero|Titan)$/.test(name) ? `a ${name}` : `a ${name} Volunteer`);

/** "today", or "Sunday" while the project is less than a week old. */
function recentDay(p: Part, now: Date) {
  if (!p.date) return null;
  const days = dayNo(now) - dayNo(p.date);
  return days === 0 ? 'today' : days > 0 && days < NEWS_DAYS ? local(p.date, { weekday: 'long' }) : null;
}

// ---------- the Feed ----------

export async function myFeed(userId: string, offset: number, limit: number, now = new Date()) {
  const { parts, people } = await networkOf(userId, now);
  const page = people.slice(offset, offset + limit);
  const shown = await cards(page);
  const inGroup = new Map<string, number>();
  for (const p of people) inGroup.set(p.shared[0].key, (inGroup.get(p.shared[0].key) ?? 0) + 1);
  const groups = [...new Set(page.map((p) => p.shared[0].key))].map((key) => {
    const p = parts.get(key)!;
    return {
      key,
      title: p.title,
      date: p.date,
      people: inGroup.get(key)!,
      isNew: !!p.date && now.getTime() - p.date.getTime() < NEWS_DAYS * DAY,
    };
  });
  return {
    total: people.length,
    groups,
    people: shown.map((c, i) => ({ ...c, group: page[i].shared[0].key, committeeWithYou: page[i].committeeWithYou })),
    nextOffset: offset + limit < people.length ? offset + limit : null,
    // On the first page only.
    news: offset === 0 ? await newsFor(userId, people, now) : null,
  };
}

type NewsItem = {
  id: string;
  type: 'THANKS' | 'WELL_DONE' | 'LEVEL' | 'GOING';
  at: Date;
  person: { id: string; name: string; imageUrl: string | null; verified: boolean } | null;
  /** Shown as `bold` followed by `text`, with `detail` under it. */
  bold: string;
  text: string;
  detail: string | null;
  projectId: string | null;
  /** The one-tap button: send thanks or well done (done: already sent), or open the project. */
  action: { kind: 'THANKS' | 'WELL_DONE' | 'PROJECT'; label: string; doneLabel: string; done: boolean } | null;
};

async function newsFor(userId: string, people: Known[], now: Date) {
  const known = new Map(people.map((p) => [p.id, p]));
  const ids = [...known.keys()];
  const since = new Date(now.getTime() - NEWS_DAYS * DAY);
  const [received, levelUps, going] = await Promise.all([
    prisma.feedThanks.findMany({ where: { toId: userId, fromId: { in: ids }, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, take: 20 }),
    prisma.notification.findMany({ where: { type: 'LEVEL_UP', userId: { in: ids }, createdAt: { gte: since } }, orderBy: { createdAt: 'desc' }, select: { userId: true, title: true, createdAt: true } }),
    goingProjects(userId, ids, now),
  ]);

  // The newest level of each person, if they still have it (marks can be taken back).
  const levels = new Map<string, { key: string; name: string; at: Date; marks: number }>();
  const totals = await addedTotals([...new Set(levelUps.map((l) => l.userId!))]);
  for (const l of levelUps) {
    if (levels.has(l.userId!)) continue;
    const marks = totals.get(l.userId!)?.points ?? 0;
    const level = levelFor(marks).level;
    if (level.min > 0 && l.title === `You reached ${level.name}`) levels.set(l.userId!, { key: level.key, name: level.name, at: l.createdAt, marks });
  }

  const [verified, sent] = await Promise.all([
    verifiedIds([...new Set([...received.map((r) => r.fromId), ...levels.keys()])]),
    prisma.feedThanks.findMany({ where: { fromId: userId, toId: { in: [...new Set([...received.map((r) => r.fromId), ...levels.keys()])] } }, select: { toId: true, about: true } }),
  ]);
  const isSent = new Set(sent.map((s) => `${s.toId}/${s.about}`));
  const personOf = (id: string) => {
    const p = known.get(id)!;
    return { id, name: p.name, imageUrl: p.imageUrl, verified: verified.has(id) };
  };

  const items: NewsItem[] = [];
  for (const r of received) {
    const p = known.get(r.fromId)!;
    if (r.kind === 'WELL_DONE') {
      const level = LEVELS.find((l) => `level:${l.key}` === r.about);
      items.push({ id: r.id, type: 'WELL_DONE', at: r.createdAt, person: personOf(p.id), bold: p.name, text: 'says well done', detail: level ? `You reached ${level.name}` : null, projectId: null, action: null });
      continue;
    }
    const about = p.shared.find((s) => s.key === r.about);
    if (!about) continue;
    const day = recentDay(about, now);
    // Saying thanks back is always for the latest project of the two, so an older one has no button.
    const latest = p.shared[0].key === r.about;
    items.push({
      id: r.id,
      type: 'THANKS',
      at: r.createdAt,
      person: personOf(p.id),
      bold: p.name,
      text: day ? `says thanks for ${day}` : 'says thanks',
      detail: about.title,
      projectId: null,
      action: latest ? { kind: 'THANKS', label: 'Say thanks back', doneLabel: 'Thanks sent', done: isSent.has(`${p.id}/${r.about}`) } : null,
    });
  }
  for (const [id, l] of levels) {
    items.push({
      id: `level:${id}:${l.key}`,
      type: 'LEVEL',
      at: l.at,
      person: personOf(id),
      bold: known.get(id)!.name,
      text: `is now ${levelWords(l.name)}`,
      detail: `${Math.floor(l.marks).toLocaleString('en-US')} marks`,
      projectId: null,
      action: { kind: 'WELL_DONE', label: 'Say well done', doneLabel: 'Well done sent', done: isSent.has(`${id}/level:${l.key}`) },
    });
  }
  items.sort((a, b) => b.at.getTime() - a.at.getTime());
  const list = [...items.slice(0, MAX_NEWS - going.length), ...going];
  if (!list.length) return null;
  return { title: list.every((i) => dayNo(i.at) === dayNo(now)) ? 'Today' : 'This week', items: list };
}

/** Coming projects that people I know said they're going to. A count, never names. */
async function goingProjects(userId: string, ids: string[], now: Date): Promise<NewsItem[]> {
  if (ids.length < GOING_MIN) return [];
  const counts = await prisma.rsvp.groupBy({
    by: ['projectId'],
    where: {
      userId: { in: ids },
      status: 'GOING',
      project: {
        deletedAt: null,
        status: 'APPROVED',
        rsvpClosed: false,
        startAt: { gt: now, lte: new Date(now.getTime() + GOING_DAYS * DAY) },
        // Not the ones I've already answered.
        rsvps: { none: { userId } },
      },
    },
    _count: { userId: true },
  });
  const top = counts.filter((c) => c._count.userId >= GOING_MIN).sort((a, b) => b._count.userId - a._count.userId).slice(0, 2);
  const projects = await prisma.project.findMany({ where: { id: { in: top.map((t) => t.projectId) } }, select: { id: true, title: true, startAt: true } });
  return top.flatMap((t) => {
    const p = projects.find((x) => x.id === t.projectId);
    if (!p) return [];
    return [{
      id: `going:${p.id}`,
      type: 'GOING' as const,
      at: now,
      person: null,
      bold: `${t._count.userId} people you know`,
      text: `are going to ${p.title ?? 'a project'}`,
      detail: `${dayLabel(p.startAt!)}, ${local(p.startAt!, { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase()}`,
      projectId: p.id,
      action: { kind: 'PROJECT' as const, label: 'I’m going', doneLabel: 'I’m going', done: false },
    }];
  });
}

/** Search by name or project, only among people they've met. */
export async function searchFeed(userId: string, q: string, now = new Date()) {
  const { people } = await networkOf(userId, now);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  const found = people.flatMap((p) => {
    if (matches(p.name)) return [{ p, project: p.shared[0], byName: true }];
    const project = p.shared.find((s) => matches(s.title));
    return project ? [{ p, project, byName: false }] : [];
  });
  found.sort((a, b) => Number(b.byName) - Number(a.byName));
  const page = found.slice(0, SEARCH_MAX);
  const shown = await cards(page.map((f) => f.p));
  return { total: people.length, found: found.length, items: shown.map((c, i) => ({ ...c, project: page[i].project.title, date: page[i].project.date })) };
}

export async function personProfile(userId: string, personId: string, now = new Date()) {
  const person = await requireKnown(userId, personId, now);
  const [card] = await cards([person]);
  const shared = new Set(person.shared.map((s) => s.key));
  // Where someone is right now is only for the people there with them: other projects show once they've ended.
  const theirs = [...(await partsOf(personId, now)).values()].filter((p) => p.ended || shared.has(p.key));
  const latest = person.shared[0];
  const day = recentDay(latest, now);
  const [sent, titles] = await Promise.all([
    prisma.feedThanks.findUnique({ where: { fromId_toId_about: { fromId: userId, toId: personId, about: latest.key } } }),
    currentTitles(personId),
  ]);
  return {
    ...card,
    titles,
    metAt: person.shared.length,
    committeeWithYou: person.committeeWithYou,
    projectCount: theirs.length,
    projects: theirs.map((p) => ({ key: p.key, title: p.title, date: p.date, youWereThere: shared.has(p.key) })),
    thanks: { label: day ? `Say thanks for ${day}` : 'Say thanks', sent: !!sent },
  };
}

// ---------- one-tap thanks ----------

/** Thanks for the latest project of the two, or well done on a new level. Once for each. */
export async function sayThanks(userId: string, personId: string, kind: 'THANKS' | 'WELL_DONE', now = new Date()) {
  const person = await requireKnown(userId, personId, now);
  const me = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: visibilityFields });
  // They'd get a name they aren't allowed to see.
  if (me.feedHiddenAt) throw new ConflictError('You can’t send this while your profile is hidden from the Feed. Talk to your club leaders.');
  if (!showsInFeed(me, now)) throw new ConflictError('You’re hidden in the Feed. Switch on “Show me in the Feed” in Feed settings first.');
  const latest = person.shared[0];
  let about = latest.key;
  let level = null;
  if (kind === 'WELL_DONE') {
    level = levelFor((await addedTotals([personId])).get(personId)?.points ?? 0).level;
    if (level.min === 0) throw new BadRequestError('This Volunteer hasn’t reached a new level.');
    about = `level:${level.key}`;
  }
  const { count } = await prisma.feedThanks.createMany({ data: [{ fromId: userId, toId: personId, kind, about, createdAt: now }], skipDuplicates: true });
  if (!count) return;
  const name = me.profile?.name ?? 'A Volunteer';
  await notifyVolunteers([personId], 'FEED_THANKS', {
    title: level ? `${name} says well done` : `${name} says thanks`,
    body: level ? `You reached ${level.name}.` : `For ${latest.title}${latest.date ? `, ${dayLabel(latest.date)}` : ''}.`,
    link: `person:${userId}`,
  });
}

// ---------- report and block ----------

/** Goes to the Founder inbox, which only super admins read. With `block`, the two stop seeing each other. */
export async function reportPerson(userId: string, personId: string, input: { reason: string; block: boolean }, now = new Date()) {
  const person = await requireKnown(userId, personId, now);
  const club = await prisma.clubMembership.findFirst({ where: { userId: personId, status: { in: ['ACTIVE', 'SUSPENDED'] } }, select: { club: { select: { name: true } } } });
  await sendToFounder(userId, {
    kind: 'COMPLAINT',
    subject: `Feed profile reported: ${person.name}`,
    body: `${input.reason}\n\nReported Volunteer: ${person.name}${club ? `, ${club.club.name}` : ''}\nTo hide them, open their page in the portal under Volunteers and use “Feed in the app”.`,
    attachments: [],
  });
  if (input.block) await prisma.feedBlock.createMany({ data: [{ blockerId: userId, blockedId: personId }], skipDuplicates: true });
}

export async function unblock(userId: string, personId: string) {
  await prisma.feedBlock.deleteMany({ where: { blockerId: userId, blockedId: personId } });
}

// ---------- the Volunteer's own switch ----------

export async function mySettings(userId: string, now = new Date()) {
  const [me, blocks] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: visibilityFields }),
    prisma.feedBlock.findMany({
      where: { blockerId: userId, blocked: { deletedAt: null } },
      select: { blocked: { select: { id: true, profile: { select: { name: true } } } } },
      orderBy: { createdAt: 'desc' },
    }),
  ]);
  return {
    show: showsInFeed(me, now),
    // Staff hid them: the switch is locked. The reason stays in the portal.
    lockedByStaff: !!me.feedHiddenAt,
    // Nobody chose yet and they are under 18 (or gave no birthday).
    startsHidden: me.feedShow === null && startsHidden(me, now),
    blocked: blocks.map((b) => ({ id: b.blocked.id, name: b.blocked.profile?.name ?? 'Volunteer' })),
  };
}

export async function changeMySettings(userId: string, show: boolean) {
  const me = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { feedHiddenAt: true } });
  if (me.feedHiddenAt) throw new ConflictError('Your club leaders have hidden your profile from the Feed. Talk to them to change it.');
  await prisma.user.update({ where: { id: userId }, data: { feedShow: show } });
  return mySettings(userId);
}

// ---------- portal ----------

/** For the Volunteer's page in the portal. */
export async function feedStatus(userId: string, now = new Date()) {
  const u = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { ...visibilityFields, feedHiddenReason: true, feedHiddenById: true } });
  const by = u.feedHiddenById ? await prisma.portalUser.findUnique({ where: { id: u.feedHiddenById }, select: { name: true } }) : null;
  return {
    shows: showsInFeed(u, now),
    hiddenByStaff: u.feedHiddenAt ? { at: u.feedHiddenAt, by: by?.name ?? null, reason: u.feedHiddenReason } : null,
    // What applies when staff don't hide them.
    ownChoice: u.feedShow,
    startsHidden: startsHidden(u, now),
  };
}

/** Coordinator and above, for Volunteers who are in the club now. */
export async function setFeedVisibility(access: PortalAccess, clubId: string, membershipId: string, input: { show: boolean; reason?: string }, now = new Date()) {
  await requireCoordinatorClub(access, clubId);
  const m = await prisma.clubMembership.findFirst({ where: { id: membershipId, clubId, status: { in: ['ACTIVE', 'SUSPENDED'] } }, select: { userId: true } });
  if (!m) throw new NotFoundError('Volunteer not found in this chapter.');
  return saveFeedVisibility(access, m.userId, input, now);
}

/** The caller has checked that this person may change it. */
export async function saveFeedVisibility(access: PortalAccess, userId: string, input: { show: boolean; reason?: string }, now = new Date()) {
  await prisma.user.update({
    where: { id: userId },
    data: input.show
      ? { feedHiddenAt: null, feedHiddenReason: null, feedHiddenById: null }
      : { feedHiddenAt: now, feedHiddenReason: input.reason, feedHiddenById: access.portalUserId },
  });
  return feedStatus(userId, now);
}
