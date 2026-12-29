import { parsePhoneNumberFromString } from 'libphonenumber-js';

// Turns the previous app's records into the marks and history we keep (docs/DECISIONS.md, "Old app
// history"). Pure functions: nothing here touches the database.

export interface OldAppDump {
  users: Array<{
    id: number;
    firstName: string;
    lastName: string;
    email: string;
    mobile: string;
    countryCode: string;
    organisation: string | null;
    district: string | null;
    /** UTC, "YYYY-MM-DD HH:MM:SS". */
    createdAt: string | null;
  }>;
  /** Times are Sri Lankan clock times. */
  projects: Array<{ id: number; name: string; marks: number | null; startAt: string | null; endAt: string | null; place: string | null }>;
  /** state 1: checked in only. state 2: checked in and out. */
  attendance: Array<{ projectId: number; userId: number; state: 1 | 2; marks: number | null; inAt: string | null; outAt: string | null }>;
  handMarks: Array<{ projectId: number; userId: number; marks: number | null; note: string | null }>;
}

export interface BuiltVolunteer {
  id: number;
  firstName: string;
  lastName: string;
  email: string | null;
  mobile: string | null;
  organisation: string | null;
  district: string | null;
  registeredAt: Date | null;
  since: Date | null;
}
export interface BuiltProject {
  id: number;
  name: string | null;
  startAt: Date | null;
  endAt: Date | null;
  place: string | null;
  marks: number;
  people: number;
  bothPeople: number;
  leftOut: 'TEST' | null;
}
export interface BuiltEntry {
  volunteerId: number;
  projectId: number;
  happenedAt: Date | null;
  checkedIn: boolean;
  checkedOut: boolean;
  minutes: number;
  attendedMarks: number;
  handMarks: number;
  note: string | null;
  marks: number;
  needsCheck: boolean;
}

const TEST_NAME = /\btest(s|ing)?\b/i;

/** Why a project's marks don't count, or null. Small projects do count (docs/DECISIONS.md). */
export function leftOut(p: { name: string | null }): BuiltProject['leftOut'] {
  return p.name && TEST_NAME.test(p.name) ? 'TEST' : null;
}

/** Hand-added marks above this for one project look like a total of several projects. */
export const CHECK_HAND_MARKS_OVER = 300;
/** No single project counts for more hours than this. */
const MAX_MINUTES = 12 * 60;
const SL_OFFSET_MS = 330 * 60 * 1000;

const round2 = (n: number) => Math.round(n * 100) / 100;
const text = (s: string | null | undefined) => s?.trim().replace(/\s+/g, ' ') || null;

