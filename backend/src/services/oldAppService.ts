import { formatVolunteerNumber, giveNumber, numberOldRecords, numberSearch, parseVolunteerNumber, refreshNumber } from './volunteerNumberService';
import { refreshOldRecords } from './volunteerVerificationService';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { isVerified } from '../utils/verified';
import { COORDINATOR_ACCESS, PortalAccess, canManageClub, isCoordinatorOrAbove, isDistrictLevel } from './portalAccess';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { normalizePhone } from '../utils/discover';
import { notifyClubLeaders, notifyHeadOffice, notifyVolunteers } from './notificationService';
import { issueDueCertificates } from './pointsService';
import { Archive, OldAppDump, archiveSummary, buildArchive, compare, nameWords, repairedEmail, sameFullName, samePlace } from './oldAppImport';

// Old app history (requested 25 Dec 2026). The previous app's records live in their own tables and are
// linked to an account: by the system when the verified email and the mobile number or name agree, or by a
// Coordinator (or above) for everyone else. Linked marks count in the Volunteer's total, level,
// certificate and letters, never in the yearly leaderboards or Volunteer of the month.

const LIVE_KEY = 'OLD_APP_LIVE';
const IMPORT_KEY = 'OLD_APP_LAST_IMPORT';
const CURRENT = ['ACTIVE', 'SUSPENDED'] as const;
const round2 = (n: number) => Math.round(n * 100) / 100;

type Tx = Prisma.TransactionClient;

export async function isLive(): Promise<boolean> {
  return (await prisma.appSetting.findUnique({ where: { key: LIVE_KEY } }))?.value === true;
}

function requireNational(access: PortalAccess) {
  if (!access.national) throw new ForbiddenError('Only the national team can do this.');
}

// ---------- import (super admin) ----------

export async function importDump(dump: OldAppDump, save: boolean, portalUserId: string) {
  if (!dump.users.length || !dump.projects.length) throw new BadRequestError('No Volunteers or projects were found in this file.');
  const archive = buildArchive(dump);
  const summary = archiveSummary(archive);
  if (!save) return { saved: false, summary };
  const linked = await saveArchive(archive);
  const record = { at: new Date().toISOString(), summary };
  await prisma.appSetting.upsert({
    where: { key: IMPORT_KEY },
    create: { key: IMPORT_KEY, value: record as unknown as Prisma.InputJsonValue, updatedById: portalUserId },
    update: { value: record as unknown as Prisma.InputJsonValue, updatedById: portalUserId },
  });
  if (linked.length) {
    await issueDueCertificates(linked);
    await refreshOldRecords(linked);
  }
  if (await isLive()) await linkEveryone();
  logger.info(`Old app import: ${summary.volunteers} Volunteers, ${summary.projects} projects, ${summary.entries} entries`);
  return { saved: true, summary };
}

const CHUNK = 2000;
async function inChunks<T>(rows: T[], fn: (part: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += CHUNK) await fn(rows.slice(i, i + CHUNK));
}

