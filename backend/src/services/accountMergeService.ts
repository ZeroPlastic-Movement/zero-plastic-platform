import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { PortalAccess, isDistrictLevel } from './portalAccess';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { nameWords, sameFullName } from './oldAppImport';
import { refreshUser } from './oldAppService';
import { historyItems, issueDueCertificates, pointsOverview } from './pointsService';
import { refreshCheckIns, refreshOldRecords } from './volunteerVerificationService';
import { gemTotals } from './gemService';
import { notifyVolunteers } from './notificationService';
import { currentTerm } from './positionService';
import { NOW_IN_A_CLUB } from './noClub';

// Two accounts of one person, joined into one (founder, 29 Dec 2026; docs/DECISIONS.md). It happens when
// someone signs in once by email and once with Apple, or changes their email. One profile is kept. Everything
// earned on the other moves to it, and both sign-ins open it. A project on both accounts counts once.
// The other account isn't deleted: it is marked as joined (deletedAt + mergedIntoId), what couldn't move stays
// on it, and account_merges lists every row that moved, so the head office can undo it.

type Tx = Prisma.TransactionClient;
const raw = Prisma.raw;
const col = (name: string) => raw(`"${name}"`);

interface Moved {
  table: string;
  column: string;
  from: string;
  to: string;
  ids: Array<string | number>;
}
/** A field changed on a row that stays: what it was, and what the join made of it. */
interface Patch {
  model: 'membership' | 'position' | 'profile' | 'user';
  id: string;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}
interface Changes {
  moved: Moved[];
  /** Projects on both accounts where the joined account's side counted for more: the two sides changed places. */
  swapped: string[];
  patches: Patch[];
}

/** Everything a person did in one project. It always moves together. */
const PROJECT_TABLES = ['rsvps', 'attendances', 'attendance_fixes', 'project_feedback', 'points_entries', 'committee_ratings'];

/** Tables whose rows move one by one. `once`: columns that may exist only once per Volunteer. `not`: a column that can't name the kept account itself. */
const ROW_TABLES: Array<{ table: string; column?: string; once?: string[]; not?: string }> = [
  { table: 'auth_identities' },
  { table: 'push_tokens' },
  { table: 'notifications' },
  { table: 'founder_messages' },
  { table: 'gem_claims' },
  { table: 'gem_awards', once: ['activityId'], not: 'relatedUserId' },
  { table: 'bonus_points' },
  { table: 'reward_redemptions' },
  { table: 'recommendation_letters' },
  { table: 'project_roles', once: ['projectId', 'title'] },
  { table: 'project_reminders', once: ['projectId', 'kind'] },
  { table: 'month_awards' },
  { table: 'chapter_month_awards' },
  { table: 'month_nominations', column: 'nominatorId', once: ['month'], not: 'nomineeId' },
  { table: 'month_nominations', column: 'nomineeId', not: 'nominatorId' },
  { table: 'meeting_attendees', once: ['meetingId', 'clubId'] },
  { table: 'club_positions', once: ['clubId', 'term', 'title'] },
  { table: 'feed_thanks', column: 'fromId', once: ['toId', 'about'], not: 'toId' },
  { table: 'feed_thanks', column: 'toId', once: ['fromId', 'about'], not: 'fromId' },
  { table: 'feed_blocks', column: 'blockerId', once: ['blockedId'], not: 'blockedId' },
  { table: 'feed_blocks', column: 'blockedId', once: ['blockerId'], not: 'blockerId' },
  { table: 'old_app_volunteers' },
  { table: 'users', column: 'invitedById', not: 'id' },
];

async function moveRows(tx: Tx, table: string, from: string, to: string, opts: { column?: string; once?: string[]; not?: string; where?: Prisma.Sql } = {}): Promise<Moved[]> {
  const { column = 'userId', once = [], not, where = Prisma.empty } = opts;
  const rows = await tx.$queryRaw<{ id: string | number }[]>`
    UPDATE ${col(table)} t SET ${col(column)} = ${to}::uuid
    WHERE t.${col(column)} = ${from}::uuid
      ${not ? Prisma.sql`AND t.${col(not)} IS DISTINCT FROM ${to}::uuid` : Prisma.empty}
      ${
        once.length
          ? Prisma.sql`AND NOT EXISTS (SELECT 1 FROM ${col(table)} k WHERE k.${col(column)} = ${to}::uuid AND ${Prisma.join(once.map((c) => Prisma.sql`k.${col(c)} = t.${col(c)}`), ' AND ')})`
          : Prisma.empty
      }
      ${where}
    RETURNING t."id"`;
  return rows.length ? [{ table, column, from, to, ids: rows.map((r) => r.id) }] : [];
}

