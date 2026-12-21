import { OAuth2Client } from 'google-auth-library';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { env } from '../config/env';
import { UnauthorizedError } from '../utils/errors';

/** What we keep from a verified Google or Apple sign-in. */
export interface VerifiedIdentity {
  providerUserId: string;
  email: string | null;
  emailVerified: boolean;
  name: string | null;
}

const googleClient = new OAuth2Client();

export async function verifyGoogleIdToken(idToken: string): Promise<VerifiedIdentity> {
  if (env.google.clientIds.length === 0) {
    throw new UnauthorizedError('Google sign-in isn’t available right now. Please sign in another way.');
  }
  try {
    const ticket = await googleClient.verifyIdToken({ idToken, audience: env.google.clientIds });
    const payload = ticket.getPayload();
    if (!payload?.sub) throw new Error('missing sub');
    return {
      providerUserId: payload.sub,
      email: payload.email?.toLowerCase() ?? null,
      emailVerified: payload.email_verified === true,
      name: payload.name ?? null,
    };
  } catch {
    throw new UnauthorizedError('We couldn’t verify your Google sign-in. Please try again.');
  }
}

const APPLE_ISSUER = 'https://appleid.apple.com';
const appleKeys = createRemoteJWKSet(new URL(`${APPLE_ISSUER}/auth/keys`));

export async function verifyAppleIdentityToken(identityToken: string): Promise<VerifiedIdentity> {
  if (env.apple.clientIds.length === 0) {
    throw new UnauthorizedError('Apple sign-in isn’t available right now. Please sign in another way.');
  }
  try {
    const { payload } = await jwtVerify(identityToken, appleKeys, {
      issuer: APPLE_ISSUER,
      audience: env.apple.clientIds,
    });
    if (!payload.sub) throw new Error('missing sub');
    const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
    const verified = payload.email_verified === true || payload.email_verified === 'true';
    // Apple only sends the person's name to the app on first sign-in, not in the token.
    return { providerUserId: payload.sub, email, emailVerified: verified, name: null };
  } catch {
    throw new UnauthorizedError('We couldn’t verify your Apple sign-in. Please try again.');
  }
}
