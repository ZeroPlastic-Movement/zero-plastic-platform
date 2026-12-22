import { Prisma } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { PortalAccess } from '../portalAccess';
import { isProjectLeader, isProjectOverseer } from '../projectAccess';
import { ForbiddenError, NotFoundError } from '../../utils/errors';
import { zpersRoles, ZpersRoles } from './common';

// Loads a project for the Excellence screens and works out how this portal user sees it.

export const excellenceInclude = {
  club: { select: { id: true, name: true, type: true, university: true, districtId: true, district: { select: { id: true, name: true } } } },
  districts: { select: { districtId: true, district: { select: { id: true, name: true } } } },
  partners: { where: { status: 'APPROVED' as const }, orderBy: { sortOrder: 'asc' as const } },
  committee: { orderBy: { sortOrder: 'asc' as const }, include: { user: { select: { id: true, profile: { select: { name: true } } } } } },
} satisfies Prisma.ProjectInclude;

export type ExcellenceProject = Prisma.ProjectGetPayload<{ include: typeof excellenceInclude }>;

/**
 * LEADER: runs the project (chapter leaders / project heads). NATIONAL: national team.
 * PANEL: an evaluator assigned to it, or a moderator. DISTRICT: its District Director (read only,
 * no restricted files or finance tables).
 */
export type ViewLevel = 'LEADER' | 'NATIONAL' | 'PANEL' | 'DISTRICT';

export interface Viewer {
  project: ExcellenceProject;
  level: ViewLevel;
  roles: ZpersRoles;
  leader: boolean;
  /** Can see restricted files, finance tables and evaluation details. */
  privileged: boolean;
}

export async function loadProject(projectId: string): Promise<ExcellenceProject> {
  const project = await prisma.project.findFirst({ where: { id: projectId, deletedAt: null }, include: excellenceInclude });
  if (!project) throw new NotFoundError('Project not found.');
  return project;
}

export async function isAssignedEvaluator(portalUserId: string, projectId: string): Promise<boolean> {
  const a = await prisma.evaluatorAssignment.findFirst({
    where: { portalUserId, status: { not: 'REMOVED' }, evaluation: { projectId } },
    select: { id: true },
  });
  return !!a;
}

export async function viewerFor(access: PortalAccess, projectId: string): Promise<Viewer> {
  const project = await loadProject(projectId);
  const roles = await zpersRoles(access);
  const leader = isProjectLeader(access, project);
  let level: ViewLevel | null = null;
  if (roles.admin) level = 'NATIONAL';
  else if (leader) level = 'LEADER';
  else if ((roles.evaluator && (await isAssignedEvaluator(access.portalUserId, projectId))) || roles.moderator) level = 'PANEL';
  else if (isProjectOverseer(access, project)) level = 'DISTRICT';
  if (!level) throw new ForbiddenError('You can’t see this project’s Excellence report.');
  if (project.status === 'DRAFT' && !leader) throw new NotFoundError('Project not found.');
  return { project, level, roles, leader, privileged: level !== 'DISTRICT' };
}