function utc(s: string | null): Date | null {
  if (!s || s.startsWith('0000')) return null;
  const d = new Date(`${s.replace(' ', 'T')}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}
function sriLanka(s: string | null): Date | null {
  const d = utc(s);
  return d ? new Date(d.getTime() - SL_OFFSET_MS) : null;
}

/** The old number (saved without its first 0) in the +94... form, or null if it can't be a real one. */
export function oldMobile(countryCode: string, mobile: string): string | null {
  const cc = countryCode.replace(/\D/g, '') || '94';
  const parsed = parsePhoneNumberFromString(`+${cc}${mobile.replace(/\D/g, '')}`);
  return parsed?.isValid() ? parsed.number : null;
}

/**
 * Marks for one Volunteer in one project:
 * - checked in and out: what the old app gave, plus marks added by hand (often the missing part, e.g. 50 + 50);
 * - checked in, never out: the project's assigned marks. Leaders sometimes added those by hand already,
 *   so the higher of the two counts, not both;
 * - never checked in: the marks added by hand.
 */
export function countedMarks(i: { checkedIn: boolean; checkedOut: boolean; attended: number; hand: number; assigned: number }): number {
  if (i.checkedIn && !i.checkedOut) return round2(Math.max(i.assigned, i.hand));
  return round2(i.attended + i.hand);
}

export function buildArchive(dump: OldAppDump) {
  const projects = new Map<number, BuiltProject>();
  for (const p of dump.projects) {
    projects.set(p.id, { id: p.id, name: text(p.name), startAt: sriLanka(p.startAt), endAt: sriLanka(p.endAt), place: text(p.place), marks: Math.max(0, p.marks ?? 0), people: 0, bothPeople: 0, leftOut: null });
  }
  const known = new Set(dump.users.map((u) => u.id));

  type Pair = { projectId: number; userId: number; checkedIn: boolean; checkedOut: boolean; attended: number; hand: number; notes: string[]; inAt: Date | null; outAt: Date | null };
  const pairs = new Map<string, Pair>();
  const pair = (projectId: number, userId: number) => {
    const key = `${userId}:${projectId}`;
    let p = pairs.get(key);
    if (!p) {
      p = { projectId, userId, checkedIn: false, checkedOut: false, attended: 0, hand: 0, notes: [], inAt: null, outAt: null };
      pairs.set(key, p);
    }
    return p;
  };
  for (const a of dump.attendance) {
    if (!known.has(a.userId)) continue;
    const p = pair(a.projectId, a.userId);
    p.checkedIn = true;
    if (a.state === 2) {
      p.checkedOut = true;
      p.attended += Math.max(0, a.marks ?? 0);
    }
    const inAt = sriLanka(a.inAt);
    const outAt = sriLanka(a.outAt);
    if (inAt && (!p.inAt || inAt < p.inAt)) p.inAt = inAt;
    if (outAt && (!p.outAt || outAt > p.outAt)) p.outAt = outAt;
  }
  for (const h of dump.handMarks) {
    if (!known.has(h.userId)) continue;
    const p = pair(h.projectId, h.userId);
    p.hand += Math.max(0, h.marks ?? 0);
    const note = text(h.note);
    if (note && !p.notes.includes(note)) p.notes.push(note);
  }

  const entries: BuiltEntry[] = [];
  const first = new Map<number, Date>();
  for (const p of pairs.values()) {
    let project = projects.get(p.projectId);
    if (!project) {
      project = { id: p.projectId, name: null, startAt: null, endAt: null, place: null, marks: 0, people: 0, bothPeople: 0, leftOut: null };
      projects.set(p.projectId, project);
    }
    project.people++;
    if (p.checkedOut) project.bothPeople++;
    const happenedAt = project.startAt ?? p.inAt;
    const planned = project.startAt && project.endAt ? Math.max(0, Math.round((project.endAt.getTime() - project.startAt.getTime()) / 60000)) : 0;
    const actual = p.checkedOut && p.inAt && p.outAt ? Math.max(0, Math.round((p.outAt.getTime() - p.inAt.getTime()) / 60000)) : null;
    // Real time when we have both ends. Forgot to check out (or added by hand): the project's planned
    // length, as the new app does. A check-out days later also falls back to the planned length.
    const minutes = Math.min(MAX_MINUTES, actual !== null && actual <= MAX_MINUTES ? actual : planned);
    entries.push({
      volunteerId: p.userId,
      projectId: p.projectId,
      happenedAt,
      checkedIn: p.checkedIn,
      checkedOut: p.checkedOut,
      minutes,
      attendedMarks: round2(p.attended),
      handMarks: round2(p.hand),
      note: p.notes.join('; ').slice(0, 300) || null,
      marks: countedMarks({ checkedIn: p.checkedIn, checkedOut: p.checkedOut, attended: p.attended, hand: p.hand, assigned: project.marks }),
      needsCheck: p.hand > CHECK_HAND_MARKS_OVER,
    });
    const at = [p.inAt, project.startAt].filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0];
    if (at && !(project.name && TEST_NAME.test(project.name)) && (!first.has(p.userId) || at < first.get(p.userId)!)) first.set(p.userId, at);
  }

  for (const p of projects.values()) p.leftOut = leftOut(p);

  const volunteers: BuiltVolunteer[] = dump.users.map((u) => {
    const registeredAt = utc(u.createdAt);
    const f = first.get(u.id) ?? null;
    return {
      id: u.id,
      firstName: text(u.firstName) ?? '',
      lastName: text(u.lastName) ?? '',
      email: u.email.trim().toLowerCase() || null,
      mobile: oldMobile(u.countryCode, u.mobile),
      organisation: text(u.organisation),
      district: text(u.district),
      registeredAt,
      since: registeredAt && f ? (f < registeredAt ? f : registeredAt) : (registeredAt ?? f),
    };
  });
  return { volunteers, projects: [...projects.values()], entries };
}

export type Archive = ReturnType<typeof buildArchive>;

/** Totals to look at before anything is saved. */
export function archiveSummary(a: Archive) {
  const per = new Map<number, number>();
  const out = new Set(a.projects.filter((p) => p.leftOut).map((p) => p.id));
  const counted = a.entries.filter((e) => !out.has(e.projectId));
  const dropped = a.entries.filter((e) => out.has(e.projectId));
  for (const e of counted) per.set(e.volunteerId, (per.get(e.volunteerId) ?? 0) + e.marks);
  const totals = [...per.values()];
  const over = (n: number) => totals.filter((t) => t >= n).length;
  const noOut = a.entries.filter((e) => e.checkedIn && !e.checkedOut);
  const sum = (xs: number[]) => round2(xs.reduce((s, x) => s + x, 0));
  return {
    volunteers: a.volunteers.length,
    projects: a.projects.length,
    entries: a.entries.length,
    withHistory: new Set(a.entries.map((e) => e.volunteerId)).size,
    // What the old app itself had: marks for checking out plus marks added by hand.
    oldAppMarks: sum(a.entries.map((e) => e.attendedMarks + e.handMarks)),
    marks: sum(counted.map((e) => e.marks)),
    // Test projects. (Those nobody was in aren't listed.)
    notCounted: { projects: new Set(dropped.map((e) => e.projectId)).size, volunteers: new Set(dropped.map((e) => e.volunteerId)).size, marks: sum(dropped.map((e) => e.marks)) },
    noCheckOut: { entries: noOut.length, volunteers: new Set(noOut.map((e) => e.volunteerId)).size, marksAdded: sum(noOut.map((e) => e.marks - e.handMarks)) },
    levels: { certified: over(500), hero: over(1000), superHero: over(2000), legendary: over(3000), titan: over(5000), platinum: over(7000) },
    needsCheck: counted.filter((e) => e.needsCheck).length,
    invalidMobiles: a.volunteers.filter((v) => !v.mobile).length,
  };
}

// ---------- matching ----------

/** Common mistypes in the old app's emails. Only used to suggest a match to a leader, never to link. */
const DOMAIN_FIX: Array<[RegExp, string]> = [
  [/^(g[amil]{2,5}|gmaill|gnail|gamail|gemail)(\.(com?|con|cm|cim|comm|lk|om))?$|^gmailcom$/, 'gmail.com'],
  [/^(yaho|yahooo|yhoo)\.com?$/, 'yahoo.com'],
  [/^(hotmial|hotmal|hotmai)\.com?$/, 'hotmail.com'],
];
export function repairedEmail(email: string): string {
  const [local, domain = ''] = email.toLowerCase().replace(/\s+/g, '').split('@');
  if (domain === 'gmail.com' || !domain) return `${local}@${domain}`;
  const fix = DOMAIN_FIX.find(([re]) => re.test(domain));
  return `${local}@${fix ? fix[1] : domain}`;
}

const nameParts = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^\p{L}\s.]/gu, '')
    .split(/[\s.]+/)
    .filter((w) => w.length >= 3);

/** The two names share at least one full word (initials don't count). */
export function namesAgree(a: string, b: string): boolean {
  const words = new Set(nameParts(a));
  return nameParts(b).some((w) => words.has(w));
}

export interface MatchReasons {
  email: boolean;
  similarEmail: boolean;
  mobile: boolean;
  name: boolean;
}

export function compare(
  account: { email: string | null; phone: string | null; name: string | null },
  old: { email: string | null; mobile: string | null; firstName: string; lastName: string },
): MatchReasons & { automatic: boolean } {
  const mine = account.email?.toLowerCase() ?? null;
  const email = !!mine && mine === old.email;
  const similarEmail = !email && !!mine && !!old.email && repairedEmail(old.email) === mine;
  const mobile = !!account.phone && account.phone === old.mobile;
  const name = namesAgree(account.name ?? '', `${old.firstName} ${old.lastName}`);
  // The email is proven by the sign-in code. A mobile number isn't checked in this app, so on its
  // own it never links anything: a leader looks at those.
  return { email, similarEmail, mobile, name, automatic: email && (mobile || name) };
}

/** At most one letter typed wrong, left out or added. */
function almost(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x === y.slice(1) || x.slice(1) === y;
}

export const nameWords = (s: string) => [...new Set(nameParts(s))];

/**
 * The same full name: at least two words agree (one letter may differ), and every word of the shorter
 * name is in the longer one. Initials don't count, and the order doesn't matter.
 */
export function sameFullName(a: string, b: string): boolean {
  const [short, long] = [nameWords(a), nameWords(b)].sort((x, y) => x.length - y.length);
  if (short.length < 2) return false;
  const left = [...long];
  return short.every((w) => {
    const i = left.findIndex((l) => almost(w, l));
    if (i < 0) return false;
    left.splice(i, 1);
    return true;
  });
}

const PLACE_WORDS = new Set(['university', 'of', 'the', 'club', 'district', 'sri', 'lanka', 'zero', 'plastic', 'zeroplastic', 'and', 'chapter', 'institute', 'faculty', 'college', 'school']);
const placeWords = (s: string) => s.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length > 1 && !PLACE_WORDS.has(w));

/** "University of Ruhuna" and "Ruhuna Zero Plastic Club" are the same place. */
export function samePlace(a: string | null, b: string | null): boolean {
  const [short, long] = [placeWords(a ?? ''), placeWords(b ?? '')].sort((x, y) => x.length - y.length);
  return short.length > 0 && short.every((w) => long.includes(w));
}
