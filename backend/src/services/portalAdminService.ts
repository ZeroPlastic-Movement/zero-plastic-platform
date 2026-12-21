import { PortalRoleScope, PortalUserStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { sendPasswordLink, toPortalUserDto, PortalUserDto } from './portalAuthService';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';

// Super admin only: portal accounts are never self-service.

export interface PortalRoleInput {
  scope: PortalRoleScope;
  scopeId?: string | null;
  title?: string | null;
  isClubAdmin?: boolean;
  isCoordinator?: boolean;
}

export async function createPortalUser(
  createdById: string | null,
  input: { email: string; name: string; phone?: string; isSuperAdmin?: boolean; roles?: PortalRoleInput[] },
): Promise<{ user: PortalUserDto; setPasswordLink: string }> {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.portalUser.findUnique({ where: { email } });
  if (existing) {
    throw new ConflictError('A portal account with this email already exists.');
  }
  await checkProjectRoles(input.roles ?? []);

  const user = await prisma.portalUser.create({
    data: {
      email,
      name: input.name.trim(),
      phone: input.phone?.trim() || null,
      isSuperAdmin: input.isSuperAdmin ?? false,
      createdById,
      roles: { create: (input.roles ?? []).map(toRoleData) },
    },
    include: { roles: true },
  });
  const setPasswordLink = await sendPasswordLink(user, 'SET_PASSWORD');
  logger.info(`Portal account created: ${user.id} by ${createdById ?? 'setup script'}`);
  return { user: toPortalUserDto(user), setPasswordLink };
}

/** A project head role must point at a national project. */
async function checkProjectRoles(roles: PortalRoleInput[]) {
  const ids = roles.filter((r) => r.scope === 'PROJECT').map((r) => r.scopeId!);
  if (!ids.length) return;
  const found = await prisma.project.count({ where: { id: { in: ids }, isNational: true, deletedAt: null } });
  if (found !== new Set(ids).size) throw new BadRequestError('A project head role needs a national project.');
}

function toRoleData(role: PortalRoleInput) {
  if (role.scope !== 'NATIONAL' && !role.scopeId) {
    throw new BadRequestError(`A ${role.scope.toLowerCase()} role needs the ${role.scope.toLowerCase()} it applies to.`);
  }
  return {
    scope: role.scope,
    scopeId: role.scope === 'NATIONAL' ? null : role.scopeId,
    title: role.title?.trim() || null,
    isClubAdmin: role.scope === 'CLUB' ? Boolean(role.isClubAdmin) : false,
    isCoordinator: role.scope === 'CLUB' ? Boolean(role.isCoordinator) : false,
  };
}

export async function listPortalUsers(filters: { status?: PortalUserStatus; q?: string }): Promise<PortalUserDto[]> {
  const users = await prisma.portalUser.findMany({
    where: {
      ...(filters.status ? { status: filters.status } : {}),
      ...(filters.q
        ? {
            OR: [
              { email: { contains: filters.q, mode: 'insensitive' as const } },
              { name: { contains: filters.q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    },
    include: { roles: true },
    orderBy: { createdAt: 'desc' },
  });
  return users.map(toPortalUserDto);
}

async function getOrThrow(id: string) {
  const user = await prisma.portalUser.findUnique({ where: { id }, include: { roles: true } });
  if (!user) throw new NotFoundError('Portal account not found.');
  return user;
}

export async function updatePortalUser(
  actorId: string,
  id: string,
  input: { name?: string; phone?: string; status?: PortalUserStatus; isSuperAdmin?: boolean },
): Promise<PortalUserDto> {
  const user = await getOrThrow(id);
  if (id === actorId && (input.status === 'DISABLED' || input.isSuperAdmin === false)) {
    throw new BadRequestError("You can't disable your own account or remove your own super admin access");
  }
  if (user.isSuperAdmin && (input.status === 'DISABLED' || input.isSuperAdmin === false)) {
    const otherAdmins = await prisma.portalUser.count({
      where: { isSuperAdmin: true, status: 'ACTIVE', id: { not: id } },
    });
    if (otherAdmins === 0) throw new BadRequestError('There must always be at least one active super admin.');
  }

  const updated = await prisma.portalUser.update({
    where: { id },
    data: {
      name: input.name?.trim(),
      phone: input.phone === undefined ? undefined : input.phone.trim() || null,
      status: input.status,
      isSuperAdmin: input.isSuperAdmin,
    },
    include: { roles: true },
  });
  if (input.status === 'DISABLED') {
    await prisma.portalRefreshToken.updateMany({
      where: { portalUserId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }
  return toPortalUserDto(updated);
}

/** Replaces all of the account's roles. */
export async function setPortalRoles(id: string, roles: PortalRoleInput[]): Promise<PortalUserDto> {
  await getOrThrow(id);
  const data = roles.map(toRoleData);
  await checkProjectRoles(roles);
  await prisma.$transaction([
    prisma.portalRole.deleteMany({ where: { portalUserId: id } }),
    prisma.portalRole.createMany({ data: data.map((role) => ({ ...role, portalUserId: id })) }),
  ]);
  return toPortalUserDto(await getOrThrow(id));
}

export async function resendSetPasswordLink(id: string): Promise<void> {
  const user = await getOrThrow(id);
  if (user.status !== 'ACTIVE') throw new BadRequestError('This portal account is disabled.');
  await sendPasswordLink(user, user.passwordHash ? 'RESET_PASSWORD' : 'SET_PASSWORD');
}
