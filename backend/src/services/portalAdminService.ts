import { PortalRoleScope, PortalUserStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { sendPasswordLink, toPortalUserDto, PortalUserDto } from './portalAuthService';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { sendEmail } from '../config/mailer';
import { env } from '../config/env';

// Super admin only: portal accounts are never self-service.

export interface PortalRoleInput {
  scope: PortalRoleScope;
  scopeId?: string | null;
  title?: string | null;
  isClubAdmin?: boolean;
  isCoordinator?: boolean;
  isAdvisor?: boolean;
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
  const user = await createAccount(createdById, { ...input, email });
  const setPasswordLink = await sendPasswordLink(user, 'SET_PASSWORD');
  return { user: toPortalUserDto(user), setPasswordLink };
}

/** The account with its roles, without any email. */
async function createAccount(
  createdById: string | null,
  input: { email: string; name: string; phone?: string; isSuperAdmin?: boolean; roles?: PortalRoleInput[] },
) {
  await checkProjectRoles(input.roles ?? []);
  await checkAdvisorRoles(input.roles ?? []);
  const user = await prisma.portalUser.create({
    data: {
      email: input.email,
      name: input.name.trim(),
      phone: input.phone?.trim() || null,
      isSuperAdmin: input.isSuperAdmin ?? false,
      createdById,
      roles: { create: (input.roles ?? []).map(toRoleData) },
    },
    include: { roles: true },
  });
  logger.info(`Portal account created: ${user.id} by ${createdById ?? 'setup script'}`);
  return user;
}

/**
 * Gives an approved person their roles. If an account was made for this email in the meantime,
 * the roles are added to it and nothing it already has is taken away. The caller sends the email.
 */
export async function grantPortalAccess(
  actorId: string,
  input: { email: string; name: string; phone?: string; roles: PortalRoleInput[] },
) {
  const email = input.email.trim().toLowerCase();
  const existing = await prisma.portalUser.findUnique({ where: { email }, include: { roles: true } });
  if (!existing) return createAccount(actorId, { ...input, email });
  if (existing.status !== 'ACTIVE') {
    throw new BadRequestError('This email has a disabled portal account. Enable it on the Accounts tab first.');
  }
  await checkProjectRoles(input.roles);
  await checkAdvisorRoles(input.roles);
  await prisma.$transaction(
    input.roles.map(toRoleData).map((role) => {
      const held = existing.roles.find((r) => r.scope === role.scope && r.scopeId === role.scopeId);
      if (!held) return prisma.portalRole.create({ data: { ...role, portalUserId: existing.id } });
      return prisma.portalRole.update({
        where: { id: held.id },
        data: {
          // A President keeps that title when they also become the Coordinator.
          title: held.isClubAdmin && held.title ? held.title : role.title,
          isClubAdmin: held.isClubAdmin || role.isClubAdmin,
          isCoordinator: held.isCoordinator || role.isCoordinator,
          isAdvisor: held.isAdvisor || role.isAdvisor,
        },
      });
    }),
  );
  logger.info(`Portal account ${existing.id} given more roles by ${actorId}`);
  return getOrThrow(existing.id);
}

/** A project head role must point at a national project. */
async function checkProjectRoles(roles: PortalRoleInput[]) {
  const ids = roles.filter((r) => r.scope === 'PROJECT').map((r) => r.scopeId!);
  if (!ids.length) return;
  const found = await prisma.project.count({ where: { id: { in: ids }, isNational: true, deletedAt: null } });
  if (found !== new Set(ids).size) throw new BadRequestError('A project head role needs a national project.');
}

/** Advisors come from the university, so the role needs a university club. */
async function checkAdvisorRoles(roles: PortalRoleInput[]) {
  const ids = roles.filter((r) => r.scope === 'CLUB' && r.isAdvisor && r.scopeId).map((r) => r.scopeId!);
  if (!ids.length) return;
  const found = await prisma.club.count({ where: { id: { in: ids }, type: 'UNIVERSITY', deletedAt: null } });
  if (found !== new Set(ids).size) throw new BadRequestError('Only university clubs have an advisor.');
}

/** Roles for the whole movement, not one club, district or project. */
const EVERYWHERE: PortalRoleScope[] = ['NATIONAL', 'SOCIAL_MEDIA'];

function toRoleData(role: PortalRoleInput) {
  if (!EVERYWHERE.includes(role.scope) && !role.scopeId) {
    throw new BadRequestError(`A ${role.scope.toLowerCase()} role needs the ${role.scope.toLowerCase()} it applies to.`);
  }
  return {
    scope: role.scope,
    scopeId: EVERYWHERE.includes(role.scope) ? null : role.scopeId,
    title: role.title?.trim() || null,
    isClubAdmin: role.scope === 'CLUB' ? Boolean(role.isClubAdmin) : false,
    isCoordinator: role.scope === 'CLUB' ? Boolean(role.isCoordinator) : false,
    isAdvisor: role.scope === 'CLUB' ? Boolean(role.isAdvisor) : false,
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
  await checkAdvisorRoles(roles);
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

// ---------- a chapter's Coordinator and Advisor ----------

export type AppointAs = 'COORDINATOR' | 'ADVISOR';
const APPOINT_TITLE: Record<AppointAs, string> = { COORDINATOR: 'Coordinator', ADVISOR: 'Advisor' };

/** People to appoint: portal accounts first, then Volunteers of any club (an advisor is rarely in the university club). */
export async function searchAppointees(q: string) {
  const contains = { contains: q, mode: 'insensitive' as const };
  const accounts = await prisma.portalUser.findMany({
    where: { status: 'ACTIVE', OR: [{ name: contains }, { email: contains }] },
    select: { name: true, email: true, phone: true },
    orderBy: { name: 'asc' },
    take: 8,
  });
  const volunteers = await prisma.user.findMany({
    where: {
      deletedAt: null,
      status: 'ACTIVE',
      email: { not: null, notIn: accounts.map((a) => a.email) },
      OR: [{ email: contains }, { profile: { name: contains } }],
    },
    select: {
      email: true,
      phone: true,
      profile: { select: { name: true } },
      memberships: { where: { status: 'ACTIVE' }, select: { club: { select: { name: true } } }, take: 1 },
    },
    orderBy: { createdAt: 'desc' },
    take: 8,
  });
  return [
    ...accounts.map((a) => ({ ...a, hasAccount: true, clubName: null as string | null })),
    ...volunteers.map((v) => ({
      name: v.profile?.name ?? '',
      email: v.email!.toLowerCase(),
      phone: v.phone,
      hasAccount: false,
      clubName: v.memberships[0]?.club.name ?? null,
    })),
  ];
}

/**
 * Makes someone the chapter's Coordinator or Advisor. An existing portal account gets the role;
 * otherwise an account is created and a set-password link is emailed. Their Volunteer profile and
 * club don't change, so an advisor doesn't have to be in the university club.
 */
export async function appointClubLeader(
  actorId: string,
  clubId: string,
  input: { role: AppointAs; email: string; name?: string; phone?: string },
): Promise<{ id: string; accountCreated: boolean; name: string }> {
  const club = await prisma.club.findFirst({ where: { id: clubId, deletedAt: null } });
  if (!club) throw new NotFoundError('Chapter not found.');
  const title = APPOINT_TITLE[input.role];
  const flags = { isCoordinator: input.role === 'COORDINATOR', isAdvisor: input.role === 'ADVISOR' };
  const role: PortalRoleInput = { scope: 'CLUB', scopeId: clubId, title, ...flags };
  await checkAdvisorRoles([role]);

  const user = await prisma.portalUser.findUnique({ where: { email: input.email.trim().toLowerCase() } });
  if (!user) {
    if (!input.name) throw new BadRequestError('Enter their name. This email has no portal account yet.');
    const created = await createPortalUser(actorId, { email: input.email, name: input.name, phone: input.phone, roles: [role] });
    return { id: created.user.roles[0].id, accountCreated: true, name: created.user.name };
  }
  if (user.status !== 'ACTIVE') throw new BadRequestError('This portal account is disabled. Enable it on Portal users first.');

  const held = await prisma.portalRole.findMany({ where: { portalUserId: user.id, scope: 'CLUB', scopeId: clubId } });
  const same = held.find((r) => r.isCoordinator || r.isAdvisor);
  if (same) {
    throw new ConflictError(`${user.name} is already this chapter’s ${same.isCoordinator ? 'Coordinator' : 'Advisor'}. Both roles have the same access.`);
  }
  // A President keeps that role and title; a co-leader's role becomes the new one.
  const current = held.find((r) => r.isClubAdmin) ?? held[0];
  const saved = current
    ? await prisma.portalRole.update({ where: { id: current.id }, data: { ...flags, ...(current.isClubAdmin ? {} : { title }) } })
    : await prisma.portalRole.create({ data: { ...toRoleData(role), portalUserId: user.id } });
  logger.info(`${title} ${user.id} appointed to chapter ${clubId} by ${actorId}`);
  try {
    await sendEmail(
      user.email,
      `You are now ${title} of ${club.name}`,
      `Hi ${user.name},\n\nYou have been appointed ${title} of ${club.name}. ` +
        `Sign in to the Zero Plastic portal to see the club's projects, Volunteers and reports:\n\n${env.portal.url}\n`,
    );
  } catch (err) {
    logger.error(`Appointment email failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  return { id: saved.id, accountCreated: false, name: user.name };
}

/** Ends the Coordinator or Advisor role. The person keeps their portal account and any other role. */
export async function removeClubLeader(actorId: string, clubId: string, roleId: string): Promise<void> {
  const role = await prisma.portalRole.findFirst({
    where: { id: roleId, scope: 'CLUB', scopeId: clubId, OR: [{ isCoordinator: true }, { isAdvisor: true }] },
  });
  if (!role) throw new NotFoundError('This person isn’t the chapter’s Coordinator or Advisor any more.');
  if (role.isClubAdmin) await prisma.portalRole.update({ where: { id: roleId }, data: { isCoordinator: false, isAdvisor: false } });
  else await prisma.portalRole.delete({ where: { id: roleId } });
  logger.info(`Coordinator/Advisor role ${roleId} removed from chapter ${clubId} by ${actorId}`);
}
