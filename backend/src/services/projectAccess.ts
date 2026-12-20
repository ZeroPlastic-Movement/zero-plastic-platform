import { prisma } from '../config/prisma';
import { PortalAccess } from './portalAccess';
import { ClubAlert, DistrictAlert, notifyClubLeaders, notifyDistrictTeam, notifyPortalUsers } from './notificationService';

// Who may see, run and review a project. A chapter project belongs to its chapter and
// its District Director. A national project has no chapter: its project heads run it
// and the District Directors of its assigned districts approve it.

export interface ProjectScope {
  id: string;
  clubId: string | null;
  isNational: boolean;
  club: { districtId: string } | null;
  districts: Array<{ districtId: string }>;
}

/** Prisma include that loads what these checks need. */
export const scopeInclude = {
  club: { select: { id: true, name: true, type: true, districtId: true, district: { select: { id: true, name: true } } } },
  districts: { select: { districtId: true, district: { select: { id: true, name: true } } } },
} as const;

/** Districts whose Directors review the project. */
export function reviewDistrictIds(p: ProjectScope): string[] {
  if (p.isNational) return p.districts.map((d) => d.districtId);
  return p.club ? [p.club.districtId] : [];
}

export function isProjectReviewer(access: PortalAccess, p: ProjectScope): boolean {
  return access.national || reviewDistrictIds(p).some((d) => access.districtIds.includes(d));
}

/** Runs the project: chapter leaders, a national project's heads, or the national team. */
export function isProjectLeader(access: PortalAccess, p: ProjectScope): boolean {
  if (access.superAdmin) return true;
  if (p.isNational) return access.national || access.projectIds.includes(p.id);
  return !!p.clubId && access.clubIds.includes(p.clubId);
}

export function canSeeProject(access: PortalAccess, p: ProjectScope): boolean {
  return isProjectLeader(access, p) || isProjectReviewer(access, p);
}

/** Portal users who head a national project. */
export async function projectHeadIds(projectId: string): Promise<string[]> {
  const roles = await prisma.portalRole.findMany({
    where: { scope: 'PROJECT', scopeId: projectId, portalUser: { status: 'ACTIVE' } },
    select: { portalUserId: true },
  });
  return roles.map((r) => r.portalUserId);
}

type Message = { title: string; body: string; link?: string };

/** Alerts whoever runs the project: the chapter's leaders, or a national project's heads. */
export async function notifyProjectLeaders(p: ProjectScope, type: ClubAlert, msg: Message) {
  if (p.clubId) return notifyClubLeaders(p.clubId, type, msg);
  return notifyPortalUsers(await projectHeadIds(p.id), type, msg);
}

/** Alerts the District Directors who review the project. */
export async function notifyProjectReviewers(p: ProjectScope, type: DistrictAlert, msg: Message) {
  for (const districtId of reviewDistrictIds(p)) await notifyDistrictTeam(districtId, type, msg);
}

/** Prisma filter: projects this portal user may see. */
export function visibleProjectsWhere(access: PortalAccess) {
  if (access.national) return {};
  return {
    OR: [
      { clubId: { in: access.clubIds } },
      { club: { districtId: { in: access.districtIds } } },
      { id: { in: access.projectIds } },
      { isNational: true, districts: { some: { districtId: { in: access.districtIds } } } },
    ],
  };
}
