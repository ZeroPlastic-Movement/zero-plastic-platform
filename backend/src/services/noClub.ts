import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';

// Volunteers who take part without a club: independent Volunteers, and school students whose
// school has no club yet. Both marks are on the profile and are cleared when they join a club.

export type NoClubState = 'INDEPENDENT' | 'SCHOOL_REQUESTED';

/** Profiles of Volunteers who can take part without a club. */
export const TAKES_PART_WITHOUT_CLUB = {
  OR: [{ independentAt: { not: null } }, { schoolSuggestionId: { not: null } }],
} satisfies Prisma.ProfileWhereInput;

export function noClubState(profile: { independentAt: Date | null; schoolSuggestionId: string | null } | null | undefined): NoClubState | null {
  if (profile?.schoolSuggestionId) return 'SCHOOL_REQUESTED';
  return profile?.independentAt ? 'INDEPENDENT' : null;
}

export async function noClubStateOf(userId: string): Promise<NoClubState | null> {
  return noClubState(await prisma.profile.findUnique({ where: { userId }, select: { independentAt: true, schoolSuggestionId: true } }));
}
