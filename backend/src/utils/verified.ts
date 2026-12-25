import { ClubType, Prisma, StudentVerifyStatus } from '@prisma/client';
import { prisma } from '../config/prisma';

// The verified tick on a Volunteer's profile picture. It always means a real check was made:
// today that is a verified student profile (studentVerificationService) in their current
// university club. A confirmed sign-in email alone never gives it. This file is the one place
// that decides who gets the tick.

/** Add to a user select or include as `memberships: verifiedMemberships`, then ask isVerified(user). */
export const verifiedMemberships = {
  where: { status: { in: ['ACTIVE', 'SUSPENDED'] } },
  select: { verifyStatus: true, club: { select: { type: true } } },
} satisfies Prisma.User$membershipsArgs;

type Membership = { verifyStatus: StudentVerifyStatus; club: { type: ClubType } };

/** `memberships` must hold the current (active or suspended) ones only. */
export function isVerified(user: { memberships: Membership[] } | null | undefined): boolean {
  return !!user?.memberships.some((m) => m.verifyStatus === 'VERIFIED' && m.club.type === 'UNIVERSITY');
}

/** For queries that already load other memberships: which of these Volunteers are verified. */
export async function verifiedIds(userIds: string[]): Promise<Set<string>> {
  if (!userIds.length) return new Set();
  const rows = await prisma.clubMembership.findMany({
    where: { userId: { in: userIds }, status: { in: ['ACTIVE', 'SUSPENDED'] }, verifyStatus: 'VERIFIED', club: { type: 'UNIVERSITY' } },
    select: { userId: true },
  });
  return new Set(rows.map((r) => r.userId));
}
