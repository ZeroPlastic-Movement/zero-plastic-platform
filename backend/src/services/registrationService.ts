import { RegistrationStatus, StudyStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { sendEmail } from '../config/mailer';
import { hashToken, randomToken } from '../utils/jwt';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { createPortalUser, PortalRoleInput } from './portalAdminService';
import { notifyPortalUsers } from './notificationService';

// Leader self-registration. Portal accounts are still only made by the super admin:
// a registration is a request, and the account is created when it is approved.

const VERIFY_TTL_HOURS = 48;
export const APPROVE_AS = ['COORDINATOR', 'ADVISOR', 'DISTRICT_DIRECTOR', 'PRESIDENT'] as const;
export type ApproveAs = (typeof APPROVE_AS)[number];

export interface RegistrationInput {
  email: string;
  firstName: string;
  lastName: string;
  whatsapp: string;
  mobile: string;
  address: string;
  nicNumber: string;
  university?: string | null;
  studyStatus: StudyStatus;
  workplace?: string | null;
}

function linkUrl(token: string) {
  return `${env.portal.url}/register?token=${encodeURIComponent(token)}`;
}

function linkDto(l: { id: string; label: string; expiresAt: Date; revokedAt: Date | null; createdAt: Date }, count = 0) {
  const state = l.revokedAt ? 'TURNED_OFF' : l.expiresAt <= new Date() ? 'EXPIRED' : 'ACTIVE';
  return { id: l.id, label: l.label, expiresAt: l.expiresAt, revokedAt: l.revokedAt, createdAt: l.createdAt, state, registrations: count };
}

// ---------- Sign-up links (super admin) ----------

export async function createLink(adminId: string, input: { label: string; expiresInDays: number }) {
  const token = randomToken();
  const link = await prisma.portalSignupLink.create({
    data: {
      tokenHash: hashToken(token),
      label: input.label.trim(),
      expiresAt: new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000),
      createdById: adminId,
    },
  });
  // The full link is only returned now; it is stored hashed.
  return { ...linkDto(link), url: linkUrl(token) };
}

export async function listLinks() {
  const links = await prisma.portalSignupLink.findMany({
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { registrations: true } } },
  });
  return links.map((l) => linkDto(l, l._count.registrations));
}

export async function revokeLink(id: string) {
  const link = await prisma.portalSignupLink.findUnique({ where: { id } });
  if (!link) throw new NotFoundError('Sign-up link not found.');
  const updated = link.revokedAt ? link : await prisma.portalSignupLink.update({ where: { id }, data: { revokedAt: new Date() } });
  return linkDto(updated);
}

async function openLink(token: string) {
  const link = await prisma.portalSignupLink.findUnique({ where: { tokenHash: hashToken(token) } });
  if (!link || link.revokedAt || link.expiresAt <= new Date()) {
    throw new NotFoundError('This sign-up link has expired or was turned off. Ask for a new one.');
  }
  return link;
}

// ---------- Public sign-up ----------

export async function checkLink(token: string) {
  const link = await openLink(token);
  return { valid: true, expiresAt: link.expiresAt };
}

export async function register(token: string, input: RegistrationInput) {
  const link = await openLink(token);
  const email = input.email.trim().toLowerCase();
  if (await prisma.portalUser.findUnique({ where: { email } })) {
    throw new ConflictError('This email already has a portal account. Sign in, or use "Forgot password".');
  }
  const open = await prisma.portalRegistration.findFirst({
    where: { email, status: { in: ['UNVERIFIED', 'PENDING'] } },
    orderBy: { createdAt: 'desc' },
  });
  if (open?.status === 'PENDING') {
    throw new ConflictError('A registration with this email is already waiting for approval.');
  }

  const verifyToken = randomToken();
  const data = {
    linkId: link.id,
    email,
    firstName: input.firstName.trim(),
    lastName: input.lastName.trim(),
    whatsapp: input.whatsapp.trim(),
    mobile: input.mobile.trim(),
    address: input.address.trim(),
    nicNumber: input.nicNumber.trim().toUpperCase(),
    university: input.university?.trim() || null,
    studyStatus: input.studyStatus,
    workplace: input.workplace?.trim() || null,
    verifyTokenHash: hashToken(verifyToken),
    verifyExpiresAt: new Date(Date.now() + VERIFY_TTL_HOURS * 60 * 60 * 1000),
  };
  // Signing up again before confirming replaces the earlier, unconfirmed details.
  const reg = open
    ? await prisma.portalRegistration.update({ where: { id: open.id }, data })
    : await prisma.portalRegistration.create({ data });

  const verifyLink = `${env.portal.url}/register/verify?token=${encodeURIComponent(verifyToken)}`;
  await sendEmail(
    email,
    'Confirm your email for the Zero Plastic portal',
    `Hi ${reg.firstName},\n\nThanks for registering. Confirm your email with this link ` +
      `(it works for ${VERIFY_TTL_HOURS} hours):\n\n${verifyLink}\n\n` +
      `After that, the Zero Plastic team will review your details and email you when your access is ready.\n`,
  );
  return { email };
}