/** Two accounts swap what they have in these projects. Doing it twice puts everything back. */
async function swapProjects(tx: Tx, a: string, b: string, projectIds: string[]) {
  for (const table of PROJECT_TABLES) {
    const rows = await tx.$queryRaw<{ row: Prisma.JsonObject }[]>`
      DELETE FROM ${col(table)} t WHERE t."userId" = ${a}::uuid AND t."projectId" = ANY(${projectIds}::uuid[]) RETURNING to_jsonb(t.*) AS row`;
    await tx.$executeRaw`UPDATE ${col(table)} SET "userId" = ${a}::uuid WHERE "userId" = ${b}::uuid AND "projectId" = ANY(${projectIds}::uuid[])`;
    if (rows.length) {
      await tx.$executeRaw`INSERT INTO ${col(table)} SELECT * FROM jsonb_populate_recordset(NULL::${col(table)}, ${JSON.stringify(rows.map((r) => ({ ...r.row, userId: b })))}::jsonb)`;
    }
  }
}

// ---------- who may do it ----------

const accountSelect = {
  id: true,
  email: true,
  phone: true,
  status: true,
  createdAt: true,
  detailsCompletedAt: true,
  identities: { select: { provider: true } },
  profile: true,
  memberships: { where: { status: { in: ['ACTIVE', 'SUSPENDED'] } }, take: 1, include: { club: { select: { id: true, name: true, districtId: true, district: { select: { name: true } } } } } },
} satisfies Prisma.UserSelect;
type Account = Prisma.UserGetPayload<{ select: typeof accountSelect }>;

async function loadAccount(userId: string): Promise<Account> {
  const user = await prisma.user.findFirst({ where: { id: userId, deletedAt: null }, select: accountSelect });
  if (!user) throw new NotFoundError('Volunteer not found.');
  return user;
}

/** District Directors: accounts in a club of their districts. The head office: all. */
function mayJoin(access: PortalAccess, u: Account): boolean {
  const club = u.memberships[0]?.club;
  return access.national || (!!club && isDistrictLevel(access, club.districtId));
}

async function loadPair(access: PortalAccess, userId: string, otherId: string) {
  if (!access.national && !access.districtIds.length) throw new ForbiddenError('Only a District Director or the head office can join two accounts.');
  if (userId === otherId) throw new BadRequestError('Pick another account. This is the same one.');
  const [a, b] = await Promise.all([loadAccount(userId), loadAccount(otherId)]);
  if (!mayJoin(access, a) || !mayJoin(access, b)) throw new ForbiddenError('One of these accounts isn’t in a club of your district. Please ask the head office to join them.');
  return [a, b] as const;
}

/** A join must never lift a suspension or a blacklist. */
function stopReason(accounts: readonly Account[]): string | null {
  if (accounts.some((u) => u.status === 'BANNED')) return 'One of these accounts is blacklisted. Lift the blacklist first.';
  if (accounts.some((u) => u.status !== 'ACTIVE' || u.memberships[0]?.status === 'SUSPENDED' || u.profile?.noClubSuspendedAt)) return 'One of these accounts is suspended. Activate it first.';
  if (accounts.every((u) => !u.detailsCompletedAt)) return 'Neither account has finished signing up.';
  return null;
}

// ---------- finding and comparing ----------

function row(u: Account) {
  const club = u.memberships[0]?.club ?? null;
  return {
    userId: u.id,
    name: u.profile?.name ?? null,
    photoUrl: u.profile?.imageUrl ?? null,
    email: u.email,
    phone: u.phone,
    club: club?.name ?? null,
    district: club?.district.name ?? null,
    joinedAt: u.createdAt,
  };
}

