import { MeetingStatus, MeetingType } from '@prisma/client';
import { prisma } from '../config/prisma';
import { ClubSide, PortalAccess, clubSideWhere, isCoordinatorOrAbove, isDistrictLevel, requireManagedClub } from './portalAccess';
import { BadRequestError, ForbiddenError, NotFoundError } from '../utils/errors';
import { notifyClubLeaders } from './notificationService';

// Compulsory meetings (product owner, 20 Dec 2026; spec docs/BACKEND-PLAN-FROM-DESIGN.md 8.2).
// - Saturday Exco meeting: every chapter's President attends, or a representative in their
//   place. Recorded per chapter by its Coordinator or anyone above (District Director,
//   national team, super admin).
// - Sunday Coordinators meeting: every Coordinator of the district. Recorded by a District
//   Director (or national / super admin).
// - Meetings are per district. A chapter's result is worked out, not typed: Present (the
//   President came), Represented (someone replaced the President), Absent, or Excused
//   (absent with apologies; counts as absent).
// - Coordinators can save or correct a record for 7 days after the meeting; after that only a
//   District Director or above. Every save goes into the audit log (middleware).

export const EDIT_DAYS = 7;
const DAY = 24 * 60 * 60 * 1000;
const SL_OFFSET = 330 * 60 * 1000;
const OVERVIEW_MEETINGS = 8;

/** Today's date in Sri Lanka, as YYYY-MM-DD. */
export function slToday(now = new Date()) {
  return new Date(now.getTime() + SL_OFFSET).toISOString().slice(0, 10);
}

const weekday = (type: MeetingType) => (type === 'EXCO' ? 6 : 0);
const dayName = (type: MeetingType) => (type === 'EXCO' ? 'Saturday' : 'Sunday');

/** The latest Saturday (Exco) or Sunday (Coordinators) on or before today in Sri Lanka. */
export function latestMeetingDate(type: MeetingType, now = new Date()) {
  const d = new Date(`${slToday(now)}T00:00:00Z`);
  const back = (d.getUTCDay() - weekday(type) + 7) % 7;
  return new Date(d.getTime() - back * DAY).toISOString().slice(0, 10);
}

function parseDate(value: string, type: MeetingType) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestError('Use a date like 2026-12-19.');
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new BadRequestError('That date doesn’t exist.');
  if (d.getUTCDay() !== weekday(type)) throw new BadRequestError(`${type === 'EXCO' ? 'Exco' : 'Coordinators'} meetings are on a ${dayName(type)}.`);
  if (value > slToday()) throw new BadRequestError('You can’t record a meeting that hasn’t happened yet.');
  return d;
}

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysSince = (date: Date) => Math.floor((new Date(`${slToday()}T00:00:00Z`).getTime() - date.getTime()) / DAY);

// ---------- who can do what ----------

/** A Coordinator of the district's own district club also coordinates every chapter of the district. */
async function coordinatesClub(access: PortalAccess, club: { id: string; districtId: string }) {
  if (await isCoordinatorOrAbove(access, club)) return true;
  if (!access.clubIds.includes(club.id)) return false;
  const role = await prisma.portalRole.findFirst({ where: { portalUserId: access.portalUserId, scope: 'CLUB', isCoordinator: true }, select: { scopeId: true } });
  if (!role?.scopeId) return false;
  const own = await prisma.club.findFirst({ where: { id: role.scopeId, districtId: club.districtId, type: 'DISTRICT', deletedAt: null } });
  return !!own;
}

/** May this person save the Exco record of this chapter for a meeting on this date? */
async function canRecordClub(access: PortalAccess, club: { id: string; districtId: string }, date: Date) {
  if (isDistrictLevel(access, club.districtId)) return true;
  if (daysSince(date) > EDIT_DAYS) return false;
  return coordinatesClub(access, club);
}

/** Districts this person can open on the Meetings page. */
async function myDistricts(access: PortalAccess) {
  if (access.national) return prisma.district.findMany({ orderBy: { name: 'asc' }, select: { id: true, name: true } });
  const fromClubs = access.clubIds.length
    ? (await prisma.club.findMany({ where: { id: { in: access.clubIds } }, select: { districtId: true } })).map((c) => c.districtId)
    : [];
  const ids = [...new Set([...access.districtIds, ...fromClubs])];
  return prisma.district.findMany({ where: { id: { in: ids } }, orderBy: { name: 'asc' }, select: { id: true, name: true } });
}

