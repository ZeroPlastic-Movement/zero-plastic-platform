import { ClubMembership, Club, Prisma } from '@prisma/client';
import { prisma } from '../config/prisma';
import { sendEmail } from '../config/mailer';
import { hashToken } from '../utils/jwt';
import { AppError, BadRequestError, ConflictError, ForbiddenError, NotFoundError, TooManyRequestsError } from '../utils/errors';
import { CODE_MAX_ATTEMPTS, CODE_MAX_PER_HOUR, CODE_RESEND_SECONDS, CODE_TTL_MINUTES, codesMatch, generateCode } from './authService';
import { notifyClubLeaders, notifyVolunteers } from './notificationService';
import { PortalAccess, requireManagedClub } from './portalAccess';
import { logger } from '../utils/logger';

// Verified student profiles (Nish, 21 Dec 2026). Anyone can join a university chapter and
// take part straight away. Before downloading the certificate or asking for (or downloading)
// a recommendation letter, a Volunteer in a university chapter verifies they are a student:
//  - with a university email: a code sent to an address on the university's domain
//    verifies them at once, no leader needed;
//  - or with their student ID number: the chapter's leaders check it in the portal.
// A verified Volunteer (volunteerVerificationService) doesn't need it (founder, 26 Dec 2026).

export class StudentNotVerifiedError extends AppError {
  constructor(message = 'First verify your student profile with your university email or student ID number.') {
    super(message, 403, 'STUDENT_NOT_VERIFIED');
  }
}

// Free mail providers can never be a university domain.
const PUBLIC_MAIL = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'hotmail.com', 'outlook.com', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'zoho.com', 'gmx.com', 'mail.com', 'yandex.com',
]);
const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

/** Cleans a list of domains typed in the portal ("@pdn.ac.lk", "PDN.AC.LK " -> "pdn.ac.lk"). */
export function cleanDomains(input: string[]): string[] {
  const out = new Set<string>();
  for (const raw of input) {
    const d = raw.trim().toLowerCase().replace(/^.*@/, '').replace(/^\.+|\.+$/g, '');
    if (!d) continue;
    if (!DOMAIN_RE.test(d)) throw new BadRequestError(`"${raw.trim()}" is not an email domain (example: pdn.ac.lk).`);
    if (PUBLIC_MAIL.has(d)) throw new BadRequestError(`${d} is a public email service, not a university domain.`);
    out.add(d);
  }
  return [...out];
}

/** True when the email is on one of the domains, or a subdomain of one (eng.pdn.ac.lk counts for pdn.ac.lk). */
export function emailOnDomains(email: string, domains: string[]): boolean {
  const host = email.trim().toLowerCase().split('@')[1];
  if (!host) return false;
  return domains.some((d) => host === d || host.endsWith(`.${d}`));
}

type MembershipWithClub = ClubMembership & { club: Club; user: { verifiedAt: Date | null } };

async function currentMembership(userId: string): Promise<MembershipWithClub | null> {
  return prisma.clubMembership.findFirst({
    where: { userId, status: { in: ['ACTIVE', 'SUSPENDED'] } },
    include: { club: true, user: { select: { verifiedAt: true } } },
  });
}

/** Only Volunteers in a university chapter need it, until they are verified by taking part. */
function needsVerification(m: MembershipWithClub | null) {
  return !!m && m.club.type === 'UNIVERSITY' && m.verifyStatus !== 'VERIFIED' && !m.user.verifiedAt;
}

/** Throws STUDENT_NOT_VERIFIED for a university chapter Volunteer who isn't verified yet. */
export async function requireVerifiedStudent(userId: string, what = 'do this'): Promise<void> {
  const m = await currentMembership(userId);
  if (!needsVerification(m)) return;
  const waiting = m!.verifyStatus === 'WAITING';
  throw new StudentNotVerifiedError(
    waiting
      ? `Your student ID is with ${m!.club.name}'s leaders to check. You can ${what} once they verify it, or verify now with your university email.`
      : `To ${what}, first verify your student profile with your university email or student ID number.`,
  );
}

export async function studentVerificationNeeded(userId: string): Promise<boolean> {
  return needsVerification(await currentMembership(userId));
}

function view(m: MembershipWithClub | null) {
  // Already verified by taking part: nothing left to do, so the app doesn't ask for it.
  if (!m || m.club.type !== 'UNIVERSITY' || (m.user.verifiedAt && m.verifyStatus !== 'VERIFIED')) {
    return { required: false as const, status: 'NOT_NEEDED' as const };
  }
  return {
    required: m.verifyStatus !== 'VERIFIED',
    status: m.verifyStatus,
    method: m.verifyMethod,
    clubName: m.club.name,
    university: m.club.university,
    // Empty when the chapter has no university email set: the student ID is the only way then.
    emailDomains: m.club.emailDomains ?? [],
    universityEmail: m.verifyMethod === 'UNIVERSITY_EMAIL' ? m.universityEmail : null,
    studentId: m.studentId,
    askedAt: m.verifyAskedAt,
    verifiedAt: m.verifiedAt,
    reason: m.verifyStatus === 'REJECTED' ? m.verifyReason : null,
    verifiedBy: m.verifyStatus === 'VERIFIED' && m.verifyMethod === 'STUDENT_ID' ? m.club.name : null,
  };
}

