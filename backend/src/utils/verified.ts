import { ClubType, Prisma, StudentVerifyStatus } from '@prisma/client';
import { prisma } from '../config/prisma';

// The verified tick on a Volunteer's profile picture. It always means a real check was made:
//  - they took part in person, or the head office checked them by hand (users.verifiedAt, set by volunteerVerificationService); or
//  - their student profile is verified (studentVerificationService) in their current university club.
// A confirmed sign-in email alone never gives it. This file is the one place that decides who gets the tick.

const CURRENT = { in: ['ACTIVE', 'SUSPENDED'] } satisfies Prisma.EnumMembershipStatusFilter;

/** Add to a user select or include as `memberships: verifiedMemberships` (and `verifiedAt: true` in a select), then ask isVerified(user). */
export const verifiedMemberships = {
  where: { status: CURRENT },
  select: { verifyStatus: true, club: { select: { type: true } } },
} satisfies Prisma.User$membershipsArgs;

type Membership = { verifyStatus: StudentVerifyStatus; club: { type: ClubType } };

/** `memberships` must hold the current (active or suspended) ones only. */
export function isVerified(user: { verifiedAt: Date | null; memberships: Membership[] } | null | undefined): boolean {
  if (!user) return false;
  return !!user.verifiedAt || user.memberships.some((m) => m.verifyStatus === 'VERIFIED' && m.club.type === 'UNIVERSITY');
}

/** The same rule as a filter. */
export const VERIFIED_USER = {
  OR: [{ verifiedAt: { not: null } }, { memberships: { some: { status: CURRENT, verifyStatus: 'VERIFIED', club: { type: 'UNIVERSITY' } } } }],
} satisfies Prisma.UserWhereInput;

/** For queries that already load other memberships: which of these Volunteers are verified. */
export async function verifiedIds(userIds: string[]): Promise<Set<string>> {
  if (!userIds.length) return new Set();
  const rows = await prisma.user.findMany({ where: { id: { in: userIds }, ...VERIFIED_USER }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}
