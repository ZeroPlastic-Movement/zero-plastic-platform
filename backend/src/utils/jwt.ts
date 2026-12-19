import jwt, { SignOptions } from 'jsonwebtoken';
import crypto from 'crypto';
import { env } from '../config/env';

// Volunteer (mobile app) and portal (web) tokens are kept apart by audience:
// a volunteer token is never accepted by portal routes, and the other way round.
export const VOLUNTEER_AUDIENCE = 'zp-volunteer';
export const PORTAL_AUDIENCE = 'zp-portal';

export interface AccessTokenPayload {
  sub: string;
  roles: string[];
}

export interface PortalAccessTokenPayload {
  sub: string;
  superAdmin: boolean;
}

export interface RefreshTokenPayload {
  sub: string;
}

function sign(payload: object, secret: string, audience: string, expiresIn: string): string {
  // jti keeps two tokens issued in the same second distinct (refresh tokens are stored by hash).
  return jwt.sign({ ...payload, jti: crypto.randomUUID() }, secret, { audience, expiresIn } as SignOptions);
}

function verify<T>(token: string, secret: string, audience: string): T {
  return jwt.verify(token, secret, { audience }) as T;
}

export function signAccessToken(payload: AccessTokenPayload): string {
  return sign(payload, env.jwt.accessSecret, VOLUNTEER_AUDIENCE, env.jwt.accessExpiresIn);
}

export function signRefreshToken(payload: RefreshTokenPayload): string {
  return sign(payload, env.jwt.refreshSecret, VOLUNTEER_AUDIENCE, env.jwt.refreshExpiresIn);
}

export function verifyAccessToken(token: string): AccessTokenPayload {
  return verify<AccessTokenPayload>(token, env.jwt.accessSecret, VOLUNTEER_AUDIENCE);
}

export function verifyRefreshToken(token: string): RefreshTokenPayload {
  return verify<RefreshTokenPayload>(token, env.jwt.refreshSecret, VOLUNTEER_AUDIENCE);
}

export function signPortalAccessToken(payload: PortalAccessTokenPayload): string {
  return sign(payload, env.jwt.accessSecret, PORTAL_AUDIENCE, env.jwt.portalAccessExpiresIn);
}

export function signPortalRefreshToken(payload: RefreshTokenPayload): string {
  return sign(payload, env.jwt.refreshSecret, PORTAL_AUDIENCE, env.jwt.portalRefreshExpiresIn);
}

export function verifyPortalAccessToken(token: string): PortalAccessTokenPayload {
  return verify<PortalAccessTokenPayload>(token, env.jwt.accessSecret, PORTAL_AUDIENCE);
}

export function verifyPortalRefreshToken(token: string): RefreshTokenPayload {
  return verify<RefreshTokenPayload>(token, env.jwt.refreshSecret, PORTAL_AUDIENCE);
}

/** One-way hash used to store codes and tokens at rest. Never store either raw. */
export function hashToken(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

/** Random URL-safe secret for one-time links (password set/reset). */
export function randomToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}