export async function getMyVerification(userId: string) {
  return view(await currentMembership(userId));
}

async function requireUniversityMembership(userId: string) {
  const m = await currentMembership(userId);
  if (!m) throw new NotFoundError('Join a chapter first.');
  if (m.club.type !== 'UNIVERSITY') throw new BadRequestError('Only Volunteers in a university chapter verify a student profile.');
  if (m.verifyStatus === 'VERIFIED') throw new ConflictError('Your student profile is already verified.');
  return m;
}

/** Step 1 with a university email: checks the domain and sends a 6-digit code. */
export async function requestStudentEmailCode(userId: string, rawEmail: string) {
  const m = await requireUniversityMembership(userId);
  const email = rawEmail.trim().toLowerCase();
  const domains = m.club.emailDomains ?? [];
  if (!domains.length) {
    throw new BadRequestError(`${m.club.name} has no university email set up yet. Please verify with your student ID number.`);
  }
  if (!emailOnDomains(email, domains)) {
    throw new BadRequestError(`Use your ${m.club.university ?? 'university'} email, ending in ${domains.map((d) => `@${d}`).join(' or ')}.`);
  }
  // One university email verifies one Volunteer.
  const taken = await prisma.clubMembership.findFirst({
    where: { universityEmail: email, verifyMethod: 'UNIVERSITY_EMAIL', verifyStatus: 'VERIFIED', userId: { not: userId } },
  });
  if (taken) throw new ConflictError('This university email already verified another Volunteer.');

  const recent = await prisma.studentEmailCode.findMany({
    where: { membershipId: m.id, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } },
    orderBy: { createdAt: 'desc' },
    select: { createdAt: true },
  });
  if (recent.length) {
    const since = (Date.now() - recent[0].createdAt.getTime()) / 1000;
    if (since < CODE_RESEND_SECONDS) {
      throw new TooManyRequestsError(`Please wait ${Math.ceil(CODE_RESEND_SECONDS - since) === 1 ? '1 second' : `${Math.ceil(CODE_RESEND_SECONDS - since)} seconds`} before asking for a new code.`);
    }
  }
  if (recent.length >= CODE_MAX_PER_HOUR) throw new TooManyRequestsError('Too many codes requested. Please try again in an hour.');

  const code = generateCode();
  await prisma.studentEmailCode.updateMany({ where: { membershipId: m.id, consumedAt: null }, data: { consumedAt: new Date() } });
  await prisma.studentEmailCode.create({
    data: { membershipId: m.id, email, codeHash: hashToken(code), expiresAt: new Date(Date.now() + CODE_TTL_MINUTES * 60 * 1000) },
  });
  await sendEmail(
    email,
    `${code} is your ZeroPlastic student code`,
    `Your code to verify your student profile in ${m.club.name} is ${code}.\n\n` +
      `It expires in ${CODE_TTL_MINUTES} minutes. If you didn't ask for it, you can ignore this email.`,
  );
  return { email, resendAfterSeconds: CODE_RESEND_SECONDS };
}

/** Step 2 with a university email: the right code verifies the student at once. */
export async function confirmStudentEmailCode(userId: string, code: string) {
  const m = await requireUniversityMembership(userId);
  const pending = await prisma.studentEmailCode.findFirst({
    where: { membershipId: m.id, consumedAt: null },
    orderBy: { createdAt: 'desc' },
  });
  if (!pending || pending.expiresAt < new Date()) throw new BadRequestError('This code has expired. Please ask for a new one.');
  // Counted before the check, so many tries sent at once can't pass the limit.
  const counted = await prisma.studentEmailCode.updateMany({
    where: { id: pending.id, consumedAt: null, attempts: { lt: CODE_MAX_ATTEMPTS } },
    data: { attempts: { increment: 1 } },
  });
  if (!counted.count) throw new TooManyRequestsError('Too many wrong tries. Please ask for a new code.');
  if (!codesMatch(code, pending.codeHash)) {
    throw new BadRequestError('That code is wrong. Check your latest email and try again.');
  }
  const now = new Date();
  await prisma.$transaction([
    prisma.studentEmailCode.update({ where: { id: pending.id }, data: { consumedAt: now } }),
    prisma.clubMembership.update({
      where: { id: m.id },
      data: {
        verifyStatus: 'VERIFIED',
        verifyMethod: 'UNIVERSITY_EMAIL',
        universityEmail: pending.email,
        verifiedAt: now,
        verifiedById: null,
        verifyReason: null,
      },
    }),
  ]);
  logger.info(`Student verified by university email: membership ${m.id}`);
  return getMyVerification(userId);
}

