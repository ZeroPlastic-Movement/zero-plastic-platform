import { prisma } from '../config/prisma';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../utils/errors';

/** What a portal user may manage, loaded from their roles on each request. */
export interface PortalAccess {
  portalUserId: string;
  superAdmin: boolean;
  national: boolean;
  clubIds: string[];
  districtIds: string[];
  /** National projects this person heads (project head login). */
  projectIds: string[];
}

export async function loadPortalAccess(portalUserId: string): Promise<PortalAccess> {
  const user = await prisma.portalUser.findUnique({ where: { id: portalUserId }, include: { roles: true } });
  if (!user || user.status !== 'ACTIVE') {
    throw new UnauthorizedError('Portal account not found or disabled');
  }
  return {
    portalUserId,
    superAdmin: user.isSuperAdmin,
    national: user.isSuperAdmin || user.roles.some((r) => r.scope === 'NATIONAL'),
    clubIds: user.roles.filter((r) => r.scope === 'CLUB' && r.scopeId).map((r) => r.scopeId!),
    districtIds: user.roles.filter((r) => r.scope === 'DISTRICT' && r.scopeId).map((r) => r.scopeId!),
    projectIds: user.roles.filter((r) => r.scope === 'PROJECT' && r.scopeId).map((r) => r.scopeId!),
  };
}

export function isDistrictLevel(access: PortalAccess, districtId: string): boolean {
  return access.national || access.districtIds.includes(districtId);
}

export function canManageClub(access: PortalAccess, club: { id: string; districtId: string }): boolean {
  return isDistrictLevel(access, club.districtId) || access.clubIds.includes(club.id);
}

/** Loads a (not deleted) club the portal user may manage, or throws 404/403. */
export async function requireManagedClub(access: PortalAccess, clubId: string) {
  const club = await prisma.club.findFirst({ where: { id: clubId, deletedAt: null } });
  if (!club) throw new NotFoundError('Chapter not found');
  if (!canManageClub(access, club)) throw new ForbiddenError('You can only manage your own chapter');
  return club;
}

export async function requireDistrictClub(access: PortalAccess, clubId: string) {
  const club = await prisma.club.findFirst({ where: { id: clubId, deletedAt: null } });
  if (!club) throw new NotFoundError('Chapter not found');
  if (!isDistrictLevel(access, club.districtId)) {
    throw new ForbiddenError('Only the District Director can do this');
  }
  return club;
}

/** The chapter's coordinator, or its District Director / national team / super admin. */
export async function isCoordinatorOrAbove(access: PortalAccess, club: { id: string; districtId: string }) {
  if (isDistrictLevel(access, club.districtId)) return true;
  const role = await prisma.portalRole.findFirst({
    where: { portalUserId: access.portalUserId, scope: 'CLUB', scopeId: club.id, isCoordinator: true },
    select: { id: true },
  });
  return !!role;
}

export async function requireCoordinatorClub(access: PortalAccess, clubId: string) {
  const club = await requireManagedClub(access, clubId);
  if (!(await isCoordinatorOrAbove(access, club))) {
    throw new ForbiddenError('Only the chapter’s coordinator or the District Director can do this');
  }
  return club;
}
