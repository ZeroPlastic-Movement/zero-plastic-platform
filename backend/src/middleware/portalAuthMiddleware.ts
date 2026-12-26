import { Request, Response, NextFunction } from 'express';
import { verifyPortalAccessToken, PortalAccessTokenPayload } from '../utils/jwt';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';
import { prisma } from '../config/prisma';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      portalUser?: PortalAccessTokenPayload;
    }
  }
}

/** Web portal routes only. Volunteer app tokens are rejected (different audience). */
export function authenticatePortal(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    next(new UnauthorizedError('Missing or malformed Authorization header'));
    return;
  }
  try {
    req.portalUser = verifyPortalAccessToken(header.slice('Bearer '.length));
    next();
  } catch {
    next(new UnauthorizedError('Invalid or expired access token'));
  }
}

/**
 * Super admin only. Checked against the account itself, not the sign-in token, so granting or
 * removing super admin access works at once (no need to sign out and in again).
 */
export function requireSuperAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.portalUser) {
    next(new UnauthorizedError('Please sign in again.'));
    return;
  }
  prisma.portalUser
    .findUnique({ where: { id: req.portalUser.sub }, select: { isSuperAdmin: true, status: true } })
    .then((u) => {
      if (!u || u.status !== 'ACTIVE' || !u.isSuperAdmin) {
        next(new ForbiddenError('Only the super admin can do this.'));
        return;
      }
      req.portalUser!.superAdmin = true;
      next();
    })
    .catch(next);
}

/** What a Social Media Manager uses: publishing, uploading its photos, signing in, and own alerts. */
const SOCIAL_MEDIA_PATHS = /^\/(auth|register|publishing|publication-posts|notifications|me)(\/|$)|^\/clubs\/sides\/?$/i;

/**
 * Keeps people whose only role is Social Media Manager to the Publish page (founder, 26 Dec 2026),
 * also for calls made outside the portal's own pages. Anyone with another role isn't limited.
 */
export function limitSocialMedia(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ') || SOCIAL_MEDIA_PATHS.test(req.path)) return next();
  if (/^\/media\/upload\/?$/i.test(req.path) && req.query.folder === 'publish-photos') return next();
  let sub: string;
  try {
    sub = verifyPortalAccessToken(header.slice('Bearer '.length)).sub;
  } catch {
    // The route itself answers for a missing or expired sign-in.
    return next();
  }
  prisma.portalUser
    .findUnique({ where: { id: sub }, select: { isSuperAdmin: true, roles: { select: { scope: true } } } })
    .then((u) => {
      const only = !!u && !u.isSuperAdmin && u.roles.length > 0 && u.roles.every((r) => r.scope === 'SOCIAL_MEDIA');
      next(only ? new ForbiddenError('A Social Media Manager can only use the Publish page.') : undefined);
    })
    .catch(next);
}