export async function verifyEmail(token: string) {
  const reg = await prisma.portalRegistration.findUnique({ where: { verifyTokenHash: hashToken(token) } });
  if (!reg || !reg.verifyExpiresAt || reg.verifyExpiresAt <= new Date() || reg.status !== 'UNVERIFIED') {
    throw new BadRequestError('This link has expired or was already used. Register again with the sign-up link.');
  }
  await prisma.portalRegistration.update({
    where: { id: reg.id },
    data: { status: 'PENDING', verifiedAt: new Date(), verifyTokenHash: null, verifyExpiresAt: null },
  });
  const admins = await prisma.portalUser.findMany({ where: { isSuperAdmin: true, status: 'ACTIVE' }, select: { id: true } });
  await notifyPortalUsers(
    admins.map((a) => a.id),
    'REGISTRATION_WAITING',
    {
      title: 'New registration to review',
      body: `${reg.firstName} ${reg.lastName} registered for portal access.`,
      link: '/admin/users/?tab=registrations',
    },
  );
  return { status: 'PENDING' as const };
}

// ---------- Review (super admin) ----------

export async function listRegistrations(status?: RegistrationStatus) {
  const rows = await prisma.portalRegistration.findMany({
    where: status ? { status } : { status: { not: 'UNVERIFIED' } },
    orderBy: { createdAt: 'desc' },
    include: { link: { select: { label: true } } },
  });
  return rows.map(({ verifyTokenHash: _hash, verifyExpiresAt: _expires, link, ...r }) => ({ ...r, linkLabel: link.label }));
}

async function rolesFor(as: ApproveAs, clubIds: string[], districtIds: string[]): Promise<PortalRoleInput[]> {
  if (as === 'DISTRICT_DIRECTOR') {
    if (!districtIds.length) throw new BadRequestError('Pick at least one district.');
    const found = await prisma.district.count({ where: { id: { in: districtIds } } });
    if (found !== new Set(districtIds).size) throw new BadRequestError('We couldn’t find that district.');
    return [...new Set(districtIds)].map((id) => ({ scope: 'DISTRICT', scopeId: id, title: 'District Director' }));
  }
  if (!clubIds.length) throw new BadRequestError('Pick at least one chapter.');
  if (as === 'PRESIDENT' && new Set(clubIds).size > 1) throw new BadRequestError('A President can lead only one chapter.');
  const found = await prisma.club.count({ where: { id: { in: clubIds }, deletedAt: null } });
  if (found !== new Set(clubIds).size) throw new BadRequestError('We couldn’t find that chapter.');
  if (as === 'ADVISOR') return [...new Set(clubIds)].map((id) => ({ scope: 'CLUB', scopeId: id, title: 'Advisor', isAdvisor: true }));
  return [...new Set(clubIds)].map((id) =>
    as === 'COORDINATOR'
      ? { scope: 'CLUB', scopeId: id, title: 'Coordinator', isCoordinator: true }
      : { scope: 'CLUB', scopeId: id, title: 'President', isClubAdmin: true },
  );
}

async function pendingOrThrow(id: string) {
  const reg = await prisma.portalRegistration.findUnique({ where: { id } });
  if (!reg || reg.status === 'UNVERIFIED') throw new NotFoundError('Registration not found.');
  if (reg.status !== 'PENDING') throw new ConflictError('This registration was already decided.');
  return reg;
}

export async function approve(adminId: string, id: string, input: { as: ApproveAs; clubIds?: string[]; districtIds?: string[] }) {
  const reg = await pendingOrThrow(id);
  const roles = await rolesFor(input.as, input.clubIds ?? [], input.districtIds ?? []);
  // Creates the account and emails a "set your password" link: access starts once it is set.
  const { user } = await createPortalUser(adminId, {
    email: reg.email,
    name: `${reg.firstName} ${reg.lastName}`,
    phone: reg.mobile,
    roles,
  });
  await prisma.portalRegistration.update({
    where: { id },
    data: { status: 'APPROVED', approvedAs: input.as, portalUserId: user.id, decidedById: adminId, decidedAt: new Date() },
  });
  logger.info(`Registration ${id} approved as ${input.as} by ${adminId}`);
  return user;
}

export async function reject(adminId: string, id: string, reason?: string) {
  const reg = await pendingOrThrow(id);
  await prisma.portalRegistration.update({
    where: { id },
    data: { status: 'REJECTED', rejectReason: reason?.trim() || null, decidedById: adminId, decidedAt: new Date() },
  });
  await sendEmail(
    reg.email,
    'Your Zero Plastic portal registration',
    `Hi ${reg.firstName},\n\nThank you for registering. We weren't able to give you portal access this time.` +
      (reason?.trim() ? `\n\nReason: ${reason.trim()}` : '') +
      `\n\nIf you think this is a mistake, please contact the person who sent you the link.\n`,
  );
}
