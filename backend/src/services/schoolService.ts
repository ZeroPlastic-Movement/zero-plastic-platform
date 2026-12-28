import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { isTooOldForSchool } from '../utils/age';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { leaveClub } from './changeClub';
import { NOW_IN_A_CLUB } from './noClub';
import { notifyDistrictTeam, notifyPortalUsers, notifyVolunteers } from './notificationService';
import { PortalAccess, isDistrictLevel } from './portalAccess';

// Schools students type at sign-up that have no club yet (founder, 27 Dec 2026). The national team or
// the District Director creates the club, uses one that already exists, or dismisses the name.

type Tx = Prisma.TransactionClient;

const STUDENT_PROFILE = { independentAt: null, volunteerType: 'SCHOOL_STUDENT', companyName: null, interestClubId: null } as const;

/** Someone over 18 has left school. Volunteers already in a school club, or waiting for one, are left as they are. */
export async function requireSchoolAge(userId: string) {
  const p = await prisma.profile.findUnique({ where: { userId }, select: { birthday: true } });
  if (isTooOldForSchool(p?.birthday, new Date())) throw new BadRequestError('School clubs are for students up to age 18. Please pick another kind of club.');
}

/** "St. Mary's College Club" and "st marys college" are the same school. */
export function schoolKey(name: string): string {
  return name
    .normalize('NFC')
    .toLowerCase()
    .replace(/['’‘.]/g, '')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()
    .replace(/ club$/, '');
}

/** An open or closed (not deleted) school club with this name in the district. */
export async function findSchoolClub(districtId: string, name: string, tx: Tx = prisma) {
  const key = schoolKey(name);
  const clubs = await tx.club.findMany({ where: { districtId, type: 'SCHOOL', deletedAt: null }, select: { id: true, name: true, status: true, shownInApp: true } });
  return clubs.find((c) => schoolKey(c.name) === key) ?? null;
}

/**
 * Puts the student on the waiting suggestion for this school, starting one when it's the first.
 * `inClub`: they keep their club, and their profile, until the school's club opens.
 */
export async function saveSuggestion(userId: string, districtId: string, rawName: string, inClub = false) {
  const name = rawName.trim().replace(/\s+/g, ' ');
  const nameKey = schoolKey(name);
  if (nameKey.length < 3) throw new BadRequestError('Enter the full name of your school.');
  const district = await prisma.district.findUnique({ where: { id: districtId }, select: { name: true } });
  if (!district) throw new NotFoundError('District not found.');

  const isNew = await prisma.$transaction(async (tx) => {
    const added = await tx.schoolSuggestion.createMany({ data: [{ districtId, name, nameKey }], skipDuplicates: true });
    // Locked until the student is on it, so it can't be decided in between and leave them behind.
    const [row] = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "school_suggestions"
      WHERE "districtId" = ${districtId}::uuid AND "nameKey" = ${nameKey} AND "status" = 'WAITING' FOR UPDATE`;
    if (!row) throw new ConflictError('This school was just added. Please search for it again.');
    await tx.profile.update({ where: { userId }, data: { schoolSuggestionId: row.id, ...(inClub ? {} : STUDENT_PROFILE) } });
    return added.count > 0;
  });
  if (isNew) {
    const msg = { title: 'New school suggested', body: `A student from ${name} (${district.name}) is waiting for a school club.`, link: '/chapters/schools/' };
    const admins = await prisma.portalUser.findMany({ where: { isSuperAdmin: true, status: 'ACTIVE' }, select: { id: true } });
    await Promise.all([notifyDistrictTeam(districtId, 'SCHOOL_SUGGESTED', msg), notifyPortalUsers(admins.map((a) => a.id), 'SCHOOL_SUGGESTED', msg)]);
  }
  return { name };
}

// ---------- portal ----------

export async function listSuggestions(access: PortalAccess) {
  if (!access.national && !access.districtIds.length) throw new ForbiddenError('Only District Directors and the national team see suggested schools.');
  const rows = await prisma.schoolSuggestion.findMany({
    where: { status: 'WAITING', ...(access.national ? {} : { districtId: { in: access.districtIds } }) },
    include: {
      district: { select: { id: true, name: true } },
      waiting: { where: { user: { deletedAt: null } }, select: { name: true }, orderBy: { updatedAt: 'asc' } },
    },
    orderBy: { createdAt: 'asc' },
  });
  return rows
    .map((s) => ({
      id: s.id,
      name: s.name,
      district: s.district,
      createdAt: s.createdAt,
      studentCount: s.waiting.length,
      students: s.waiting.slice(0, 5).map((p) => p.name ?? 'Volunteer'),
    }))
    .sort((a, b) => b.studentCount - a.studentCount);
}

async function requireWaiting(access: PortalAccess, id: string) {
  const s = await prisma.schoolSuggestion.findUnique({ where: { id } });
  if (!s) throw new NotFoundError('We couldn’t find this suggestion.');
  if (!isDistrictLevel(access, s.districtId)) throw new ForbiddenError('You can only manage schools in your own district.');
  if (s.status !== 'WAITING') throw new ConflictError('This suggestion was already handled.');
  return s;
}

/** Closes suggestions with a club: everyone waiting on them joins it. Returns who joined. */
async function settle(tx: Tx, access: PortalAccess, ids: string[], clubId: string): Promise<string[]> {
  const now = new Date();
  await tx.schoolSuggestion.updateMany({ where: { id: { in: ids }, status: 'WAITING' }, data: { status: 'ADDED', clubId, decidedById: access.portalUserId, decidedAt: now } });
  const { name } = await tx.club.findUniqueOrThrow({ where: { id: clubId }, select: { name: true } });
  const joining = await tx.profile.findMany({
    where: {
      schoolSuggestionId: { in: ids },
      user: { deletedAt: null, status: { not: 'BANNED' }, memberships: { none: { OR: [{ status: { in: ['SUSPENDED', 'PENDING'] } }, { status: 'ACTIVE', clubId }] } } },
    },
    select: { userId: true, noClubSuspendedAt: true, noClubSuspendReason: true, user: { select: { memberships: { where: { status: 'ACTIVE' }, select: { id: true, clubId: true, club: { select: { name: true } } } } } } },
  });
  // Those who waited in another club leave it now.
  const from = new Map(joining.flatMap((p) => p.user.memberships.map((m) => [p.userId, { id: m.id, clubId: m.clubId, clubName: m.club.name }] as const)));
  for (const [userId, club] of from) await leaveClub(tx, userId, club, `Moved to ${name}`);
  await tx.clubMembership.createMany({
    data: joining.map((p) => {
      // Someone the head office suspended stays suspended in the club.
      const suspended = !!p.noClubSuspendedAt && !from.has(p.userId);
      return { clubId, userId: p.userId, status: suspended ? ('SUSPENDED' as const) : ('ACTIVE' as const), reason: suspended ? p.noClubSuspendReason : null, joinedAt: now, previousClubId: from.get(p.userId)?.clubId };
    }),
  });
  await tx.profile.updateMany({ where: { userId: { in: joining.map((p) => p.userId) } }, data: { ...STUDENT_PROFILE, ...NOW_IN_A_CLUB } });
  await tx.profile.updateMany({ where: { schoolSuggestionId: { in: ids } }, data: { schoolSuggestionId: null } });
  return joining.map((p) => p.userId);
}

function welcome(userIds: string[], clubName: string) {
  return notifyVolunteers(userIds, 'MEMBERSHIP_UPDATE', {
    title: `Welcome to ${clubName}`,
    body: 'Your school now has its own club, and you’re in it.',
    link: 'club',
  });
}

/** Creates a school club. Students who suggested the school join it at once. */
export async function openSchoolClub(access: PortalAccess, data: Prisma.ClubUncheckedCreateInput, suggestionId?: string) {
  const from = suggestionId ? await requireWaiting(access, suggestionId) : null;
  const { club, joined } = await prisma.$transaction(async (tx) => {
    const same = await findSchoolClub(data.districtId, data.name, tx);
    if (same) throw new ConflictError(`${same.name} already has a club in this district.`);
    const created = await tx.club.create({ data });
    const alike = await tx.schoolSuggestion.findMany({ where: { status: 'WAITING', districtId: data.districtId, nameKey: schoolKey(data.name) }, select: { id: true } });
    const ids = [...new Set([...(from ? [from.id] : []), ...alike.map((s) => s.id)])];
    return { club: created, joined: ids.length ? await settle(tx, access, ids, created.id) : [] };
  });
  await welcome(joined, club.name);
  logger.info(`School club created: ${club.id} by ${access.portalUserId}, ${joined.length} student(s) joined`);
  return { clubId: club.id, joined: joined.length };
}

/** The school already has a club (e.g. the name was spelled differently): the waiting students join that one. */
export async function useExistingClub(access: PortalAccess, id: string, clubId: string) {
  await requireWaiting(access, id);
  const club = await prisma.club.findFirst({ where: { id: clubId, type: 'SCHOOL', status: 'ACTIVE', deletedAt: null } });
  if (!club) throw new NotFoundError('Pick an open school club.');
  if (!isDistrictLevel(access, club.districtId)) throw new ForbiddenError('Pick a school club in your own district.');
  const joined = await prisma.$transaction((tx) => settle(tx, access, [id], clubId));
  await welcome(joined, club.name);
  return { club: { id: club.id, name: club.name }, joined: joined.length };
}

/** Not a real school: the students are asked to choose again. */
export async function dismissSuggestion(access: PortalAccess, id: string) {
  const s = await requireWaiting(access, id);
  const asked = await prisma.$transaction(async (tx) => {
    await tx.schoolSuggestion.updateMany({ where: { id, status: 'WAITING' }, data: { status: 'DISMISSED', decidedById: access.portalUserId, decidedAt: new Date() } });
    const rows = await tx.profile.findMany({ where: { schoolSuggestionId: id, user: { deletedAt: null } }, select: { userId: true } });
    await tx.profile.updateMany({ where: { schoolSuggestionId: id }, data: { schoolSuggestionId: null } });
    return rows.map((r) => r.userId);
  });
  await notifyVolunteers(asked, 'MEMBERSHIP_UPDATE', {
    title: 'Please choose your school again',
    body: `We couldn’t add “${s.name}”. Open the app and choose your school, or pick another club.`,
    link: 'club',
  });
}
