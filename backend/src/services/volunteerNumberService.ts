import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { logger } from '../utils/logger';

// Volunteer numbers follow the order people joined the movement (29 Dec 2026). Every old app
// record has one, joined here or not, so a number is waiting when its owner signs in. Rules: docs/DECISIONS.md.

type Tx = Prisma.TransactionClient;

const DEMO_EMAIL = '.demo@example.org';
/** Office, demo and test logins in the old app's list aren't people. The migration has the same rule. */
const NOT_A_PERSON = '\\m(admin|demo|test)\\M';

/** 24 → "ZP-00024". */
export function formatVolunteerNumber(n: number | null | undefined): string | null {
  return n ? `ZP-${String(n).padStart(5, '0')}` : null;
}

/** "ZP-00024", "zp24" or "24" typed in a search box → 24. Longer digits are phone numbers. */
export function parseVolunteerNumber(q: string | null | undefined): number | null {
  const m = /^(?:zp[\s-]*)?(\d{1,6})$/i.exec((q ?? '').trim());
  return m && Number(m[1]) > 0 ? Number(m[1]) : null;
}

/** For the OR list of a Volunteer search. */
export function numberSearch(q: string | null | undefined): Array<{ volunteerNumber: number }> {
  const n = parseVolunteerNumber(q);
  return n ? [{ volunteerNumber: n }] : [];
}

/** Numbers for old records that have none yet (a newer file was imported). They go after everyone already numbered. */
export async function numberOldRecords(tx: Tx): Promise<void> {
  await tx.$executeRaw`
    UPDATE "old_app_volunteers" v SET "volunteerNumber" = x.n
    FROM (
      SELECT "id", nextval('"volunteer_number_seq"')::int AS n
      FROM (
        SELECT "id" FROM "old_app_volunteers"
        WHERE "volunteerNumber" IS NULL AND "erasedAt" IS NULL AND ("firstName" || ' ' || "lastName") !~* ${NOT_A_PERSON}
        ORDER BY "since" NULLS LAST, "id"
      ) waiting
    ) x WHERE x."id" = v."id"`;
}

/**
 * The account's number: the earliest of its old records, else its own, given once and kept.
 * Runs when details are finished and after any change to the linked old records.
 */
export async function refreshNumber(tx: Tx, userId: string): Promise<void> {
  // One at a time per account, so two requests can't give it two numbers.
  await tx.$queryRaw`SELECT 1 FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE`;
  const user = await tx.user.findUnique({ where: { id: userId }, select: { email: true, deletedAt: true, detailsCompletedAt: true, volunteerNumber: true, ownNumber: true } });
  if (!user || user.deletedAt || !user.detailsCompletedAt || user.email?.endsWith(DEMO_EMAIL)) return;
  const old = await tx.oldAppVolunteer.aggregate({ where: { userId, erasedAt: null }, _min: { volunteerNumber: true } });
  let ownNumber = user.ownNumber;
  let number = old._min.volunteerNumber ?? ownNumber;
  if (!number) {
    const [next] = await tx.$queryRaw<{ n: number }[]>`SELECT nextval('"volunteer_number_seq"')::int AS n`;
    number = ownNumber = next.n;
  }
  if (number !== user.volunteerNumber || ownNumber !== user.ownNumber) {
    await tx.user.update({ where: { id: userId }, data: { volunteerNumber: number, ownNumber } });
  }
}

/** After sign-up. Never breaks the caller: the next server start gives any number that is missing. */
export async function giveNumber(userId: string): Promise<void> {
  try {
    await prisma.$transaction((tx) => refreshNumber(tx, userId));
  } catch (err) {
    logger.error(`Volunteer number failed for ${userId}: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/** At server start: anyone who finished signing up without getting a number, earliest first. */
export async function giveMissingNumbers(): Promise<void> {
  const missing = await prisma.user.findMany({
    where: {
      volunteerNumber: null,
      deletedAt: null,
      detailsCompletedAt: { not: null },
      OR: [{ email: null }, { NOT: { email: { endsWith: DEMO_EMAIL } } }],
    },
    select: { id: true },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  for (const u of missing) await giveNumber(u.id);
  const [accounts, old] = await Promise.all([
    prisma.user.count({ where: { volunteerNumber: { not: null } } }),
    prisma.oldAppVolunteer.count({ where: { volunteerNumber: { not: null } } }),
  ]);
  logger.info(`Volunteer numbers: ${accounts} accounts, ${old} old records, ${missing.length} given now`);
}
