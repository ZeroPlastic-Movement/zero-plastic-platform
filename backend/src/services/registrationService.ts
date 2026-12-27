import { RegistrationStatus, StudyStatus } from '@prisma/client';
import { prisma } from '../config/prisma';
import { env } from '../config/env';
import { sendEmail } from '../config/mailer';
import { hashToken, randomToken } from '../utils/jwt';
import { BadRequestError, ConflictError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { grantPortalAccess, PortalRoleInput } from './portalAdminService';
import { sendPasswordLink, SET_PASSWORD_TTL_HOURS, toPortalUserDto } from './portalAuthService';
import { notifyPortalUsers } from './notificationService';

// Leader self-registration. Portal accounts are still only made by the super admin:
// a registration is a request, and the account is created when it is approved.

const VERIFY_TTL_HOURS = 48;
export const APPROVE_AS = ['COORDINATOR', 'ADVISOR', 'DISTRICT_DIRECTOR', 'PRESIDENT', 'SOCIAL_MEDIA_MANAGER'] as const;
export type ApproveAs = (typeof APPROVE_AS)[number];
const AS_TITLE: Record<ApproveAs, string> = {
  COORDINATOR: 'Coordinator',
  ADVISOR: 'Advisor',
  DISTRICT_DIRECTOR: 'District Director',
  PRESIDENT: 'President',
  SOCIAL_MEDIA_MANAGER: 'Social Media Manager',
};
// Everyone who registered waits for the super admin, whether or not they opened the confirmation email.
const WAITING: RegistrationStatus[] = ['UNVERIFIED', 'PENDING'];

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
    where: { email, status: { in: WAITING } },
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
  // Told once, when they register: confirming the email is not needed to approve them.
  if (!open) await notifySuperAdmins(reg);
  await sendEmail(
    email,
    'Confirm your email for the Zero Plastic portal',
    `Hi ${reg.firstName},\n\nThanks for registering. Your details are with the Zero Plastic team, who will ` +
      `email you when your access is ready.\n\nPlease confirm your email with this link ` +
      `(it works for ${VERIFY_TTL_HOURS} hours):\n\n${verifyLink}\n`,
  );
  return { email };
}

async function notifySuperAdmins(reg: { firstName: string; lastName: string }) {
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
}

export async function verifyEmail(token: string) {
  const reg = await prisma.portalRegistration.findUnique({ where: { verifyTokenHash: hashToken(token) } });
  // Opened again, or approved before they opened it: nothing is wrong, so don't show an error.
  if (reg?.status === 'PENDING' || reg?.status === 'APPROVED') return { status: reg.status };
  if (!reg || !reg.verifyExpiresAt || reg.verifyExpiresAt <= new Date() || reg.status !== 'UNVERIFIED') {
    throw new BadRequestError('This link has expired. If you registered, your details are still with the Zero Plastic team.');
  }
  await prisma.portalRegistration.updateMany({
    where: { id: reg.id, status: 'UNVERIFIED' },
    data: { status: 'PENDING', verifiedAt: new Date() },
  });
  return { status: 'PENDING' as const };
}

// ---------- Review (super admin) ----------

/** PENDING lists everyone waiting, including people who haven't confirmed their email yet. */
export async function listRegistrations(status?: RegistrationStatus) {
  const rows = await prisma.portalRegistration.findMany({
    where: status ? { status: status === 'PENDING' ? { in: WAITING } : status } : {},
    orderBy: { createdAt: 'desc' },
    include: { link: { select: { label: true } } },
  });
  const accountIds = rows.flatMap((r) => (r.portalUserId ? [r.portalUserId] : []));
  const accounts = accountIds.length
    ? await prisma.portalUser.findMany({ where: { id: { in: accountIds } }, select: { id: true, status: true, passwordHash: true } })
    : [];
  return rows.map(({ verifyTokenHash: _hash, verifyExpiresAt: _expires, link, ...r }) => {
    const account = accounts.find((a) => a.id === r.portalUserId);
    return {
      ...r,
      linkLabel: link.label,
      // Approved people can sign in once they have set a password.
      account: account ? { status: account.status, hasPassword: Boolean(account.passwordHash) } : null,
    };
  });
}

interface Access {
  roles: PortalRoleInput[];
  /** Names of the chapters or districts, for the approval email. Empty: a role for the whole movement. */
  places: string[];
}

