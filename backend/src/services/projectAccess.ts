import { prisma } from '../config/prisma';
import { PortalAccess } from './portalAccess';
import { ClubAlert, DistrictAlert, notifyClubLeaders, notifyDistrictTeam, notifyPortalUsers } from './notificationService';

// Who may see, run and review a project. A chapter project belongs to its chapter and
// its District Director. A national project has no chapter: ZeroPlastic National Movement
// organises it. The national team publishes it and approves its report, its project heads run it,
// and the District Directors of its assigned districts (optional) help on the ground.

/** Organiser of national projects. A name only: not a chapter, so nobody joins it and it has no ranking. */
export const NATIONAL_ORGANISER = 'ZeroPlastic National Movement';

/** Who organises the project: its chapter, or ZeroPlastic National Movement. */
export function organiserName(p: { club: { name: string } | null }): string {
  return p.club?.name ?? NATIONAL_ORGANISER;
}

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

/** Districts whose Directors look after the project. */
export function projectDistrictIds(p: ProjectScope): string[] {
  if (p.isNational) return p.districts.map((d) => d.districtId);
  return p.club ? [p.club.districtId] : [];
}

/** Approves the project and its report: the chapter's District Director; for a national project, only the national team. */
export function isProjectReviewer(access: PortalAccess, p: ProjectScope): boolean {
  return access.national || (!p.isNational && isProjectOverseer(access, p));
}

/** Looks after the project (sees it, approves its partners, can suspend it): also a national project's assigned District Directors. */
export function isProjectOverseer(access: PortalAccess, p: ProjectScope): boolean {
  return access.national || projectDistrictIds(p).some((d) => access.districtIds.includes(d));
}

/** Runs the project: chapter leaders, a national project's heads, or the national team. */
export function isProjectLeader(access: PortalAccess, p: ProjectScope): boolean {
  if (access.superAdmin) return true;
  if (p.isNational) return access.national || access.projectIds.includes(p.id);
  return !!p.clubId && access.clubIds.includes(p.clubId);
}

export function canSeeProject(access: PortalAccess, p: ProjectScope): boolean {
  return isProjectLeader(access, p) || isProjectOverseer(access, p);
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

/** National team and super admins. */
export async function nationalTeamIds(): Promise<string[]> {
  const users = await prisma.portalUser.findMany({
    where: { status: 'ACTIVE', OR: [{ isSuperAdmin: true }, { roles: { some: { scope: 'NATIONAL' } } }] },
    select: { id: true },
  });
  return users.map((u) => u.id);
}

/** Alerts whoever approves the project: its District Director, or the national team for a national project. */
export async function notifyProjectReviewers(p: ProjectScope, type: DistrictAlert, msg: Message) {
  if (p.isNational) return notifyPortalUsers(await nationalTeamIds(), type, msg);
  for (const districtId of projectDistrictIds(p)) await notifyDistrictTeam(districtId, type, msg);
}

/** Alerts everyone who looks after the project: its reviewers, plus a national project's assigned District Directors. */
export async function notifyProjectOverseers(p: ProjectScope, type: DistrictAlert, msg: Message) {
  await notifyProjectReviewers(p, type, msg);
  if (p.isNational) for (const districtId of projectDistrictIds(p)) await notifyDistrictTeam(districtId, type, msg);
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