/** Chapters of these districts this person sees: all for District Directors and above, else their own. */
async function visibleClubs(access: PortalAccess, districtIds: string[], side?: ClubSide) {
  const all = await prisma.club.findMany({
    where: { AND: [{ districtId: { in: districtIds }, deletedAt: null, status: 'ACTIVE' }, clubSideWhere(side)] },
    orderBy: [{ type: 'asc' }, { name: 'asc' }],
    select: { id: true, name: true, districtId: true, type: true, district: { select: { name: true } } },
  });
  return all.filter((c) => isDistrictLevel(access, c.districtId) || access.clubIds.includes(c.id));
}

/**
 * The Coordinators of these districts: portal accounts with a Coordinator role on any chapter there.
 * Meetings are per district, so someone who coordinates in two districts is listed once for each.
 */
async function districtCoordinators(districtIds: string[], side?: ClubSide) {
  const clubs = await prisma.club.findMany({
    where: { districtId: { in: districtIds }, deletedAt: null, ...clubSideWhere(side) },
    select: { id: true, name: true, districtId: true },
  });
  const byId = new Map(clubs.map((c) => [c.id, c]));
  const roles = await prisma.portalRole.findMany({
    where: { scope: 'CLUB', isCoordinator: true, scopeId: { in: clubs.map((c) => c.id) }, portalUser: { status: 'ACTIVE' } },
    include: { portalUser: { select: { id: true, name: true } } },
  });
  const rows = new Map<string, { portalUserId: string; districtId: string; name: string; chapters: string[]; clubIds: string[] }>();
  for (const r of roles) {
    const club = byId.get(r.scopeId!)!;
    const key = `${club.districtId}:${r.portalUserId}`;
    const entry = rows.get(key) ?? { portalUserId: r.portalUserId, districtId: club.districtId, name: r.portalUser.name, chapters: [], clubIds: [] };
    entry.chapters.push(club.name);
    entry.clubIds.push(club.id);
    rows.set(key, entry);
  }
  return [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * The district asked for, or every district the person looks after ('all', where `district` is null).
 * With a side, only districts with a chapter on that side are offered (all of them when none has one).
 */
async function requireDistricts(access: PortalAccess, districtId: string | undefined, side?: ClubSide) {
  const mine = await myDistricts(access);
  if (!mine.length) throw new ForbiddenError('You don’t lead a chapter or district.');
  let districts = mine;
  if (side) {
    const has = new Set((await visibleClubs(access, mine.map((d) => d.id), side)).map((c) => c.districtId));
    if (has.size) districts = mine.filter((d) => has.has(d.id));
  }
  if (districtId === 'all') return { district: null, districts, ids: mine.map((d) => d.id) };
  const district = districtId ? mine.find((d) => d.id === districtId) : districts[0];
  if (!district) throw new ForbiddenError('You can only see meetings of your own district.');
  return { district, districts, ids: [district.id] };
}

/** The latest meetings of these districts by date, newest first. Each record keeps its district. */
async function meetingsByDate(type: MeetingType, districtIds: string[], take: number) {
  const where = { districtId: { in: districtIds }, type };
  const dates = await prisma.meeting.findMany({ where, distinct: ['date'], orderBy: { date: 'desc' }, take, select: { date: true } });
  const rows = await prisma.meeting.findMany({ where: { ...where, date: { in: dates.map((d) => d.date) } }, include: { records: true } });
  return dates.map(({ date }) => ({
    date,
    records: rows.filter((m) => m.date.getTime() === date.getTime()).flatMap((m) => m.records.map((r) => ({ ...r, districtId: m.districtId }))),
  }));
}

async function portalNames(ids: string[]) {
  const users = await prisma.portalUser.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}

async function volunteerNames(ids: string[]) {
  const profiles = await prisma.profile.findMany({ where: { userId: { in: [...new Set(ids)] } }, select: { userId: true, name: true } });
  return new Map(profiles.map((p) => [p.userId, p.name ?? 'Volunteer']));
}

function tally(statuses: Array<MeetingStatus | null>) {
  const n = (s: MeetingStatus) => statuses.filter((x) => x === s).length;
  const present = n('PRESENT');
  const represented = n('REPRESENTED');
  const absent = n('ABSENT');
  const excused = n('EXCUSED');
  const recorded = present + represented + absent + excused;
  return {
    present,
    represented,
    absent,
    excused,
    notRecorded: statuses.length - recorded,
    held: statuses.length,
    rate: recorded ? Math.round(((present + represented) / recorded) * 100) : null,
  };
}

/** True when the two latest meetings were both missed (absent or excused). */
const missedTwoInRow = (latestFirst: Array<MeetingStatus | null>) =>
  latestFirst.length >= 2 && latestFirst.slice(0, 2).every((s) => s === 'ABSENT' || s === 'EXCUSED');

// ---------- Meetings page ----------

export async function overview(access: PortalAccess, type: MeetingType, districtId?: string, side?: ClubSide) {
  const { district, districts, ids } = await requireDistricts(access, districtId, side);
  const ddLevel = ids.every((id) => isDistrictLevel(access, id));
  const meetings = await meetingsByDate(type, ids, 12);
  const recent = meetings.slice(0, OVERVIEW_MEETINGS);
  const names = await portalNames(meetings.flatMap((m) => m.records.map((r) => r.recordedById)));
  const base = {
    type,
    district,
    districts,
    latestDate: latestMeetingDate(type),
    today: slToday(),
  };

  if (type === 'EXCO') {
    const clubs = await visibleClubs(access, ids, side);
    const coords = await districtCoordinators(ids, side);
    const coordOf = (clubId: string) => coords.filter((c) => c.clubIds.includes(clubId)).map((c) => c.name);
    const clubIds = new Set(clubs.map((c) => c.id));
    let canRecord = ddLevel;
    if (!canRecord) for (const c of clubs) if (await coordinatesClub(access, c)) canRecord = true;
    return {
      ...base,
      canRecord,
      meetings: meetings.map((m) => {
        const mine = m.records.filter((r) => r.clubId && clubIds.has(r.clubId));
        const t = tally(clubs.map((c) => mine.find((r) => r.clubId === c.id)?.status ?? null));
        return { date: iso(m.date), ...t, recordedBy: [...new Set(mine.map((r) => names.get(r.recordedById) ?? ''))].filter(Boolean) };
      }),
      chapters: clubs.map((c) => {
        const statuses = recent.map((m) => m.records.find((r) => r.clubId === c.id)?.status ?? null);
        return { clubId: c.id, name: c.name, district: c.district.name, coordinators: coordOf(c.id), ...tally(statuses), last: statuses.slice(0, 4), missedTwoInRow: missedTwoInRow(statuses) };
      }),
    };
  }

  const all = await districtCoordinators(ids, side);
  const coords = ddLevel ? all : all.filter((c) => c.portalUserId === access.portalUserId);
  return {
    ...base,
    canRecord: ddLevel,
    meetings: meetings.map((m) => ({
      date: iso(m.date),
      ...tally(all.map((c) => m.records.find((r) => r.portalUserId === c.portalUserId && r.districtId === c.districtId)?.status ?? null)),
      recordedBy: [...new Set(m.records.map((r) => names.get(r.recordedById) ?? ''))].filter(Boolean),
    })),
    coordinators: coords.map(({ clubIds: _clubIds, ...c }) => {
      const statuses = recent.map((m) => m.records.find((r) => r.portalUserId === c.portalUserId && r.districtId === c.districtId)?.status ?? null);
      return { ...c, ...tally(statuses), last: statuses.slice(0, 4), missedTwoInRow: missedTwoInRow(statuses) };
    }),
  };
}

// ---------- Saturday Exco meeting ----------

/** Chapters of one Exco meeting with their result so far. */
export async function excoMeeting(access: PortalAccess, dateText: string, districtId?: string, side?: ClubSide) {
  const date = parseDate(dateText, 'EXCO');
  const { district, ids } = await requireDistricts(access, districtId, side);
  const clubs = await visibleClubs(access, ids, side);
  const records = await prisma.meetingRecord.findMany({ where: { clubId: { in: clubs.map((c) => c.id) }, meeting: { type: 'EXCO', date } } });
  const chapters = [];
  for (const c of clubs) {
    chapters.push({
      clubId: c.id,
      name: c.name,
      district: c.district.name,
      status: records.find((r) => r.clubId === c.id)?.status ?? null,
      canRecord: await canRecordClub(access, c, date),
    });
  }
  return { date: dateText, district, editDays: EDIT_DAYS, chapters };
}

/** The Exco/board officials of a chapter for the term (year) of the meeting. */
async function officials(clubId: string, date: Date) {
  const positions = await prisma.clubPosition.findMany({
    where: { clubId, term: date.getUTCFullYear(), status: 'ACTIVE' },
    include: { user: { include: { profile: true } } },
    orderBy: [{ kind: 'asc' }, { sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  const seen = new Map<string, { userId: string; name: string; title: string; isPresident: boolean }>();
  for (const p of positions) {
    const isPresident = /^president$/i.test(p.title.trim());
    const had = seen.get(p.userId);
    if (had) {
      had.title = `${had.title}, ${p.title}`;
      had.isPresident ||= isPresident;
    } else {
      seen.set(p.userId, { userId: p.userId, name: p.user.profile?.name ?? 'Volunteer', title: p.title, isPresident });
    }
  }
  // The President first, then the order the chapter set.
  return [...seen.values()].sort((a, b) => Number(b.isPresident) - Number(a.isPresident));
}

async function requireExcoClub(access: PortalAccess, clubId: string) {
  const club = await requireManagedClub(access, clubId);
  return club;
}

export async function excoClubRecord(access: PortalAccess, dateText: string, clubId: string) {
  const date = parseDate(dateText, 'EXCO');
  const club = await requireExcoClub(access, clubId);
  const meeting = await prisma.meeting.findUnique({
    where: { districtId_type_date: { districtId: club.districtId, type: 'EXCO', date } },
    include: { records: { where: { clubId } }, attendees: { where: { clubId } } },
  });
  const record = meeting?.records[0] ?? null;
  const people = await officials(clubId, date);
  const attendees = meeting?.attendees ?? [];
  // Someone recorded earlier who is no longer an official still shows, so history isn't lost.
  const extra = attendees.filter((a) => !a.isRepresentative && !people.some((p) => p.userId === a.userId));
  const extraNames = await volunteerNames(extra.map((a) => a.userId));
  const members = await prisma.clubMembership.findMany({
    where: { clubId, status: 'ACTIVE' },
    include: { user: { include: { profile: true } } },
  });
  const names = await portalNames(record ? [record.recordedById] : []);
  return {
    date: dateText,
    club: { id: club.id, name: club.name, districtId: club.districtId },
    term: date.getUTCFullYear(),
    canRecord: await canRecordClub(access, club, date),
    editDays: EDIT_DAYS,
    record: record && {
      status: record.status,
      representativeUserId: record.representativeUserId,
      note: record.note,
      recordedBy: names.get(record.recordedById) ?? null,
      updatedAt: record.updatedAt,
    },
    people: [
      ...people.map((p) => ({ ...p, present: attendees.some((a) => a.userId === p.userId && a.present) })),
      ...extra.map((a) => ({ userId: a.userId, name: extraNames.get(a.userId) ?? 'Volunteer', title: a.positionTitle ?? 'Volunteer', isPresident: a.isPresident, present: a.present })),
    ],
    volunteers: members
      .map((m) => ({ userId: m.userId, name: m.user.profile?.name ?? 'Volunteer' }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

export interface ExcoInput {
  presentUserIds: string[];
  representativeUserId?: string | null;
  excused?: boolean;
  note?: string | null;
}

export async function saveExcoClub(access: PortalAccess, dateText: string, clubId: string, input: ExcoInput) {
  const date = parseDate(dateText, 'EXCO');
  const club = await requireExcoClub(access, clubId);
  if (!(await canRecordClub(access, club, date))) {
    if (isDistrictLevel(access, club.districtId) || (await coordinatesClub(access, club))) {
      throw new ForbiddenError(`Records can be changed by the Coordinator for ${EDIT_DAYS} days. After that, ask the District Director.`);
    }
    throw new ForbiddenError('Only the chapter’s Coordinator or the District Director records attendance.');
  }
  const people = await officials(clubId, date);
  const present = new Set(input.presentUserIds);
  for (const id of present) {
    if (!people.some((p) => p.userId === id) && id !== input.representativeUserId) {
      throw new BadRequestError('Tick only the chapter’s Exco or board. Anyone else attends as the representative.');
    }
  }
  const president = people.find((p) => p.isPresident);
  const presidentCame = !!president && present.has(president.userId);
  const rep = presidentCame ? null : (input.representativeUserId ?? null);
  if (rep) {
    const member = await prisma.clubMembership.findFirst({ where: { clubId, userId: rep, status: 'ACTIVE' } });
    if (!member && !people.some((p) => p.userId === rep)) throw new BadRequestError('The representative must be a Volunteer of this chapter.');
    present.add(rep);
  }
  if (!presidentCame && !rep && present.size > 0) {
    throw new BadRequestError('The President didn’t attend. Pick who replaced the President.');
  }
  const note = input.note?.trim() || null;
  let status: MeetingStatus;
  if (presidentCame) status = 'PRESENT';
  else if (rep) status = 'REPRESENTED';
  else if (input.excused) {
    if (!note) throw new BadRequestError('Add a note saying why the chapter was excused.');
    status = 'EXCUSED';
  } else status = 'ABSENT';

  const result = await prisma.$transaction(async (tx) => {
    const meeting = await tx.meeting.upsert({
      where: { districtId_type_date: { districtId: club.districtId, type: 'EXCO', date } },
      create: { districtId: club.districtId, type: 'EXCO', date, createdById: access.portalUserId },
      update: {},
    });
    const before = await tx.meetingRecord.findUnique({ where: { meetingId_clubId: { meetingId: meeting.id, clubId } } });
    const record = await tx.meetingRecord.upsert({
      where: { meetingId_clubId: { meetingId: meeting.id, clubId } },
      create: { meetingId: meeting.id, clubId, status, representativeUserId: rep, note, firstRecordedById: access.portalUserId, recordedById: access.portalUserId },
      update: { status, representativeUserId: rep, note, recordedById: access.portalUserId },
    });
    await tx.meetingAttendee.deleteMany({ where: { meetingId: meeting.id, clubId } });
    const rows: Array<{ meetingId: string; clubId: string; userId: string; positionTitle: string | null; isPresident: boolean; present: boolean; isRepresentative: boolean }> = people.map((p) => ({
      meetingId: meeting.id,
      clubId,
      userId: p.userId,
      positionTitle: p.title,
      isPresident: p.isPresident,
      present: present.has(p.userId),
      isRepresentative: p.userId === rep,
    }));
    if (rep && !people.some((p) => p.userId === rep)) {
      rows.push({ meetingId: meeting.id, clubId, userId: rep, positionTitle: null, isPresident: false, present: true, isRepresentative: true });
    }
    if (rows.length) await tx.meetingAttendee.createMany({ data: rows });
    return { record, before };
  });

  if (status === 'ABSENT' && result.before?.status !== 'ABSENT') {
    await notifyClubLeaders(clubId, 'MEETING_ABSENT', {
      title: `${club.name} missed the Exco meeting`,
      body: `Nobody from ${club.name} attended the Saturday Exco meeting on ${dateText}. If the President can’t come, send a representative.`,
      link: `/meetings/club/?id=${clubId}`,
    });
  }
  return excoClubRecord(access, dateText, clubId);
}

// ---------- Sunday Coordinators meeting ----------

export async function coordinatorsMeeting(access: PortalAccess, dateText: string, districtId?: string, side?: ClubSide) {
  const date = parseDate(dateText, 'COORDINATORS');
  const { district, ids } = await requireDistricts(access, districtId, side);
  const ddLevel = ids.every((id) => isDistrictLevel(access, id));
  const all = await districtCoordinators(ids, side);
  const coords = ddLevel ? all : all.filter((c) => c.portalUserId === access.portalUserId);
  const meetings = await prisma.meeting.findMany({ where: { districtId: { in: ids }, type: 'COORDINATORS', date }, include: { records: true } });
  const names = await portalNames(meetings.flatMap((m) => m.records.map((r) => r.recordedById)));
  return {
    date: dateText,
    district,
    canRecord: ddLevel,
    coordinators: coords.map(({ clubIds: _clubIds, ...c }) => {
      const r = meetings.find((m) => m.districtId === c.districtId)?.records.find((x) => x.portalUserId === c.portalUserId);
      return { ...c, status: r?.status ?? null, note: r?.note ?? null, recordedBy: r ? (names.get(r.recordedById) ?? null) : null };
    }),
  };
}

export async function saveCoordinators(
  access: PortalAccess,
  dateText: string,
  districtId: string,
  entries: Array<{ portalUserId: string; status: MeetingStatus; note?: string | null }>,
) {
  const date = parseDate(dateText, 'COORDINATORS');
  const district = await prisma.district.findUnique({ where: { id: districtId } });
  if (!district) throw new NotFoundError('District not found.');
  if (!isDistrictLevel(access, districtId)) throw new ForbiddenError('Only a District Director records the Coordinators meeting.');
  const coords = await districtCoordinators([districtId]);
  for (const e of entries) {
    if (!coords.some((c) => c.portalUserId === e.portalUserId)) throw new BadRequestError('Only Coordinators of this district can be marked.');
    if (e.status === 'REPRESENTED') throw new BadRequestError('Mark each Coordinator as Present, Excused or Absent.');
  }
  await prisma.$transaction(async (tx) => {
    const meeting = await tx.meeting.upsert({
      where: { districtId_type_date: { districtId, type: 'COORDINATORS', date } },
      create: { districtId, type: 'COORDINATORS', date, createdById: access.portalUserId },
      update: {},
    });
    for (const e of entries) {
      const note = e.note?.trim() || null;
      await tx.meetingRecord.upsert({
        where: { meetingId_portalUserId: { meetingId: meeting.id, portalUserId: e.portalUserId } },
        create: { meetingId: meeting.id, portalUserId: e.portalUserId, status: e.status, note, firstRecordedById: access.portalUserId, recordedById: access.portalUserId },
        update: { status: e.status, note, recordedById: access.portalUserId },
      });
    }
  });
  return coordinatorsMeeting(access, dateText, districtId);
}

// ---------- a chapter's meeting record ----------

export async function clubMeetingRecord(access: PortalAccess, clubId: string, term?: number) {
  const club = await requireManagedClub(access, clubId);
  const year = term ?? Number(slToday().slice(0, 4));
  const meetings = await prisma.meeting.findMany({
    where: { districtId: club.districtId, type: 'EXCO', date: { gte: new Date(`${year}-01-01T00:00:00Z`), lte: new Date(`${year}-12-31T00:00:00Z`) } },
    orderBy: { date: 'desc' },
    include: { records: { where: { clubId } }, attendees: { where: { clubId } } },
  });
  const userIds = meetings.flatMap((m) => m.attendees.map((a) => a.userId));
  const vNames = await volunteerNames(userIds);
  const pNames = await portalNames(meetings.flatMap((m) => m.records.map((r) => r.recordedById)));
  const roles = await prisma.portalRole.findMany({
    where: { portalUserId: { in: [...pNames.keys()] } },
    select: { portalUserId: true, scope: true, isCoordinator: true, isAdvisor: true },
  });
  const roleOf = (id: string) => {
    const r = roles.filter((x) => x.portalUserId === id);
    if (r.some((x) => x.scope === 'NATIONAL')) return 'National team';
    if (r.some((x) => x.scope === 'DISTRICT')) return 'District Director';
    if (r.some((x) => x.isCoordinator)) return 'Coordinator';
    if (r.some((x) => x.isAdvisor)) return 'Advisor';
    return null;
  };

  const history = meetings.map((m) => {
    const r = m.records[0];
    const rep = m.attendees.find((a) => a.isRepresentative);
    return {
      date: iso(m.date),
      status: r?.status ?? null,
      attended: m.attendees.filter((a) => a.present).map((a) => ({ userId: a.userId, name: vNames.get(a.userId) ?? 'Volunteer', title: a.positionTitle })),
      representative: rep ? { userId: rep.userId, name: vNames.get(rep.userId) ?? 'Volunteer', title: rep.positionTitle ?? 'Volunteer' } : null,
      note: r?.note ?? null,
      recordedBy: r ? { name: pNames.get(r.recordedById) ?? null, role: roleOf(r.recordedById) } : null,
    };
  });

  const people = new Map<string, { userId: string; name: string; title: string; attended: number; missed: number; stoodIn: number; latest: string }>();
  for (const m of [...meetings].reverse()) {
    for (const a of m.attendees) {
      const p = people.get(a.userId) ?? { userId: a.userId, name: vNames.get(a.userId) ?? 'Volunteer', title: a.positionTitle ?? 'Volunteer (not Exco)', attended: 0, missed: 0, stoodIn: 0, latest: '' };
      if (a.positionTitle) p.title = a.positionTitle;
      if (a.present) p.attended += 1;
      else p.missed += 1;
      if (a.isRepresentative) p.stoodIn += 1;
      people.set(a.userId, p);
    }
  }

  return {
    club: { id: club.id, name: club.name },
    term: year,
    ...tally(meetings.map((m) => m.records[0]?.status ?? null)),
    history,
    byPerson: [...people.values()].sort((a, b) => b.attended - a.attended || a.name.localeCompare(b.name)),
  };
}