/** Saves or refreshes the archive. Links, corrections and wiped details survive a second import. */
async function saveArchive(a: Archive): Promise<string[]> {
  return prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(20261225)`;
      const linkedTo = new Map((await tx.oldAppVolunteer.findMany({ where: { userId: { not: null } }, select: { id: true, userId: true } })).map((v) => [v.id, v.userId!]));
      const fixed = new Map(
        (await tx.oldAppEntry.findMany({ where: { correctedAt: { not: null } } })).map((e) => [`${e.volunteerId}:${e.projectId}`, e]),
      );
      await inChunks(a.projects, (rows) => tx.$executeRaw`
        INSERT INTO "old_app_projects" ("id", "name", "startAt", "endAt", "place", "marks", "people", "bothPeople", "leftOut")
        SELECT * FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
          AS x("id" int, "name" text, "startAt" timestamp, "endAt" timestamp, "place" text, "marks" numeric, "people" int, "bothPeople" int, "leftOut" text)
        ON CONFLICT ("id") DO UPDATE SET "name" = EXCLUDED."name", "startAt" = EXCLUDED."startAt", "endAt" = EXCLUDED."endAt",
          "place" = EXCLUDED."place", "marks" = EXCLUDED."marks",
          "people" = EXCLUDED."people", "bothPeople" = EXCLUDED."bothPeople", "leftOut" = EXCLUDED."leftOut"`);
      await inChunks(a.volunteers, (rows) => tx.$executeRaw`
        INSERT INTO "old_app_volunteers" ("id", "firstName", "lastName", "email", "mobile", "organisation", "district", "registeredAt", "since")
        SELECT * FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb)
          AS x("id" int, "firstName" text, "lastName" text, "email" text, "mobile" text, "organisation" text, "district" text, "registeredAt" timestamp, "since" timestamp)
        ON CONFLICT ("id") DO UPDATE SET "firstName" = EXCLUDED."firstName", "lastName" = EXCLUDED."lastName", "email" = EXCLUDED."email",
          "mobile" = EXCLUDED."mobile", "organisation" = EXCLUDED."organisation", "district" = EXCLUDED."district",
          "registeredAt" = EXCLUDED."registeredAt", "since" = EXCLUDED."since"
        WHERE "old_app_volunteers"."erasedAt" IS NULL`);
      await numberOldRecords(tx);
      await inChunks(a.volunteers.map((v) => v.id), (ids) => tx.oldAppEntry.deleteMany({ where: { volunteerId: { in: ids } } }));
      await inChunks(a.entries, (rows) =>
        tx.oldAppEntry.createMany({
          data: rows.map((e) => {
            const f = fixed.get(`${e.volunteerId}:${e.projectId}`);
            return {
              ...e,
              userId: linkedTo.get(e.volunteerId) ?? null,
              points: f ? f.points : e.marks,
              ...(f ? { needsCheck: false, correctedAt: f.correctedAt, correctedById: f.correctedById, correctReason: f.correctReason } : {}),
            };
          }),
        }),
      );
      // The national team's decision about a project wins over the rules, also after a new import.
      await tx.$executeRaw`
        UPDATE "old_app_entries" e SET "excluded" = NOT COALESCE(p."decidedCounted", p."leftOut" IS NULL)
        FROM "old_app_projects" p WHERE p."id" = e."projectId"`;
      const users = [...new Set(linkedTo.values())];
      for (const id of users) await refreshUser(tx, id);
      return users;
    },
    { timeout: 180_000, maxWait: 20_000 },
  );
}

/** After any change to a Volunteer's links: who owns each entry, which double entries don't count, and their first date. */
export async function refreshUser(tx: Tx, userId: string) {
  const records = await tx.oldAppVolunteer.findMany({ where: { userId }, select: { id: true, since: true } });
  const ids = records.map((r) => r.id);
  await tx.oldAppEntry.updateMany({ where: { userId, volunteerId: { notIn: ids } }, data: { userId: null, duplicate: false } });
  await tx.oldAppEntry.updateMany({ where: { volunteerId: { in: ids } }, data: { userId, duplicate: false } });
  if (ids.length > 1) {
    const entries = await tx.oldAppEntry.findMany({ where: { userId }, select: { id: true, projectId: true }, orderBy: [{ points: 'desc' }, { id: 'asc' }] });
    const seen = new Set<number>();
    const extra = entries.filter((e) => (seen.has(e.projectId) ? true : (seen.add(e.projectId), false))).map((e) => e.id);
    if (extra.length) await tx.oldAppEntry.updateMany({ where: { id: { in: extra } }, data: { duplicate: true } });
  }
  // An account joined into this one may be the older of the two: they were a Volunteer since then.
  const me = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { createdAt: true } });
  const joined = await tx.user.findMany({ where: { mergedIntoId: userId, createdAt: { lt: me.createdAt } }, select: { createdAt: true } });
  const since = [...records.map((r) => r.since), ...joined.map((j) => j.createdAt)].filter((d): d is Date => !!d).sort((a, b) => a.getTime() - b.getTime())[0] ?? null;
  await tx.user.update({ where: { id: userId }, data: { volunteerSince: since } });
  await refreshNumber(tx, userId);
}

// ---------- linking ----------

const accountSelect = {
  id: true,
  email: true,
  phone: true,
  createdAt: true,
  profile: { select: { name: true, imageUrl: true } },
  memberships: { where: { status: { in: [...CURRENT] } }, select: { club: { select: { name: true, university: true, district: { select: { name: true } } } } }, take: 1 },
} satisfies Prisma.UserSelect;
type Account = Prisma.UserGetPayload<{ select: typeof accountSelect }>;
type OldRecord = Prisma.OldAppVolunteerGetPayload<object>;

const asAccount = (u: Account) => ({ email: u.email, phone: u.phone, name: u.profile?.name ?? null });
const LIVE_ACCOUNT = { deletedAt: null, status: { not: 'BANNED' }, detailsCompletedAt: { not: null } } satisfies Prisma.UserWhereInput;

async function link(userId: string, oldId: number, method: 'AUTO' | 'MANUAL', portalUserId: string | null, note: string | null = null) {
  await prisma.$transaction(async (tx) => {
    // Only a free record can be linked, even when two people try at the same moment.
    const got = await tx.oldAppVolunteer.updateMany({
      where: { id: oldId, userId: null, erasedAt: null },
      data: { userId, linkedAt: new Date(), linkMethod: method, linkedById: portalUserId, linkNote: note },
    });
    if (!got.count) throw new ConflictError('This old record is already linked to an account.');
    await refreshUser(tx, userId);
    await tx.oldAppRequest.updateMany({
      where: { userId, status: 'WAITING' },
      data: { status: 'APPROVED', volunteerId: oldId, reviewedById: portalUserId, reviewedAt: new Date() },
    });
  });
  await issueDueCertificates([userId]);
  await refreshOldRecords([userId]);
  const own = await prisma.oldAppEntry.aggregate({ where: { volunteerId: oldId, duplicate: false, excluded: false }, _sum: { points: true }, _count: true });
  // No alert for a record without any project: there is nothing new to see.
  if (own._count) {
    await notifyVolunteers([userId], 'POINTS_ADDED', {
      title: 'Your old app history is here',
      body: `${Number(own._sum.points ?? 0).toLocaleString('en-US')} points from ${own._count} ${own._count === 1 ? 'project' : 'projects'} in the old app are now in your profile.`,
      link: 'points',
    });
  }
}

/** Links an account to its old record when the email, and the mobile number or name, agree. Never breaks the caller. */
export async function autoLink(userId: string): Promise<void> {
  try {
    if (!(await isLive())) return;
    const user = await prisma.user.findFirst({ where: { id: userId, ...LIVE_ACCOUNT }, select: accountSelect });
    if (!user?.email) return;
    const old = await prisma.oldAppVolunteer.findMany({ where: { email: user.email.toLowerCase(), userId: null, erasedAt: null } });
    for (const o of old) {
      if (compare(asAccount(user), o).automatic && !(await unlinkedByLeader(userId, o.id))) await link(userId, o.id, 'AUTO', null);
    }
  } catch (err) {
    logger.error(`Old app auto-link failed for ${userId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** A leader said this record isn't theirs (or unlinked it): the system never links it again by itself. */
async function unlinkedByLeader(userId: string, volunteerId: number) {
  return !!(await prisma.oldAppRequest.findFirst({ where: { userId, volunteerId, status: 'REJECTED' }, select: { id: true } }));
}

/** Why a record is suggested. Only `automatic` ever links by itself; the rest is for a leader to check. */
type Why = ReturnType<typeof compare> & {
  fullName: boolean;
  /** What they typed in "Find my old app history". Not proven, so never automatic. */
  givenEmail: boolean;
  givenMobile: boolean;
  sameClub: boolean;
  sameDistrict: boolean;
};
interface Candidate {
  old: OldRecord;
  why: Why;
}
type Given = { email: string | null; mobile: string | null };

function typedMobile(raw: string | null): string | null {
  if (!raw) return null;
  try {
    return normalizePhone(raw);
  } catch {
    return null;
  }
}

function reasons(u: Account, old: OldRecord, given: { email: string | null; mobile: string | null }): Why {
  const club = u.memberships[0]?.club;
  return {
    ...compare(asAccount(u), old),
    fullName: sameFullName(u.profile?.name ?? '', `${old.firstName} ${old.lastName}`),
    givenEmail: !!given.email && !!old.email && repairedEmail(old.email) === given.email,
    givenMobile: !!given.mobile && given.mobile === old.mobile,
    sameClub: !!club && (samePlace(club.university, old.organisation) || samePlace(club.name, old.organisation)),
    sameDistrict: !!club && !!old.district && club.district.name.toLowerCase() === old.district.toLowerCase(),
  };
}

/**
 * Free old records that may belong to these accounts, strongest first: the same email or number, the ones
 * they typed in the app, or the same full name (for people who changed both, or signed in with Apple).
 */
async function candidatesFor(users: Account[]): Promise<Map<string, Candidate[]>> {
  const out = new Map<string, Candidate[]>();
  if (!users.length) return out;
  const ids = users.map((u) => u.id);
  const [free, refused, asked, linked] = await Promise.all([
    prisma.oldAppVolunteer.findMany({ where: { userId: null, erasedAt: null } }),
    prisma.oldAppRequest.findMany({ where: { status: 'REJECTED', volunteerId: { not: null } }, select: { userId: true, volunteerId: true } }),
    prisma.oldAppRequest.findMany({ where: { userId: { in: ids }, status: 'WAITING' }, select: { userId: true, email: true, mobile: true } }),
    prisma.oldAppVolunteer.findMany({ where: { userId: { in: ids } }, select: { userId: true } }),
  ]);
  const no = new Set(refused.map((r) => `${r.userId}:${r.volunteerId}`));
  const given = new Map<string, Given>(asked.map((r) => [r.userId, { email: r.email ? repairedEmail(r.email) : null, mobile: typedMobile(r.mobile) }]));
  const found = new Set(linked.map((l) => l.userId));
  const byEmail = new Map<string, OldRecord[]>();
  const byMobile = new Map<string, OldRecord[]>();
  const byWord = new Map<string, OldRecord[]>();
  const put = (m: Map<string, OldRecord[]>, k: string | null, v: OldRecord) => {
    if (!k) return;
    const list = m.get(k);
    if (list) list.push(v);
    else m.set(k, [v]);
  };
  for (const o of free) {
    put(byEmail, o.email ? repairedEmail(o.email) : null, o);
    put(byMobile, o.mobile, o);
    for (const w of nameWords(`${o.firstName} ${o.lastName}`)) put(byWord, w, o);
  }
  for (const u of users) {
    const g = given.get(u.id) ?? { email: null, mobile: null };
    const maybe = new Set<OldRecord>();
    for (const e of [u.email?.toLowerCase(), g.email]) if (e) byEmail.get(e)?.forEach((o) => maybe.add(o));
    for (const m of [u.phone, g.mobile]) if (m) byMobile.get(m)?.forEach((o) => maybe.add(o));
    // By name alone only while nothing is linked yet: namesakes would never stop coming up otherwise.
    const name = u.profile?.name ?? '';
    if (!found.has(u.id)) {
      for (const w of nameWords(name)) for (const o of byWord.get(w) ?? []) if (!maybe.has(o) && sameFullName(name, `${o.firstName} ${o.lastName}`)) maybe.add(o);
    }
    const list = [...maybe]
      .filter((o) => !no.has(`${u.id}:${o.id}`))
      .map((old) => ({ old, why: reasons(u, old, g) }))
      .sort((a, b) => score(b.why) - score(a.why) || a.old.id - b.old.id);
    if (list.length) out.set(u.id, list);
  }
  return out;
}
const score = (w: Why) =>
  (w.email ? 8 : 0) + (w.mobile ? 6 : 0) + (w.givenEmail ? 6 : 0) + (w.givenMobile ? 6 : 0) + (w.fullName ? 5 : w.name ? 3 : 0) + (w.similarEmail ? 4 : 0) + (w.sameClub ? 2 : 0) + (w.sameDistrict ? 1 : 0);

/** Every sure match, for the switch-on and after a new import. */
async function linkEveryone() {
  const users = await prisma.user.findMany({ where: LIVE_ACCOUNT, select: accountSelect });
  const found = await candidatesFor(users);
  let linked = 0;
  for (const [userId, list] of found) {
    for (const c of list.filter((x) => x.why.automatic)) {
      try {
        await link(userId, c.old.id, 'AUTO', null);
        linked++;
      } catch (err) {
        logger.error(`Old app link failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  logger.info(`Old app: ${linked} accounts linked automatically`);
  return linked;
}

export async function setLive(live: boolean, portalUserId: string) {
  if (live && !(await prisma.oldAppVolunteer.count())) throw new BadRequestError('Import the old app’s file first.');
  await prisma.appSetting.upsert({
    where: { key: LIVE_KEY },
    create: { key: LIVE_KEY, value: live, updatedById: portalUserId },
    update: { value: live, updatedById: portalUserId },
  });
  return { live, linked: live ? await linkEveryone() : 0 };
}

// ---------- the Volunteer's own history ----------

export interface OldAppItem {
  id: string;
  title: string;
  date: Date | null;
  points: number;
  minutes: number;
  /** Checked in but never out: the project's full marks were given. */
  noCheckOut: boolean;
}

export async function oldAppItems(userId: string): Promise<OldAppItem[]> {
  const rows = await prisma.oldAppEntry.findMany({
    where: { userId, duplicate: false, excluded: false },
    include: { project: { select: { name: true } } },
    orderBy: [{ happenedAt: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }],
  });
  return rows.map((r) => ({
    id: r.id,
    title: r.project.name ?? 'Old app project (name not kept)',
    date: r.happenedAt,
    points: Number(r.points),
    minutes: r.minutes,
    noCheckOut: r.checkedIn && !r.checkedOut,
  }));
}

/** For the app: is the old history on, is mine linked, and is my request waiting. */
export async function myOldApp(userId: string) {
  const [live, linked, request] = await Promise.all([
    isLive(),
    prisma.oldAppVolunteer.count({ where: { userId } }),
    prisma.oldAppRequest.findFirst({ where: { userId, suggested: false }, orderBy: { createdAt: 'desc' } }),
  ]);
  return {
    linked: linked > 0,
    canAsk: live && request?.status !== 'WAITING',
    request: request ? { status: request.status, reason: request.reason, createdAt: request.createdAt } : null,
  };
}

export async function askForHistory(userId: string, input: { email?: string; mobile?: string; note?: string }) {
  if (!(await isLive())) throw new ConflictError('Old app history isn’t ready yet. Please try again later.');
  if (await prisma.oldAppRequest.findFirst({ where: { userId, status: 'WAITING' } })) throw new ConflictError('Your request is already with your leaders.');
  await prisma.oldAppRequest.create({
    data: { userId, email: input.email?.trim().toLowerCase() || null, mobile: input.mobile?.trim() || null, note: input.note?.trim() || null },
  });
  const [m, profile] = await Promise.all([
    prisma.clubMembership.findFirst({ where: { userId, status: { in: [...CURRENT] } }, select: { clubId: true } }),
    prisma.profile.findUnique({ where: { userId }, select: { name: true } }),
  ]);
  const alert = { title: 'Find old app history', body: `${profile?.name ?? 'A Volunteer'} asks for their history from the old app.`, link: '/old-app/' };
  await (m ? notifyClubLeaders(m.clubId, 'OLD_APP_REQUEST', alert) : notifyHeadOffice('OLD_APP_REQUEST', alert));
  return myOldApp(userId);
}

/** Account deleted: the old record's personal details go too, and it can't be linked again. */
export function eraseOldRecords(userId: string) {
  return prisma.oldAppVolunteer.updateMany({
    where: { userId },
    data: { firstName: 'Deleted', lastName: 'Volunteer', email: null, mobile: null, erasedAt: new Date() },
  });
}

/** Old records of people who deleted their account, newest first (super admin). Only what is left: marks and dates. */
export async function deletedRecords() {
  const rows = await prisma.oldAppVolunteer.findMany({ where: { erasedAt: { not: null } }, orderBy: [{ erasedAt: 'desc' }, { id: 'asc' }] });
  const totals = await totalsFor(rows.map((r) => r.id));
  return {
    items: rows.map((r) => ({
      id: r.id,
      deletedAt: r.erasedAt,
      organisation: r.organisation,
      district: r.district,
      since: r.since,
      ...(totals.get(r.id) ?? { points: 0, projects: 0 }),
    })),
  };
}

/**
 * The person asked for their old history back. Their name and contact details come from the old app's file, which
 * the super admin picks again. The record leaves the deleted account and can be linked like any other.
 */
export async function restoreDeleted(oldId: number, fromFile: OldAppDump['users'][number]) {
  const [person] = buildArchive({ users: [fromFile], projects: [], attendance: [], handMarks: [] }).volunteers;
  await prisma.$transaction(async (tx) => {
    const old = await tx.oldAppVolunteer.findFirst({ where: { id: oldId, erasedAt: { not: null } } });
    if (!old) throw new NotFoundError('This old record isn’t waiting to be restored. Reload the page.');
    if (person.id !== oldId || person.registeredAt?.getTime() !== old.registeredAt?.getTime()) throw new BadRequestError('This file doesn’t match the old record. Choose the old app’s database file.');
    const done = await tx.oldAppVolunteer.updateMany({
      where: { id: oldId, erasedAt: { not: null } },
      data: {
        firstName: person.firstName,
        lastName: person.lastName,
        email: person.email,
        mobile: person.mobile,
        erasedAt: null,
        userId: null,
        linkedAt: null,
        linkMethod: null,
        linkedById: null,
        linkNote: null,
      },
    });
    if (!done.count) throw new ConflictError('This old record was just restored. Reload the page.');
    await tx.oldAppEntry.updateMany({ where: { volunteerId: oldId }, data: { userId: null, duplicate: false } });
    if (old.userId) await refreshUser(tx, old.userId);
    await numberOldRecords(tx);
  });
}

// ---------- portal ----------

/** Clubs where this person is the Coordinator or above. Null: every club. */
async function coordinatorClubs(access: PortalAccess): Promise<string[] | null> {
  if (access.national) return null;
  const [roles, inDistricts] = await Promise.all([
    prisma.portalRole.findMany({ where: { portalUserId: access.portalUserId, scope: 'CLUB', scopeId: { not: null }, ...COORDINATOR_ACCESS }, select: { scopeId: true } }),
    access.districtIds.length ? prisma.club.findMany({ where: { districtId: { in: access.districtIds }, deletedAt: null }, select: { id: true } }) : [],
  ]);
  return [...new Set([...roles.map((r) => r.scopeId!), ...inDistricts.map((c) => c.id)])];
}

async function requireDesk(access: PortalAccess) {
  const clubs = await coordinatorClubs(access);
  if (clubs && !clubs.length) throw new ForbiddenError('Only Coordinators, District Directors and the national team can open old app records.');
  if (clubs && !(await isLive())) throw new ForbiddenError('Old app records aren’t open yet.');
  return clubs;
}

/** The account, if the caller may see it; `manage` when they may also link records. */
async function loadAccount(access: PortalAccess, userId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, deletedAt: null },
    select: { ...accountSelect, memberships: { ...accountSelect.memberships, select: { club: { select: { id: true, name: true, districtId: true, university: true, district: { select: { name: true } } } } } } },
  });
  if (!user) throw new NotFoundError('Volunteer not found.');
  const club = user.memberships[0]?.club ?? null;
  if (!access.national && !(club && canManageClub(access, club))) throw new ForbiddenError('This Volunteer isn’t in one of your clubs.');
  const manage = access.national || ((await isLive()) && !!club && (await isCoordinatorOrAbove(access, club)));
  const district = access.national || (!!club && isDistrictLevel(access, club.districtId));
  return { user, club, manage, district };
}

const maskEmail = (e: string | null) => e && e.replace(/^(.{2})[^@]*/, '$1•••');
const maskMobile = (m: string | null) => m && `••• ${m.slice(-3)}`;

function recordView(o: OldRecord, full: boolean, totals: Map<number, { points: number; projects: number }>) {
  const t = totals.get(o.id) ?? { points: 0, projects: 0 };
  return {
    id: o.id,
    name: `${o.firstName} ${o.lastName}`.trim(),
    // Leaders see enough to compare, not the whole contact list. The national team sees all of it.
    email: full ? o.email : maskEmail(o.email),
    mobile: full ? o.mobile : maskMobile(o.mobile),
    organisation: o.organisation,
    district: o.district,
    since: o.since,
    volunteerNumber: formatVolunteerNumber(o.volunteerNumber),
    linked: !!o.userId,
    ...t,
  };
}

async function totalsFor(ids: number[]) {
  const rows = await prisma.oldAppEntry.groupBy({ by: ['volunteerId'], where: { volunteerId: { in: ids }, excluded: false }, _sum: { points: true }, _count: true });
  return new Map(rows.map((r) => [r.volunteerId, { points: Number(r._sum.points ?? 0), projects: r._count }]));
}

/** Top of the "Old app records" page. */
export async function overview(access: PortalAccess) {
  await requireDesk(access);
  const [live, volunteers, linked, last, check] = await Promise.all([
    isLive(),
    prisma.oldAppVolunteer.count(),
    prisma.oldAppVolunteer.count({ where: { userId: { not: null } } }),
    prisma.appSetting.findUnique({ where: { key: IMPORT_KEY } }),
    access.national
      ? prisma.oldAppEntry.findMany({ where: { needsCheck: true, excluded: false }, include: { project: true, volunteer: true }, orderBy: { points: 'desc' } })
      : [],
  ]);
  return {
    live,
    volunteers,
    linked,
    lastImport: access.national ? (last?.value ?? null) : null,
    check: check.map((e) => ({ ...entryView(e), volunteer: { id: e.volunteerId, name: `${e.volunteer.firstName} ${e.volunteer.lastName}`.trim() } })),
  };
}

/** Requests from the app and likely matches, for the caller's clubs. Before the switch-on it is a preview for the national team. */
export async function matches(access: PortalAccess) {
  const clubs = await requireDesk(access);
  const scope: Prisma.UserWhereInput = clubs ? { memberships: { some: { clubId: { in: clubs }, status: { in: [...CURRENT] } } } } : {};
  const [users, requests] = await Promise.all([
    prisma.user.findMany({
      where: { ...LIVE_ACCOUNT, ...scope },
      select: { ...accountSelect, verifiedAt: true, memberships: { ...accountSelect.memberships, select: { verifyStatus: true, club: { select: { name: true, type: true, university: true, district: { select: { name: true } } } } } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.oldAppRequest.findMany({ where: { status: 'WAITING', user: { deletedAt: null, ...scope } }, orderBy: { createdAt: 'asc' } }),
  ]);
  const found = await candidatesFor(users);
  const asked = new Map(requests.map((r) => [r.userId, r]));
  const live = await isLive();
  const automatic = [...found].filter(([, l]) => l.some((c) => c.why.automatic)).length;
  // Once live, sure matches are linked by the system; what is left needs a person.
  const rows = users.filter((u) => asked.has(u.id) || found.get(u.id)?.some((c) => live || !c.why.automatic));
  const totals = await totalsFor(rows.flatMap((u) => (found.get(u.id) ?? []).map((c) => c.old.id)));
  const items = rows.map((u) => {
    const r = asked.get(u.id);
    return {
      userId: u.id,
      name: u.profile?.name ?? null,
      photoUrl: u.profile?.imageUrl ?? null,
      verified: isVerified(u),
      email: u.email,
      phone: u.phone,
      club: u.memberships[0]?.club.name ?? null,
      request: r ? { id: r.id, email: r.email, mobile: r.mobile, note: r.note, createdAt: r.createdAt } : null,
      candidates: (found.get(u.id) ?? []).slice(0, 5).map((c) => ({ ...recordView(c.old, access.national, totals), why: c.why })),
    };
  });
  // People who asked come first, then the strongest matches.
  const best = (i: (typeof items)[number]) => (i.candidates[0] ? score(i.candidates[0].why) : 0);
  items.sort((a, b) => Number(!!b.request) - Number(!!a.request) || best(b) - best(a));
  return { accounts: users.length, automatic, total: items.length, items: items.slice(0, 200) };
}

export async function search(access: PortalAccess, q: string) {
  await requireDesk(access);
  const words = q.trim().split(/\s+/).slice(0, 5);
  const digits = q.replace(/\D/g, '').replace(/^0+/, '');
  const rows = await prisma.oldAppVolunteer.findMany({
    where: {
      erasedAt: null,
      OR: [
        { AND: words.map((w) => ({ OR: [{ firstName: { contains: w, mode: 'insensitive' as const } }, { lastName: { contains: w, mode: 'insensitive' as const } }] })) },
        { email: { contains: q.trim().toLowerCase() } },
        ...(digits.length >= 6 ? [{ mobile: { contains: digits } }] : []),
        ...numberSearch(q),
      ],
    },
    orderBy: [{ firstName: 'asc' }, { id: 'asc' }],
    take: 30,
  });
  const totals = await totalsFor(rows.map((r) => r.id));
  return { items: rows.map((r) => recordView(r, access.national, totals)) };
}

/**
 * Old Volunteers whose record isn't on an account yet, most marks first. District Directors see the
 * records of their own districts (as the old app had them), with contact details masked.
 */
export async function notJoined(access: PortalAccess, { q = '', withProjects = true, page = 1, pageSize = 25 }: { q?: string; withProjects?: boolean; page?: number; pageSize?: number }) {
  if (!access.national && !access.districtIds.length) throw new ForbiddenError('Only District Directors and the national team can open this list.');
  await requireDesk(access);
  const districts = access.national ? null : (await prisma.district.findMany({ where: { id: { in: access.districtIds } }, select: { name: true } })).map((d) => d.name.toLowerCase());
  const like = (s: string) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;
  const digits = q.replace(/\D/g, '').replace(/^0+/, '');
  const text = q.trim();
  const number = parseVolunteerNumber(text);
  const where = Prisma.sql`v."userId" IS NULL AND v."erasedAt" IS NULL
    ${districts ? Prisma.sql`AND lower(v."district") = ANY(${districts})` : Prisma.empty}
    ${
      text
        ? Prisma.sql`AND (v."firstName" || ' ' || v."lastName" ILIKE ${like(text)} OR v."email" ILIKE ${like(text)} ${digits.length >= 6 ? Prisma.sql`OR v."mobile" LIKE ${like(digits)}` : Prisma.empty} ${number ? Prisma.sql`OR v."volunteerNumber" = ${number}` : Prisma.empty})`
        : Prisma.empty
    }
    ${withProjects ? Prisma.sql`AND EXISTS (SELECT 1 FROM "old_app_entries" x WHERE x."volunteerId" = v."id" AND NOT x."excluded")` : Prisma.empty}`;
  const [found, total] = await Promise.all([
    prisma.$queryRaw<{ id: number }[]>`
      SELECT v."id" FROM "old_app_volunteers" v
      LEFT JOIN "old_app_entries" e ON e."volunteerId" = v."id" AND NOT e."excluded"
      WHERE ${where} GROUP BY v."id"
      ORDER BY COALESCE(SUM(e."points"), 0) DESC, v."id" LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`,
    prisma.$queryRaw<{ n: number }[]>`SELECT COUNT(*)::int AS n FROM "old_app_volunteers" v WHERE ${where}`,
  ]);
  const ids = found.map((r) => r.id);
  const [rows, totals] = await Promise.all([prisma.oldAppVolunteer.findMany({ where: { id: { in: ids } } }), totalsFor(ids)]);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return { total: total[0].n, page, pageSize, items: ids.map((id) => recordView(byId.get(id)!, access.national, totals)) };
}

type EntryRow = Prisma.OldAppEntryGetPayload<{ include: { project: true } }>;
function entryView(e: EntryRow) {
  return {
    id: e.id,
    project: e.project.name,
    date: e.happenedAt,
    place: e.project.place,
    assignedMarks: Number(e.project.marks),
    checkedIn: e.checkedIn,
    checkedOut: e.checkedOut,
    minutes: e.minutes,
    attendedMarks: Number(e.attendedMarks),
    handMarks: Number(e.handMarks),
    note: e.note,
    marks: Number(e.marks),
    points: Number(e.points),
    needsCheck: e.needsCheck,
    duplicate: e.duplicate,
    /** Why this project doesn't count: TEST or DECIDED (by the national team). */
    notCounted: e.excluded ? (e.project.decidedCounted === false ? 'DECIDED' : e.project.leftOut) : null,
    corrected: e.correctedAt ? { at: e.correctedAt, reason: e.correctReason } : null,
  };
}

async function recordDetails(records: OldRecord[], full: boolean) {
  const ids = records.map((r) => r.id);
  const [entries, totals, people] = await Promise.all([
    prisma.oldAppEntry.findMany({ where: { volunteerId: { in: ids } }, include: { project: true }, orderBy: [{ happenedAt: { sort: 'desc', nulls: 'last' } }, { id: 'asc' }] }),
    totalsFor(ids),
    prisma.portalUser.findMany({ where: { id: { in: records.map((r) => r.linkedById).filter((x): x is string => !!x) } }, select: { id: true, name: true } }),
  ]);
  return records.map((r) => ({
    ...recordView(r, full, totals),
    linkedAt: r.linkedAt,
    linkMethod: r.linkMethod,
    linkNote: r.linkNote,
    linkedBy: people.find((p) => p.id === r.linkedById)?.name ?? null,
    // The number the old app showed, to compare with what the Volunteer remembers.
    oldAppTotal: round2(entries.filter((e) => e.volunteerId === r.id).reduce((s, e) => s + Number(e.attendedMarks) + Number(e.handMarks), 0)),
    entries: entries.filter((e) => e.volunteerId === r.id).map(entryView),
  }));
}

/** One old record with its projects, before linking it. */
export async function record(access: PortalAccess, oldId: number) {
  await requireDesk(access);
  const old = await prisma.oldAppVolunteer.findFirst({ where: { id: oldId, erasedAt: null } });
  if (!old) throw new NotFoundError('Old record not found.');
  return (await recordDetails([old], access.national))[0];
}

/** The old app tab on a Volunteer's portal profile. */
export async function volunteerOldApp(access: PortalAccess, userId: string) {
  const { user, club, manage, district } = await loadAccount(access, userId);
  const { pointsOverview } = await import('./pointsService');
  const [records, request, found, points] = await Promise.all([
    prisma.oldAppVolunteer.findMany({ where: { userId }, orderBy: { id: 'asc' } }),
    prisma.oldAppRequest.findFirst({ where: { userId, status: 'WAITING' } }),
    manage ? candidatesFor([user]) : null,
    pointsOverview(userId, new Date(), true),
  ]);
  const candidates = found?.get(userId) ?? [];
  const totals = await totalsFor(candidates.map((c) => c.old.id));
  return {
    // Their account in this app, to put next to an old record before linking it.
    account: {
      name: user.profile?.name ?? null,
      photoUrl: user.profile?.imageUrl ?? null,
      email: user.email,
      phone: user.phone,
      club: club?.name ?? null,
      district: club?.district.name ?? null,
      joinedAt: user.createdAt,
      points: points.points,
      projects: points.history.flatMap((m) => m.items).filter((i) => i.kind === 'PROJECT').map((i) => ({ id: i.id, title: i.title, date: i.date })),
    },
    canLink: manage,
    canUnlink: district,
    canCorrect: access.national,
    request: request ? { id: request.id, email: request.email, mobile: request.mobile, note: request.note, createdAt: request.createdAt } : null,
    records: await recordDetails(records, access.national),
    candidates: candidates.map((c) => ({ ...recordView(c.old, access.national, totals), why: c.why })),
  };
}

async function requireLinker(access: PortalAccess, userId: string) {
  const a = await loadAccount(access, userId);
  if (!a.manage) throw new ForbiddenError('Only the club’s Coordinator, its Advisor or the District Director can do this.');
  return a;
}

export async function linkByHand(access: PortalAccess, userId: string, oldId: number, note: string) {
  await requireLinker(access, userId);
  if (!(await prisma.oldAppVolunteer.findFirst({ where: { id: oldId, erasedAt: null } }))) throw new NotFoundError('Old record not found.');
  await link(userId, oldId, 'MANUAL', access.portalUserId, note);
  // An earlier "not the same person" no longer holds.
  await prisma.oldAppRequest.deleteMany({ where: { userId, volunteerId: oldId, suggested: true } });
  return volunteerOldApp(access, userId);
}

/** Wrong person, or added by mistake. The points and history go; the record is free again. */
export async function unlink(access: PortalAccess, userId: string, oldId: number, reason: string) {
  const { district } = await loadAccount(access, userId);
  if (!district) throw new ForbiddenError('Only the District Director or the national team can unlink old records.');
  await prisma.$transaction(async (tx) => {
    const done = await tx.oldAppVolunteer.updateMany({ where: { id: oldId, userId }, data: { userId: null, linkedAt: null, linkMethod: null, linkedById: null, linkNote: null } });
    if (!done.count) throw new NotFoundError('This old record isn’t linked to this Volunteer.');
    await refreshUser(tx, userId);
    await tx.oldAppRequest.create({ data: { userId, volunteerId: oldId, suggested: true, status: 'REJECTED', reason, reviewedById: access.portalUserId, reviewedAt: new Date() } });
  });
  // Someone who only had the record's number gets one of their own.
  await giveNumber(userId);
  await refreshOldRecords([userId]);
  await notifyVolunteers([userId], 'POINTS_ADDED', { title: 'Old app history removed', body: `Reason: ${reason}`, link: 'points' });
  return volunteerOldApp(access, userId);
}

/** A suggested match that isn't the same person: it isn't suggested again. */
export async function notSamePerson(access: PortalAccess, userId: string, oldId: number) {
  await requireLinker(access, userId);
  if (!(await prisma.oldAppVolunteer.findUnique({ where: { id: oldId } }))) throw new NotFoundError('Old record not found.');
  await prisma.oldAppRequest.create({
    data: { userId, volunteerId: oldId, suggested: true, status: 'REJECTED', reviewedById: access.portalUserId, reviewedAt: new Date() },
  });
}

export async function rejectRequest(access: PortalAccess, requestId: string, reason: string) {
  const r = await prisma.oldAppRequest.findUnique({ where: { id: requestId } });
  if (!r) throw new NotFoundError('Request not found.');
  await requireLinker(access, r.userId);
  const done = await prisma.oldAppRequest.updateMany({
    where: { id: requestId, status: 'WAITING' },
    data: { status: 'REJECTED', reason, reviewedById: access.portalUserId, reviewedAt: new Date() },
  });
  if (!done.count) throw new ConflictError('This request was already answered.');
  await notifyVolunteers([r.userId], 'POINTS_ADDED', { title: 'About your old app history', body: reason, link: 'points' });
}

/** Sets the final marks of one old entry (or confirms them as they are). The original numbers are kept. */
export async function correctEntry(access: PortalAccess, entryId: string, points: number, reason: string) {
  requireNational(access);
  const e = await prisma.oldAppEntry.findUnique({ where: { id: entryId } });
  if (!e) throw new NotFoundError('Old app entry not found.');
  await prisma.$transaction(async (tx) => {
    await tx.oldAppEntry.update({
      where: { id: entryId },
      data: { points, needsCheck: false, correctedAt: new Date(), correctedById: access.portalUserId, correctReason: reason },
    });
    if (e.userId) await refreshUser(tx, e.userId);
  });
  if (e.userId) {
    await issueDueCertificates([e.userId]);
    await refreshOldRecords([e.userId]);
  }
}

type ProjectRow = Prisma.OldAppProjectGetPayload<object>;
const counts = (p: ProjectRow) => p.decidedCounted ?? p.leftOut === null;

/** Old projects somebody was in, so the national team can put one back or leave one out. */
export async function projects(access: PortalAccess) {
  requireNational(access);
  const [rows, marks] = await Promise.all([
    prisma.oldAppProject.findMany({ where: { people: { gt: 0 } }, orderBy: [{ people: 'desc' }, { id: 'asc' }] }),
    prisma.oldAppEntry.groupBy({ by: ['projectId'], _sum: { points: true } }),
  ]);
  const sums = new Map(marks.map((m) => [m.projectId, Number(m._sum.points ?? 0)]));
  return {
    items: rows.map((p) => ({
      id: p.id,
      name: p.name,
      date: p.startAt,
      people: p.people,
      bothPeople: p.bothPeople,
      marks: sums.get(p.id) ?? 0,
      counted: counts(p),
      leftOut: p.leftOut,
      decided: p.decidedAt ? { at: p.decidedAt, reason: p.decidedReason } : null,
    })),
  };
}

/** Counts an old project, or leaves it out, whatever the rules say. Totals of linked Volunteers follow at once. */
export async function decideProject(access: PortalAccess, projectId: number, counted: boolean, reason: string) {
  requireNational(access);
  if (!(await prisma.oldAppProject.findUnique({ where: { id: projectId } }))) throw new NotFoundError('Old project not found.');
  await prisma.$transaction([
    prisma.oldAppProject.update({
      where: { id: projectId },
      data: { decidedCounted: counted, decidedReason: reason, decidedAt: new Date(), decidedById: access.portalUserId },
    }),
    prisma.oldAppEntry.updateMany({ where: { projectId }, data: { excluded: !counted } }),
  ]);
  const people = (await prisma.oldAppEntry.findMany({ where: { projectId, userId: { not: null } }, select: { userId: true }, distinct: ['userId'] })).map((p) => p.userId!);
  if (counted && people.length) await issueDueCertificates(people);
  await refreshOldRecords(people);
}
