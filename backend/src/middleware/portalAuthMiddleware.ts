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
    next(new UnauthorizedError('Authentication required'));
    return;
  }
  prisma.portalUser
    .findUnique({ where: { id: req.portalUser.sub }, select: { isSuperAdmin: true, status: true } })
    .then((u) => {
      if (!u || u.status !== 'ACTIVE' || !u.isSuperAdmin) {
        next(new ForbiddenError('Only the super admin can do this'));
        return;
      }
      req.portalUser!.superAdmin = true;
      next();
    })
    .catch(next);
}
