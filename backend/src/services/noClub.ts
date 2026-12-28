import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { ForbiddenError } from '../utils/errors';

// Volunteers who take part without a club: independent Volunteers, and school students whose
// school has no club yet. Both marks are on the profile and are cleared when they join a club.

export type NoClubState = 'INDEPENDENT' | 'SCHOOL_REQUESTED';

/** Profiles of Volunteers who can take part without a club. */
export const TAKES_PART_WITHOUT_CLUB = {
  OR: [{ independentAt: { not: null } }, { schoolSuggestionId: { not: null } }],
} satisfies Prisma.ProfileWhereInput;

/** The same, without those the head office suspended. */
export const ACTIVE_WITHOUT_CLUB = { AND: [TAKES_PART_WITHOUT_CLUB, { noClubSuspendedAt: null }] } satisfies Prisma.ProfileWhereInput;

/** Finished sign-up and in no club now. */
export const WITHOUT_CLUB = {
  deletedAt: null,
  detailsCompletedAt: { not: null },
  memberships: { none: { status: { in: ['ACTIVE', 'SUSPENDED'] } } },
} satisfies Prisma.UserWhereInput;

/** Cleared from the profile when someone joins a club: the club's membership says it all from then on. */
export const NOW_IN_A_CLUB = { independentAt: null, schoolSuggestionId: null, noClubSuspendedAt: null, noClubSuspendReason: null, noClubSuspendedById: null } as const;

export function noClubState(profile: { independentAt: Date | null; schoolSuggestionId: string | null } | null | undefined): NoClubState | null {
  if (profile?.schoolSuggestionId) return 'SCHOOL_REQUESTED';
  return profile?.independentAt ? 'INDEPENDENT' : null;
}

export async function noClubStateOf(userId: string): Promise<NoClubState | null> {
  return noClubState(await prisma.profile.findUnique({ where: { userId }, select: { independentAt: true, schoolSuggestionId: true } }));
}

/** Stops someone without a club whom the head office suspended. */
export async function requireNotSuspended(userId: string) {
  const suspended = await prisma.profile.count({ where: { userId, noClubSuspendedAt: { not: null } } });
  if (suspended) throw new ForbiddenError('Your account is suspended. Please contact the ZeroPlastic head office.');
}
