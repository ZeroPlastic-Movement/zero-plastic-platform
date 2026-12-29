/** Apple's "Hide My Email": a made-up address that forwards to the person's real one. */
export function isAppleHiddenEmail(email: string | null | undefined): boolean {
  return !!email && email.toLowerCase().endsWith('@privaterelay.appleid.com');
}

/** Signed in with Apple or Google without a normal email, so the app may ask for one (never required). */
export function needsEmail(email: string | null | undefined): boolean {
  return !email || isAppleHiddenEmail(email);
}