/** Without a university email: the student ID goes to the chapter's leaders to check. */
export async function submitStudentId(userId: string, rawStudentId: string) {
  const m = await requireUniversityMembership(userId);
  const studentId = rawStudentId.trim().toUpperCase();
  await prisma.clubMembership.update({
    where: { id: m.id },
    data: { studentId, verifyStatus: 'WAITING', verifyMethod: 'STUDENT_ID', verifyAskedAt: new Date(), verifyReason: null },
  });
  const who = (await prisma.profile.findUnique({ where: { userId }, select: { name: true } }))?.name ?? 'A Volunteer';
  await notifyClubLeaders(m.clubId, 'STUDENT_ID_WAITING', {
    title: 'Student ID to check',
    body: `${who} sent student ID ${studentId} to verify their student profile.`,
    link: `/volunteers/view/?clubId=${m.clubId}&id=${m.id}`,
  });
  return getMyVerification(userId);
}

// ---------- portal (chapter leaders, District Director, national team) ----------

async function requireUniversityVolunteer(access: PortalAccess, clubId: string, membershipId: string) {
  const club = await requireManagedClub(access, clubId);
  if (club.type !== 'UNIVERSITY') throw new BadRequestError('Only university chapters verify student profiles.');
  const m = await prisma.clubMembership.findFirst({ where: { id: membershipId, clubId, status: { in: ['ACTIVE', 'SUSPENDED'] } } });
  if (!m) throw new NotFoundError('Volunteer not found in this chapter.');
  return { club, m };
}

/**
 * Leaders (President, Coordinator) or the District Director mark a Volunteer verified, with a
 * comment on what they checked (photo, profile details, student ID). Works for any Volunteer of
 * the chapter, whether or not they sent a student ID.
 */
export async function verifyStudent(access: PortalAccess, clubId: string, membershipId: string, note: string, studentId?: string) {
  const { club, m } = await requireUniversityVolunteer(access, clubId, membershipId);
  if (m.verifyStatus === 'VERIFIED') throw new ConflictError('This student profile is already verified.');
  const data: Prisma.ClubMembershipUpdateInput = {
    verifyStatus: 'VERIFIED',
    verifyMethod: 'STUDENT_ID',
    verifiedAt: new Date(),
    verifiedById: access.portalUserId,
    // The leader's comment (for verified) or reason (for not verified).
    verifyReason: note.trim(),
  };
  if (studentId?.trim()) data.studentId = studentId.trim().toUpperCase();
  await prisma.clubMembership.update({ where: { id: m.id }, data });
  await notifyVolunteers([m.userId], 'MEMBERSHIP_UPDATE', {
    title: 'Your student profile is verified',
    body: `${club.name} verified you as a student. You can now download your certificate and ask for letters.`,
    link: 'verify-student',
  });
}

/** Leaders could not confirm the student ID; the Volunteer sees the reason and can try again. */
export async function rejectStudentId(access: PortalAccess, clubId: string, membershipId: string, reason: string) {
  const { club, m } = await requireUniversityVolunteer(access, clubId, membershipId);
  if (m.verifyStatus !== 'WAITING') throw new ConflictError('There is no student ID waiting to check.');
  await prisma.clubMembership.update({
    where: { id: m.id },
    data: { verifyStatus: 'REJECTED', verifiedById: access.portalUserId, verifyReason: reason.trim() },
  });
  await notifyVolunteers([m.userId], 'MEMBERSHIP_UPDATE', {
    title: "Your student ID wasn't verified",
    body: `${club.name}: ${reason.trim()}. You can send it again or use your university email.`,
    link: 'verify-student',
  });
}

/** Undo a verification (for example a mistake). The Volunteer verifies again. */
export async function unverifyStudent(access: PortalAccess, clubId: string, membershipId: string, reason: string) {
  const { m } = await requireUniversityVolunteer(access, clubId, membershipId);
  if (m.verifyStatus !== 'VERIFIED') throw new ConflictError('This student profile is not verified.');
  if (!reason.trim()) throw new ForbiddenError('Give a reason.');
  await prisma.clubMembership.update({
    where: { id: m.id },
    data: { verifyStatus: 'REJECTED', verifiedById: access.portalUserId, verifyReason: reason.trim(), verifiedAt: null },
  });
  await notifyVolunteers([m.userId], 'MEMBERSHIP_UPDATE', {
    title: 'Please verify your student profile again',
    body: reason.trim(),
    link: 'verify-student',
  });
}
