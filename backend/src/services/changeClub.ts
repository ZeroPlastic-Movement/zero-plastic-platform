import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { ConflictError } from '../utils/errors';
import { notifyClubLeaders } from './notificationService';
import { currentTerm } from './positionService';

// A Volunteer changes club themselves in the app (founder, 27 Dec 2026). Their marks, gems, history,
// project roles and the projects they said yes to stay. What belongs to the club they leave ends:
// Exco and board positions of this year and later, because officials must be Volunteers of that club.

type Tx = Prisma.TransactionClient;

/** The club someone is leaving. */
export type CurrentClub = { id: string; clubId: string; clubName: string };

export async function leaveClub(tx: Tx, userId: string, from: CurrentClub, reason: string) {
  const now = new Date();
  // Only while it's still their club: a second tap, or a leader suspending them meanwhile, stops here.
  const { count } = await tx.clubMembership.updateMany({ where: { id: from.id, status: 'ACTIVE' }, data: { status: 'LEFT', endedAt: now, reason } });
  if (!count) throw new ConflictError('Your club has just changed. Please open the app again.');
  await tx.clubPosition.updateMany({
    where: { userId, clubId: from.clubId, term: { gte: currentTerm(now) }, status: { not: 'REMOVED' } },
    data: { status: 'REMOVED', reason, endedAt: now },
  });
}

/** Coming back to a university club where they were already a verified student: they don't verify again. */
export async function earlierVerification(tx: Tx, userId: string, clubId: string) {
  const before = await tx.clubMembership.findFirst({
    where: { userId, clubId, status: 'LEFT', verifyStatus: 'VERIFIED' },
    orderBy: { endedAt: 'desc' },
    select: { verifyStatus: true, verifyMethod: true, studentId: true, verifiedAt: true, verifiedById: true, verifyReason: true },
  });
  return before ?? {};
}

/** The leaders of the club they left see it in their notifications. */
export async function tellOldClub(userId: string, from: CurrentClub, did: string) {
  const who = (await prisma.profile.findUnique({ where: { userId }, select: { name: true } }))?.name ?? 'A volunteer';
  await notifyClubLeaders(from.clubId, 'VOLUNTEER_JOINED', {
    title: 'A Volunteer left your club',
    body: `${who} ${did}.`,
    link: `/volunteers/view/?clubId=${from.clubId}&id=${from.id}`,
  });
}
