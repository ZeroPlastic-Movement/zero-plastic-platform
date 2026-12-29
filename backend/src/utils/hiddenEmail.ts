import { prisma } from '../config/prisma';

/** Apple's "Hide My Email": a made-up address that forwards to the person's real one. */
export function isAppleHiddenEmail(email: string | null | undefined): boolean {
  return !!email && email.toLowerCase().endsWith('@privaterelay.appleid.com');
}

/**
 * Signed in with Apple or Google without a normal email, so the app may ask for one (never required).
 * Not when an account joined into this one has a normal email: that one already opens this account.
 */
export async function needsEmail(user: { id: string; email: string | null }): Promise<boolean> {
  if (user.email && !isAppleHiddenEmail(user.email)) return false;
  const joined = await prisma.user.findMany({ where: { mergedIntoId: user.id, email: { not: null } }, select: { email: true } });
  return joined.every((j) => isAppleHiddenEmail(j.email));
}