const day = (d: Date | null | undefined) => d?.toISOString().slice(0, 10) ?? null;

/** Why another account may be the same person. */
function alike(a: Account, b: Account) {
  const why = {
    phone: !!a.phone && a.phone === b.phone,
    birthday: !!a.profile?.birthday && day(a.profile.birthday) === day(b.profile?.birthday),
    fullName: sameFullName(a.profile?.name ?? '', b.profile?.name ?? ''),
  };
  const words = new Set(nameWords(a.profile?.name ?? ''));
  const sharesName = nameWords(b.profile?.name ?? '').some((w) => words.has(w));
  return { why, likely: why.fullName || (why.birthday && (why.phone || sharesName)) || (why.phone && sharesName) };
}

export async function accountsOf(access: PortalAccess, userId: string, q = '') {
  const me = await loadAccount(userId);
  const canJoin = mayJoin(access, me);
  if (!canJoin) return { canJoin, canUndo: false, joined: [], items: [] };
  const joins = await prisma.accountMerge.findMany({
    where: { keptUserId: userId, undoneAt: null },
    include: { merged: { select: { email: true, profile: { select: { name: true } } } } },
    orderBy: { createdAt: 'desc' },
  });
  const people = await prisma.portalUser.findMany({ where: { id: { in: joins.map((j) => j.mergedById) } }, select: { id: true, name: true } });

  const text = q.trim();
  const digits = text.replace(/\D/g, '').replace(/^0+/, '');
  const mine = nameWords(me.profile?.name ?? '');
  const inDistrict: Prisma.UserWhereInput = access.national ? {} : { memberships: { some: { status: { in: ['ACTIVE', 'SUSPENDED'] }, club: { districtId: { in: access.districtIds } } } } };
  const or: Prisma.UserWhereInput[] = text
    ? [
        { AND: text.split(/\s+/).slice(0, 5).map((w) => ({ profile: { name: { contains: w, mode: 'insensitive' as const } } })) },
        { email: { contains: text, mode: 'insensitive' } },
        ...(digits.length >= 6 ? [{ phone: { contains: digits } }] : []),
      ]
    : [
        ...mine.map((w) => ({ profile: { name: { contains: w, mode: 'insensitive' as const } } })),
        ...(me.phone ? [{ phone: me.phone }] : []),
        ...(me.profile?.birthday ? [{ profile: { birthday: me.profile.birthday } }] : []),
      ];
  const found = or.length
    ? await prisma.user.findMany({ where: { id: { not: userId }, deletedAt: null, profile: { isNot: null }, AND: [inDistrict, { OR: or }] }, select: accountSelect, orderBy: { createdAt: 'desc' }, take: text ? 20 : 500 })
    : [];
  const weight = (w: ReturnType<typeof alike>['why']) => (w.phone ? 2 : 0) + (w.birthday ? 2 : 0) + (w.fullName ? 1 : 0);
  return {
    canJoin,
    canUndo: access.national,
    joined: joins.map((j) => ({
      id: j.id,
      name: j.merged.profile?.name ?? null,
      email: j.merged.email,
      note: j.note,
      joinedAt: j.createdAt,
      joinedBy: people.find((p) => p.id === j.mergedById)?.name ?? null,
    })),
    items: found
      .map((u) => ({ ...row(u), ...alike(me, u) }))
      .filter((u) => !!text || u.likely)
      .sort((a, b) => weight(b.why) - weight(a.why))
      .slice(0, 20)
      .map(({ likely: _likely, ...u }) => u),
  };
}

