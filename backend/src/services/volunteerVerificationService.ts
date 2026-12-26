import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { logger } from '../utils/logger';
import { VERIFIED_USER } from '../utils/verified';
import { notifyVolunteers } from './notificationService';

// Verified Volunteers (founder, 26 Dec 2026; docs/DECISIONS.md). A Volunteer is unverified until they have
// checked in at 3 different in-person projects. People from before that rule were verified once, by the
// migration, with 100 marks and a check-in; an old app record linked later gets the same treatment.

export const CHECK_INS_NEEDED = 3;
export const PAST_MARKS_NEEDED = 100;

/** Projects each Volunteer checked in at: at the location, or marked as here by a leader when the GPS was weak. */
async function checkInCounts(userIds: string[]): Promise<Map<string, number>> {
  const rows = await prisma.$queryRaw<{ userId: string; n: number }[]>`
    SELECT a."userId", COUNT(*)::int AS n FROM "attendances" a
    JOIN "projects" p ON p."id" = a."projectId" AND p."format" = 'IN_PERSON' AND p."status" = 'APPROVED'
    WHERE a."userId" = ANY(${userIds}::uuid[])
      AND NOT EXISTS (SELECT 1 FROM "attendance_fixes" f WHERE f."projectId" = a."projectId" AND f."userId" = a."userId" AND f."status" = 'NO_SHOW')
    GROUP BY a."userId"`;
  return new Map(rows.map((r) => [r.userId, r.n]));
}

const NOT_VERIFIED = { verifiedAt: null, verifiedMethod: null, verifiedNote: null } satisfies Prisma.UserUpdateManyMutationInput;

/** After a check-in, or anything that makes one count or not count. Never breaks the caller. */
export async function refreshCheckIns(userIds: string[]): Promise<void> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return;
  try {
    const counts = await checkInCounts(ids);
    const reached = ids.filter((id) => (counts.get(id) ?? 0) >= CHECK_INS_NEEDED);
    const short = ids.filter((id) => !reached.includes(id));
    if (short.length) await prisma.user.updateMany({ where: { id: { in: short }, verifiedMethod: 'CHECK_INS' }, data: NOT_VERIFIED });
    for (const id of reached) {
      const done = await prisma.user.updateMany({
        where: { id, verifiedAt: null, deletedAt: null },
        data: { verifiedAt: new Date(), verifiedMethod: 'CHECK_INS', verifiedNote: `Checked in at ${CHECK_INS_NEEDED} projects.` },
      });
      if (done.count) {
        await notifyVolunteers([id], 'MEMBERSHIP_UPDATE', {
          title: 'You’re a verified Volunteer',
          body: `You’ve checked in at ${CHECK_INS_NEEDED} projects, so your profile now has the verified tick.`,
          link: 'profile',
        });
      }
    }
  } catch (err) {
    logger.error(`Verified Volunteers refresh failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** Everyone who checked in at a project that was suspended, cancelled or given back. */
export async function refreshProjectCheckIns(projectId: string): Promise<void> {
  const rows = await prisma.attendance.findMany({ where: { projectId }, select: { userId: true } });
  await refreshCheckIns(rows.map((r) => r.userId));
}

/** After an old app record is linked, unlinked or corrected. Never breaks the caller. */
export async function refreshOldRecords(userIds: string[]): Promise<void> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return;
  try {
    const rows = await prisma.oldAppEntry.findMany({
      where: { userId: { in: ids }, excluded: false },
      select: { userId: true, points: true, duplicate: true, checkedIn: true, checkedOut: true },
    });
    const undo: string[] = [];
    for (const id of ids) {
      const own = rows.filter((r) => r.userId === id);
      // One project on two old records: its marks count once, but a check-in on either one is a check-in.
      const marks = Math.round(own.reduce((s, r) => s + (r.duplicate ? 0 : Number(r.points)), 0) * 100) / 100;
      if (marks >= PAST_MARKS_NEEDED && own.some((r) => r.checkedIn || r.checkedOut)) {
        await prisma.user.updateMany({
          where: { id, verifiedAt: null, deletedAt: null },
          data: {
            verifiedAt: new Date(),
            verifiedMethod: 'PAST_MARKS',
            verifiedNote: `Verified from old app records: ${Math.floor(marks).toLocaleString('en-US')} marks and at least one project check-in.`,
          },
        });
      } else {
        undo.push(id);
      }
    }
    if (undo.length) await undoPastMarks(undo);
  } catch (err) {
    logger.error(`Verified Volunteers refresh from old records failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** The old records no longer carry it: keep it only when the marks in this app do, else fall back to the check-ins. */
async function undoPastMarks(userIds: string[]) {
  const users = await prisma.user.findMany({ where: { id: { in: userIds }, verifiedMethod: 'PAST_MARKS' }, select: { id: true } });
  if (!users.length) return;
  const ids = users.map((u) => u.id);
  const { addedTotals } = await import('./pointsService');
  const [totals, counts, old] = await Promise.all([
    addedTotals(ids),
    checkInCounts(ids),
    prisma.oldAppEntry.findMany({
      where: { userId: { in: ids }, excluded: false, OR: [{ checkedIn: true }, { checkedOut: true }] },
      select: { userId: true },
    }),
  ]);
  const came = new Set(old.map((o) => o.userId));
  const lost = ids.filter((id) => (totals.get(id)?.points ?? 0) < PAST_MARKS_NEEDED || !(came.has(id) || counts.get(id)));
  if (!lost.length) return;
  await prisma.user.updateMany({ where: { id: { in: lost } }, data: NOT_VERIFIED });
  await refreshCheckIns(lost);
}

/** For the Volunteer's own profile and the portal: verified or not, why, and how far they are. */
export async function verificationOf(userId: string) {
  const [user, counts] = await Promise.all([
    prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        verifiedAt: true,
        verifiedMethod: true,
        verifiedNote: true,
        memberships: { where: { status: { in: ['ACTIVE', 'SUSPENDED'] }, verifyStatus: 'VERIFIED', club: { type: 'UNIVERSITY' } }, select: { verifiedAt: true }, take: 1 },
      },
    }),
    checkInCounts([userId]),
  ]);
  const student = user.memberships[0];
  return {
    verified: !!user.verifiedAt || !!student,
    method: user.verifiedMethod ?? (student ? ('STUDENT' as const) : null),
    verifiedAt: user.verifiedAt ?? student?.verifiedAt ?? null,
    note: user.verifiedAt ? user.verifiedNote : student ? 'Verified student profile.' : null,
    checkIns: counts.get(userId) ?? 0,
    checkInsNeeded: CHECK_INS_NEEDED,
  };
}

/** One line in the server log at start: numbers only. */
export async function logVerifiedCounts(): Promise<void> {
  const real = { deletedAt: null, NOT: { email: { endsWith: '.demo@example.org' } } } satisfies Prisma.UserWhereInput;
  const [all, verified, past, checkIns] = await Promise.all([
    prisma.user.count({ where: real }),
    prisma.user.count({ where: { AND: [real, VERIFIED_USER] } }),
    prisma.user.count({ where: { ...real, verifiedMethod: 'PAST_MARKS' } }),
    prisma.user.count({ where: { ...real, verifiedMethod: 'CHECK_INS' } }),
  ]);
  logger.info(`Verified Volunteers: ${verified} of ${all} (past marks ${past}, check-ins ${checkIns}, student profile only ${verified - past - checkIns})`);
}
