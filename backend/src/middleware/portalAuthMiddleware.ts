import { Request, Response, NextFunction } from 'express';
import { verifyPortalAccessToken, PortalAccessTokenPayload } from '../utils/jwt';
import { ForbiddenError, UnauthorizedError } from '../utils/errors';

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

export function requireSuperAdmin(req: Request, _res: Response, next: NextFunction): void {
  if (!req.portalUser) {
    next(new UnauthorizedError('Authentication required'));
    return;
  }
  if (!req.portalUser.superAdmin) {
    next(new ForbiddenError('Only the super admin can do this'));
    return;
  }
  next();
}