async function details(u: Account) {
  const [points, gems, old] = await Promise.all([
    pointsOverview(u.id, new Date(), true),
    gemTotals([u.id]),
    prisma.oldAppVolunteer.count({ where: { userId: u.id } }),
  ]);
  return {
    ...row(u),
    birthday: day(u.profile?.birthday),
    signIns: [...new Set(u.identities.map((i) => i.provider))],
    detailsDone: !!u.detailsCompletedAt,
    volunteerSince: points.volunteerSince,
    points: points.points,
    hours: points.hours,
    projects: points.projects,
    gems: gems.get(u.id) ?? 0,
    certificate: points.certificate.number,
    oldRecords: old,
    recentProjects: points.history.flatMap((m) => m.items).filter((i) => i.kind === 'PROJECT').slice(0, 5).map((i) => ({ id: i.id, title: i.title, date: i.date })),
  };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/** The two accounts next to each other, and the points after joining them. */
export async function compareAccounts(access: PortalAccess, userId: string, otherId: string) {
  const [a, b] = await loadPair(access, userId, otherId);
  const now = new Date();
  const [da, db, ia, ib, oa, ob] = await Promise.all([details(a), details(b), historyItems(a.id, now), historyItems(b.id, now), oldPoints(a.id), oldPoints(b.id)]);
  const counted = (items: typeof ia) => new Map(items.filter((i) => i.kind === 'PROJECT').map((i) => [i.projectId!, i]));
  const [pa, pb] = [counted(ia), counted(ib)];
  const shared = [...pa].filter(([id]) => pb.has(id)).map(([id, i]) => ({ id, title: i.title, points: Math.max(i.points, pb.get(id)!.points), twice: Math.min(i.status === 'ADDED' ? i.points : 0, pb.get(id)!.status === 'ADDED' ? pb.get(id)!.points : 0) }));
  const oldTwice = [...oa].reduce((s, [id, p]) => s + (ob.has(id) ? Math.min(p, ob.get(id)!) : 0), 0);
  return {
    accounts: [da, db],
    alike: alike(a, b).why,
    pointsAfter: round2(da.points + db.points - shared.reduce((s, p) => s + p.twice, 0) - oldTwice),
    shared: shared.map(({ twice: _twice, ...p }) => p),
    stop: stopReason([a, b]),
  };
}

async function oldPoints(userId: string) {
  const rows = await prisma.oldAppEntry.findMany({ where: { userId, duplicate: false, excluded: false }, select: { projectId: true, points: true } });
  return new Map(rows.map((r) => [r.projectId, Number(r.points)]));
}

// ---------- joining ----------

/** For each project on both accounts: does the joined account's side count for more? */
async function strongerElsewhere(tx: Tx, kept: string, gone: string): Promise<{ both: string[]; swap: string[] }> {
  const userId = { in: [kept, gone] };
  const [points, came, fixes, ...others] = await Promise.all([
    tx.pointsEntry.findMany({ where: { userId } }),
    tx.attendance.findMany({ where: { userId } }),
    tx.attendanceFix.findMany({ where: { userId } }),
    tx.rsvp.findMany({ where: { userId }, select: { userId: true, projectId: true } }),
    tx.feedback.findMany({ where: { userId }, select: { userId: true, projectId: true } }),
    tx.committeeRating.findMany({ where: { userId }, select: { userId: true, projectId: true } }),
  ]);
  const projectsOf = (id: string) => new Set([...points, ...came, ...fixes, ...others.flat()].filter((r) => r.userId === id).map((r) => r.projectId));
  const mine = projectsOf(kept);
  const both = [...projectsOf(gone)].filter((p) => mine.has(p));
  const worth = (user: string, project: string) => {
    const at = <T extends { userId: string; projectId: string }>(rows: T[]) => rows.find((r) => r.userId === user && r.projectId === project);
    const [p, a, f] = [at(points), at(came), at(fixes)];
    const minutes = f ? f.minutes : a?.checkedOutAt ? (a.checkedOutAt.getTime() - a.checkedInAt.getTime()) / 60000 : 0;
    return [p ? Number(p.points) : -1, a || f ? 1 : 0, minutes];
  };
  const more = (x: number[], y: number[]) => {
    const i = x.findIndex((v, k) => v !== y[k]);
    return i >= 0 && x[i] > y[i];
  };
  return { both, swap: both.filter((p) => more(worth(gone, p), worth(kept, p))) };
}

/** Changes some fields of a row and remembers what they were. */
async function patch(tx: Tx, patches: Patch[], model: Patch['model'], current: { id: string } & Record<string, unknown>, after: Record<string, unknown>) {
  const before = Object.fromEntries(Object.keys(after).map((k) => [k, current[k] ?? null]));
  await write(tx, model, current.id, after);
  patches.push({ model, id: current.id, before, after });
}
function write(tx: Tx, model: Patch['model'], id: string, data: Record<string, unknown>) {
  if (model === 'membership') return tx.clubMembership.update({ where: { id }, data });
  if (model === 'position') return tx.clubPosition.update({ where: { id }, data });
  if (model === 'profile') return tx.profile.update({ where: { id }, data });
  return tx.user.update({ where: { id }, data });
}
async function readRow(tx: Tx, model: Patch['model'], id: string) {
  const found = await (model === 'membership'
    ? tx.clubMembership.findUnique({ where: { id } })
    : model === 'position'
      ? tx.clubPosition.findUnique({ where: { id } })
      : model === 'profile'
        ? tx.profile.findUnique({ where: { id } })
        : tx.user.findUnique({ where: { id } }));
  return found as Record<string, unknown> | null;
}

const STUDENT = ['verifyStatus', 'verifyMethod', 'studentId', 'universityEmail', 'verifyAskedAt', 'verifiedAt', 'verifiedById', 'verifyReason'] as const;
const JOINED = 'Two accounts of the same Volunteer were joined';

/** One club per person: the kept account's club, else the other one's. */
async function joinClubs(tx: Tx, patches: Patch[], kept: string, gone: string, now: Date): Promise<Moved[]> {
  const current = await tx.clubMembership.findMany({ where: { userId: { in: [kept, gone] }, status: { in: ['ACTIVE', 'PENDING'] } } });
  const mine = current.find((m) => m.userId === kept && m.status === 'ACTIVE');
  const theirs = current.find((m) => m.userId === gone && m.status === 'ACTIVE');
  const waiting = current.find((m) => m.userId === gone && m.status === 'PENDING');
  const moved: Moved[] = [];
  if (waiting) await patch(tx, patches, 'membership', waiting, { status: 'CANCELLED', decidedAt: now });
  let clubId = mine?.clubId;
  if (theirs && mine) {
    await patch(tx, patches, 'membership', theirs, { status: 'LEFT', endedAt: now, reason: JOINED });
    // The same university club, verified on the other account only: they don't verify again.
    if (theirs.clubId === mine.clubId && theirs.verifyStatus === 'VERIFIED' && mine.verifyStatus !== 'VERIFIED') {
      await patch(tx, patches, 'membership', mine, Object.fromEntries(STUDENT.map((k) => [k, theirs[k]])));
    }
  } else if (theirs) {
    clubId = theirs.clubId;
    const profile = await tx.profile.findUniqueOrThrow({ where: { userId: kept } });
    await patch(tx, patches, 'profile', profile, { ...NOW_IN_A_CLUB });
  }
  // Their club, and the clubs they were in before. In the same club twice: only the kept one shows.
  const same = theirs && mine && theirs.clubId === mine.clubId ? theirs.id : null;
  moved.push(...(await moveRows(tx, 'club_memberships', gone, kept, { where: Prisma.sql`AND t."status" IN ('ACTIVE', 'LEFT', 'REMOVED') ${same ? Prisma.sql`AND t."id" <> ${same}::uuid` : Prisma.empty}` })));
  // Exco and board positions end with the club they belong to.
  // The same position on both accounts shows once.
  const positions = await tx.clubPosition.findMany({ where: { userId: { in: [kept, gone] }, term: { gte: currentTerm(now) }, status: { not: 'REMOVED' } } });
  const has = (p: (typeof positions)[number]) => positions.some((k) => k.userId === kept && k.clubId === p.clubId && k.term === p.term && k.title === p.title);
  for (const p of positions.filter((x) => x.userId === gone && (x.clubId !== clubId || has(x)))) await patch(tx, patches, 'position', p, { status: 'REMOVED', reason: JOINED, endedAt: now });
  return moved;
}

/** Small things of the other account that the kept one doesn't have. */
async function joinDetails(tx: Tx, patches: Patch[], kept: string, gone: string) {
  const [k, g] = await Promise.all([kept, gone].map((id) => tx.user.findUniqueOrThrow({ where: { id }, include: { profile: true } })));
  if (!k.verifiedAt && g.verifiedAt) {
    await patch(tx, patches, 'user', k, { verifiedAt: g.verifiedAt, verifiedMethod: g.verifiedMethod, verifiedNote: g.verifiedNote, verifiedById: g.verifiedById });
  }
  // Hidden from the Feed by leaders: a second account is no way around it.
  if (!k.feedHiddenAt && g.feedHiddenAt) await patch(tx, patches, 'user', k, { feedHiddenAt: g.feedHiddenAt, feedHiddenReason: g.feedHiddenReason, feedHiddenById: g.feedHiddenById });
  if (k.profile && g.profile) {
    const missing = {
      ...(!k.profile.imageUrl && g.profile.imageUrl ? { imageUrl: g.profile.imageUrl } : {}),
      ...(!k.profile.certificateName && g.profile.certificateName ? { certificateName: g.profile.certificateName } : {}),
    };
    if (Object.keys(missing).length) await patch(tx, patches, 'profile', k.profile, missing);
  }
}

async function lockUsers(tx: Tx, a: string, b: string) {
  return tx.$queryRaw<{ id: string; mergedIntoId: string | null; deletedAt: Date | null }[]>`
    SELECT "id", "mergedIntoId", "deletedAt" FROM "users" WHERE "id" IN (${a}::uuid, ${b}::uuid) ORDER BY "id" FOR UPDATE`;
}

const LONG = { timeout: 60_000, maxWait: 10_000 };

export async function joinAccounts(access: PortalAccess, userId: string, otherId: string, keepId: string, note: string) {
  const pair = await loadPair(access, userId, otherId);
  const stop = stopReason(pair);
  if (stop) throw new ConflictError(stop);
  const kept = pair.find((u) => u.id === keepId);
  if (!kept) throw new BadRequestError('Pick which of the two profiles to keep.');
  if (!kept.detailsCompletedAt) throw new ConflictError('This account hasn’t finished signing up. Keep the other profile.');
  const gone = pair.find((u) => u.id !== keepId)!;
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    if ((await lockUsers(tx, kept.id, gone.id)).some((u) => u.deletedAt)) throw new ConflictError('One of these accounts has just changed. Reload the page.');
    const changes: Changes = { moved: [], swapped: [], patches: [] };

    const { both, swap } = await strongerElsewhere(tx, kept.id, gone.id);
    if (swap.length) await swapProjects(tx, kept.id, gone.id, swap);
    changes.swapped = swap;
    for (const table of PROJECT_TABLES) {
      changes.moved.push(...(await moveRows(tx, table, gone.id, kept.id, { where: Prisma.sql`AND NOT (t."projectId" = ANY(${both}::uuid[]))` })));
    }

    changes.moved.push(...(await joinClubs(tx, changes.patches, kept.id, gone.id, now)));
    // Gems for inviting themselves don't count any more: they go to the account that is put away.
    changes.moved.push(...(await moveRows(tx, 'gem_awards', kept.id, gone.id, { where: Prisma.sql`AND t."relatedUserId" = ${gone.id}::uuid` })));
    for (const { table, ...opts } of ROW_TABLES) {
      // The "invited themselves" award that was just put away stays there.
      const where = table === 'gem_awards' ? Prisma.sql`AND t."relatedUserId" IS DISTINCT FROM ${gone.id}::uuid` : undefined;
      changes.moved.push(...(await moveRows(tx, table, gone.id, kept.id, { ...opts, where })));
    }
    if (!(await tx.certificate.count({ where: { userId: kept.id } }))) changes.moved.push(...(await moveRows(tx, 'certificates', gone.id, kept.id)));
    const waiting = await tx.oldAppRequest.count({ where: { userId: kept.id, status: 'WAITING' } });
    changes.moved.push(...(await moveRows(tx, 'old_app_requests', gone.id, kept.id, { where: waiting ? Prisma.sql`AND t."status" <> 'WAITING'` : undefined })));
    await joinDetails(tx, changes.patches, kept.id, gone.id);

    await tx.user.update({ where: { id: gone.id }, data: { mergedIntoId: kept.id, deletedAt: now } });
    await refreshUser(tx, kept.id);
    await refreshUser(tx, gone.id);
    await tx.accountMerge.create({ data: { keptUserId: kept.id, mergedUserId: gone.id, note, mergedById: access.portalUserId, changes: changes as unknown as Prisma.InputJsonValue } });
  }, LONG);

  await afterwards([kept.id]);
  logger.info(`Accounts joined: ${gone.id} into ${kept.id}`);
  await notifyVolunteers([kept.id], 'MEMBERSHIP_UPDATE', {
    title: 'Your two accounts are now one',
    body: 'Your points, projects and gems are together in this profile. Both of your sign-ins open it. Not your account? Tell your club leaders.',
    link: 'profile',
  });
  return whereIs(kept.id);
}