async function rolesFor(as: ApproveAs, clubIds: string[], districtIds: string[]): Promise<Access> {
  if (as === 'SOCIAL_MEDIA_MANAGER') return { roles: [{ scope: 'SOCIAL_MEDIA', title: AS_TITLE[as] }], places: [] };
  if (as === 'DISTRICT_DIRECTOR') {
    if (!districtIds.length) throw new BadRequestError('Pick at least one district.');
    const found = await prisma.district.findMany({ where: { id: { in: districtIds } }, orderBy: { name: 'asc' } });
    if (found.length !== new Set(districtIds).size) throw new BadRequestError('We couldn’t find that district.');
    return {
      roles: found.map((d) => ({ scope: 'DISTRICT', scopeId: d.id, title: AS_TITLE[as] })),
      places: found.map((d) => `${d.name} District`),
    };
  }
  if (!clubIds.length) throw new BadRequestError('Pick at least one chapter.');
  if (as === 'PRESIDENT' && new Set(clubIds).size > 1) throw new BadRequestError('A President can lead only one chapter.');
  const found = await prisma.club.findMany({ where: { id: { in: clubIds }, deletedAt: null }, orderBy: { name: 'asc' } });
  if (found.length !== new Set(clubIds).size) throw new BadRequestError('We couldn’t find that chapter.');
  return {
    roles: found.map((c) => ({
      scope: 'CLUB',
      scopeId: c.id,
      title: AS_TITLE[as],
      isCoordinator: as === 'COORDINATOR',
      isAdvisor: as === 'ADVISOR',
      isClubAdmin: as === 'PRESIDENT',
    })),
    places: found.map((c) => c.name),
  };
}

async function waitingOrThrow(id: string) {
  const reg = await prisma.portalRegistration.findUnique({ where: { id } });
  if (!reg) throw new NotFoundError('Registration not found.');
  if (!WAITING.includes(reg.status)) throw new ConflictError('This registration was already decided.');
  return reg;
}

/** Takes the registration out of the waiting list, so two clicks can't decide it twice. */
async function decide(id: string, data: { status: 'APPROVED' | 'REJECTED'; approvedAs?: ApproveAs; rejectReason?: string | null; decidedById: string }) {
  const { count } = await prisma.portalRegistration.updateMany({
    where: { id, status: { in: WAITING } },
    data: { ...data, decidedAt: new Date() },
  });
  if (!count) throw new ConflictError('This registration was already decided.');
}

function joinNames(names: string[]) {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

export async function approve(adminId: string, id: string, input: { as: ApproveAs; clubIds?: string[]; districtIds?: string[] }) {
  const reg = await waitingOrThrow(id);
  const { roles, places } = await rolesFor(input.as, input.clubIds ?? [], input.districtIds ?? []);
  await decide(id, { status: 'APPROVED', approvedAs: input.as, decidedById: adminId });
  let user;
  try {
    user = await grantPortalAccess(adminId, { email: reg.email, name: `${reg.firstName} ${reg.lastName}`, phone: reg.mobile, roles });
  } catch (err) {
    // No access was given, so they go back to waiting.
    await prisma.portalRegistration.update({
      where: { id },
      data: { status: reg.status, approvedAs: null, decidedById: null, decidedAt: null },
    });
    throw err;
  }
  await prisma.portalRegistration.update({ where: { id }, data: { portalUserId: user.id } });
  logger.info(`Registration ${id} approved as ${input.as} by ${adminId}`);

  const subject = 'You have been approved for the Zero Plastic portal';
  const intro = `Hi ${reg.firstName},\n\nYou have been approved as ${AS_TITLE[input.as]}${places.length ? ` of ${joinNames(places)}` : ''}.\n\n`;
  let emailSent = true;
  try {
    if (user.passwordHash) {
      await sendEmail(user.email, subject, `${intro}Sign in with your email and your usual password:\n\n${env.portal.url}\n`);
    } else {
      await sendPasswordLink(user, 'SET_PASSWORD', {
        subject,
        body: (link) =>
          `${intro}First, set your password here (the link works for ${SET_PASSWORD_TTL_HOURS} hours):\n\n${link}\n\n` +
          `Then sign in with this email address any time at:\n\n${env.portal.url}\n\n` +
          `If the link has stopped working, choose "Forgot password" on the sign-in page to get a new one.\n`,
      });
    }
  } catch (err) {
    // They have access; the super admin is told to send the link again.
    emailSent = false;
    logger.error(`Approval email failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  return { ...toPortalUserDto(user), emailSent };
}

export async function reject(adminId: string, id: string, reason?: string) {
  const reg = await waitingOrThrow(id);
  await decide(id, { status: 'REJECTED', rejectReason: reason?.trim() || null, decidedById: adminId });
  await sendEmail(
    reg.email,
    'Your Zero Plastic portal registration',
    `Hi ${reg.firstName},\n\nThank you for registering. We weren't able to give you portal access this time.` +
      (reason?.trim() ? `\n\nReason: ${reason.trim()}` : '') +
      `\n\nIf you think this is a mistake, please contact the person who sent you the link.\n`,
  );
}
