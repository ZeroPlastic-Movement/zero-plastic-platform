import { ACTIVE_WITHOUT_CLUB } from './noClub';
import { Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { PortalAccess } from './portalAccess';
import { canSeeProject, scopeInclude, organiserName } from './projectAccess';
import { BadRequestError, ForbiddenError, NotFoundError } from '../utils/errors';
import { notifyVolunteers } from './notificationService';

// Project organizing committee (requirement from the product owner, 20 Dec 2026): the chapter
// forms it outside the app, then records who holds which role (Project head, Deputy, ...) with a
// contact number. It shows on the project, and on each Volunteer's record afterwards.

export const committeeInclude = {
  orderBy: [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }],
  include: { user: { select: { phone: true, verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } } } },
};

export function committeeView(r: {
  id: string;
  userId: string;
  title: string;
  contactPhone: string | null;
  user: Prisma.UserGetPayload<{ select: { phone: true; verifiedAt: true; memberships: typeof verifiedMemberships; profile: { select: { name: true; imageUrl: true } } } }>;
}) {
  return {
    id: r.id,
    userId: r.userId,
    title: r.title,
    name: r.user.profile?.name ?? null,
    photoUrl: r.user.profile?.imageUrl ?? null,
    verified: isVerified(r.user),
    contactPhone: r.contactPhone ?? r.user.phone,
  };
}

async function requireProject(access: PortalAccess, projectId: string) {
  const project = await prisma.project.findFirst({
    where: { id: projectId, deletedAt: null },
    include: scopeInclude,
  });
  if (!project) throw new NotFoundError('Project not found.');
  // Chapter leaders and their District Director; for a national project, its heads and assigned Directors.
  if (!canSeeProject(access, project)) throw new ForbiddenError('You can only manage your own chapter’s projects.');
  return project;
}

export async function addRole(access: PortalAccess, projectId: string, input: { userId: string; title: string; contactPhone?: string | null }) {
  const project = await requireProject(access, projectId);
  // A national project's committee can come from any chapter, or have no club.
  const member = await prisma.clubMembership.findFirst({
    where: { ...(project.clubId ? { clubId: project.clubId } : {}), userId: input.userId, status: 'ACTIVE' },
  });
  if (!member && (project.clubId || !(await prisma.profile.count({ where: { userId: input.userId, ...ACTIVE_WITHOUT_CLUB } })))) {
    throw new BadRequestError(project.clubId ? 'Committee members must be active Volunteers of this chapter' : 'Committee members must be active Volunteers');
  }
  const count = await prisma.projectRole.count({ where: { projectId } });
  const role = await prisma.projectRole.create({
    data: {
      projectId,
      userId: input.userId,
      title: input.title.trim(),
      contactPhone: input.contactPhone?.trim() || null,
      sortOrder: count,
      createdById: access.portalUserId,
    },
    include: committeeInclude.include,
  });
  await notifyVolunteers([input.userId], 'POSITION_UPDATE', {
    title: `You're ${role.title} for ${project.title ?? 'a project'}`,
    body: `${organiserName(project)} added you to the organizing committee.`,
    link: `project:${projectId}`,
  });
  return committeeView(role);
}

async function requireRole(access: PortalAccess, roleId: string) {
  const role = await prisma.projectRole.findUnique({ where: { id: roleId } });
  if (!role) throw new NotFoundError('Committee role not found.');
  await requireProject(access, role.projectId);
  return role;
}

export async function updateRole(access: PortalAccess, roleId: string, input: { title?: string; contactPhone?: string | null }) {
  await requireRole(access, roleId);
  const role = await prisma.projectRole.update({
    where: { id: roleId },
    data: {
      ...(input.title !== undefined ? { title: input.title.trim() } : {}),
      ...(input.contactPhone !== undefined ? { contactPhone: input.contactPhone?.trim() || null } : {}),
    },
    include: committeeInclude.include,
  });
  return committeeView(role);
}

export async function removeRole(access: PortalAccess, roleId: string) {
  await requireRole(access, roleId);
  await prisma.projectRole.delete({ where: { id: roleId } });
}

/** Project roles on a Volunteer's record, newest project first. */
export async function projectRolesForUser(userId: string) {
  const rows = await prisma.projectRole.findMany({
    where: { userId, project: { deletedAt: null } },
    include: { project: { select: { id: true, title: true, startAt: true, status: true, club: { select: { name: true } } } } },
  });
  return rows
    .map((r) => ({
      id: r.id,
      title: r.title,
      projectId: r.project.id,
      projectTitle: r.project.title,
      date: r.project.startAt,
      cancelled: r.project.status === 'CANCELLED',
      clubName: organiserName(r.project),
    }))
    .sort((a, b) => (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0));
}