/** Certificate and verified tick follow the new totals. */
async function afterwards(ids: string[]) {
  await issueDueCertificates(ids);
  await refreshOldRecords(ids);
  await refreshCheckIns(ids);
}

/** For the link to their portal page. */
async function whereIs(userId: string) {
  const m = await prisma.clubMembership.findFirst({ where: { userId, status: { in: ['ACTIVE', 'SUSPENDED'] } }, select: { id: true, clubId: true } });
  return { userId, clubId: m?.clubId ?? null, membershipId: m?.id ?? null };
}

// ---------- undo ----------

/** Dates come back from JSON as text, so rows are compared as JSON. */
const plain = (v: unknown) => JSON.stringify(v ?? null);

export async function undoJoin(access: PortalAccess, userId: string, joinId: string, reason: string) {
  if (!access.national) throw new ForbiddenError('Only the head office can undo this.');
  const join = await prisma.accountMerge.findFirst({ where: { id: joinId, keptUserId: userId } });
  if (!join) throw new NotFoundError('We couldn’t find these joined accounts.');
  const { keptUserId: kept, mergedUserId: gone } = join;

  await prisma.$transaction(async (tx) => {
    const users = await lockUsers(tx, kept, gone);
    // The latest join first: rows of an earlier one may have moved on with it.
    if (users.find((u) => u.id === kept)?.deletedAt) throw new ConflictError('This account was deleted or joined into another one. Undo that first.');
    const done = await tx.accountMerge.updateMany({ where: { id: joinId, undoneAt: null }, data: { undoneAt: new Date(), undoneById: access.portalUserId, undoReason: reason } });
    if (!done.count) throw new ConflictError('This was already undone.');
    if (await tx.accountMerge.count({ where: { keptUserId: kept, undoneAt: null, createdAt: { gt: join.createdAt } } })) throw new ConflictError('Another account was joined into this one later. Undo that one first.');
    const changes = join.changes as unknown as Changes;

    for (const m of [...changes.moved].reverse()) {
      const ids = typeof m.ids[0] === 'number' ? Prisma.sql`${m.ids}::int[]` : Prisma.sql`${m.ids}::uuid[]`;
      await tx.$executeRaw`UPDATE ${col(m.table)} SET ${col(m.column)} = ${m.from}::uuid WHERE "id" = ANY(${ids}) AND ${col(m.column)} = ${m.to}::uuid`;
    }
    if (changes.swapped.length) await swapProjects(tx, kept, gone, changes.swapped);
    for (const p of [...changes.patches].reverse()) {
      const now = await readRow(tx, p.model, p.id);
      // Only what is still as the join left it. Anything changed since then stays.
      const same = now && Object.entries(p.after).every(([k, v]) => plain(now[k]) === plain(v));
      if (same) await write(tx, p.model, p.id, p.before);
    }
    await tx.user.update({ where: { id: gone }, data: { mergedIntoId: null, deletedAt: null } });
    // A way of signing in that was first used after the join, with the other account's email.
    const { email } = await tx.user.findUniqueOrThrow({ where: { id: gone }, select: { email: true } });
    if (email) await tx.authIdentity.updateMany({ where: { userId: kept, email }, data: { userId: gone } });
    // Both sign in again, each to their own account.
    await tx.refreshToken.deleteMany({ where: { userId: { in: [kept, gone] } } });
    await tx.pushToken.deleteMany({ where: { userId: { in: [kept, gone] } } });
    await refreshUser(tx, kept);
    await refreshUser(tx, gone);
  }, LONG);

  await afterwards([kept, gone]);
  logger.info(`Joined accounts taken apart: ${gone} out of ${kept}`);
}
