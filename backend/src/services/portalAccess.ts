import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../utils/errors';

/** Club roles with Coordinator access: the Coordinator, and the university's Advisor (same access, that club only). */
export const COORDINATOR_ACCESS = { OR: [{ isCoordinator: true }, { isAdvisor: true }] } satisfies Prisma.PortalRoleWhereInput;

/** What a portal user may manage, loaded from their roles on each request. */
export interface PortalAccess {
  portalUserId: string;
  superAdmin: boolean;
  national: boolean;
  clubIds: string[];
  districtIds: string[];
  /** National projects this person heads (project head login). */
  projectIds: string[];
  /** Publishes finished projects: Social Media Managers and super admins. */
  publisher: boolean;
}

export async function loadPortalAccess(portalUserId: string): Promise<PortalAccess> {
  const user = await prisma.portalUser.findUnique({ where: { id: portalUserId }, include: { roles: true } });
  if (!user || user.status !== 'ACTIVE') {
    throw new UnauthorizedError('We couldn’t find an active portal account.');
  }
  const own = user.roles.filter((r) => r.scope === 'CLUB' && r.scopeId).map((r) => r.scopeId!);
  return {
    portalUserId,
    superAdmin: user.isSuperAdmin,
    national: user.isSuperAdmin || user.roles.some((r) => r.scope === 'NATIONAL'),
    clubIds: [...new Set([...own, ...(await districtClubReach(user.roles))])],
    districtIds: user.roles.filter((r) => r.scope === 'DISTRICT' && r.scopeId).map((r) => r.scopeId!),
    projectIds: user.roles.filter((r) => r.scope === 'PROJECT' && r.scopeId).map((r) => r.scopeId!),
    publisher: user.isSuperAdmin || user.roles.some((r) => r.scope === 'SOCIAL_MEDIA'),
  };
}

/**
 * A district club runs the other clubs of its district (product owner, 20 Dec 2026): its
 * President and Coordinator also lead every chapter in that district. Advisors never get this reach.
 */
export async function districtClubReach(roles: Array<{ scope: string; scopeId: string | null; isClubAdmin: boolean; isCoordinator: boolean }>) {
  const ids = roles.filter((r) => r.scope === 'CLUB' && r.scopeId && (r.isClubAdmin || r.isCoordinator)).map((r) => r.scopeId!);
  if (!ids.length) return [];
  const led = await prisma.club.findMany({ where: { id: { in: ids }, type: 'DISTRICT', deletedAt: null }, select: { id: true, districtId: true } });
  if (!led.length) return [];
  // Only the district's own club (the first district club, made with the district) runs the other clubs there.
  const districtIds: string[] = [];
  for (const c of led) {
    const first = await prisma.club.findFirst({ where: { districtId: c.districtId, type: 'DISTRICT', deletedAt: null }, orderBy: { createdAt: 'asc' }, select: { id: true } });
    if (first?.id === c.id) districtIds.push(c.districtId);
  }
  if (!districtIds.length) return [];
  const clubs = await prisma.club.findMany({ where: { districtId: { in: districtIds }, deletedAt: null }, select: { id: true } });
  return clubs.map((c) => c.id);
}

/**
 * The two sides of every club list in the portal: the clubs the super admin marked active, and all
 * the others (pending, or deactivated). Without a side a list covers every club.
 */
export type ClubSide = 'active' | 'pending';

export function clubSideWhere(side?: ClubSide): Prisma.ClubWhereInput {
  const active: Prisma.ClubWhereInput = { performing: true, status: 'ACTIVE' };
  if (!side) return {};
  return side === 'active' ? active : { NOT: active };
}

/** Projects run by the clubs of one side. National projects have no club and count as active. */
export function projectSideWhere(side?: ClubSide): Prisma.ProjectWhereInput {
  if (!side) return {};
  const club: Prisma.ProjectWhereInput = { club: { is: clubSideWhere(side) } };
  return side === 'active' ? { OR: [{ clubId: null }, club] } : club;
}

/** Who is told which clubs are active: the national team, District Directors and Social Media Managers, not club leaders. */
export function seesClubSides(access: PortalAccess): boolean {
  return access.national || access.districtIds.length > 0 || access.publisher;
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
  if (!club) throw new NotFoundError('Chapter not found.');
  if (!canManageClub(access, club)) throw new ForbiddenError('You can only manage your own chapter.');
  return club;
}

/**
 * Letters and gem claims of Volunteers without a club (no `clubId`) belong to the head office: the
 * national team and super admins. All others belong to the club, as in requireManagedClub.
 */
export async function requireClubOrHeadOffice(access: PortalAccess, clubId: string | null) {
  if (clubId) await requireManagedClub(access, clubId);
  else if (!access.national) throw new ForbiddenError('Only the head office handles requests from Volunteers without a club.');
}

export async function requireDistrictClub(access: PortalAccess, clubId: string) {
  const club = await prisma.club.findFirst({ where: { id: clubId, deletedAt: null } });
  if (!club) throw new NotFoundError('Chapter not found.');
  if (!isDistrictLevel(access, club.districtId)) {
    throw new ForbiddenError('Only the District Director can do this.');
  }
  return club;
}

/** The chapter's coordinator or advisor, or its District Director / national team / super admin. */
export async function isCoordinatorOrAbove(access: PortalAccess, club: { id: string; districtId: string }) {
  if (isDistrictLevel(access, club.districtId)) return true;
  const role = await prisma.portalRole.findFirst({
    where: { portalUserId: access.portalUserId, scope: 'CLUB', scopeId: club.id, ...COORDINATOR_ACCESS },
    select: { id: true },
  });
  return !!role;
}

export async function requireCoordinatorClub(access: PortalAccess, clubId: string) {
  const club = await requireManagedClub(access, clubId);
  if (!(await isCoordinatorOrAbove(access, club))) {
    throw new ForbiddenError('Only the chapter’s coordinator, its advisor or the District Director can do this.');
  }
  return club;
}
