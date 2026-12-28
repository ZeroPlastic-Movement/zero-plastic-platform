import PDFDocument from 'pdfkit';
import { Prisma, RecommendationLetter } from '@prisma/client';
import { prisma } from '../config/prisma';
import { isVerified, verifiedMemberships } from '../utils/verified';
import { PortalAccess, requireClubOrHeadOffice, requireManagedClub, ClubSide, clubSideWhere } from './portalAccess';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../utils/errors';
import { addedTotals, hoursText, sinceDate } from './pointsService';
import { oldAppItems } from './oldAppService';
import { gemTotals } from './gemService';
import { awardEligibility } from './gemActivityService';
import { getSetting } from './settingsService';
import { noClubStateOf, requireNotSuspended } from './noClub';
import { notifyClubLeaders, notifyHeadOffice, notifyVolunteers } from './notificationService';
import { requireVerifiedStudent, studentVerificationNeeded } from './studentVerificationService';

// Recommendation letters. A Volunteer who meets the rules (compulsory gem activities done, enough
// volunteer points and projects) asks; a leader of their chapter checks it and approves (the head
// office for a Volunteer without a club, founder 27 Dec 2026); the system
// writes the letter from verified contributions only (added points, attended projects, committee
// roles, Exco/board positions, approved gems), frozen at approval.

export interface LetterFacts {
  name: string;
  chapter: string;
  memberSince: string | null;
  minutes: number;
  points: number;
  projects: Array<{ title: string; date: string | null }>;
  projectCount: number;
  roles: Array<{ title: string; project: string }>;
  positions: Array<{ title: string; term: number; chapter: string }>;
  gems: number;
}

const day = (d: Date | null) => (d ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Colombo' }) : null);

/** Verified contributions only. */
export async function verifiedContributions(userId: string): Promise<LetterFacts> {
  const [user, totals, entries, roles, positions, gems, membership, old] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, include: { profile: true } }),
    addedTotals([userId]),
    prisma.pointsEntry.findMany({ where: { userId, status: 'ADDED' }, include: { project: { select: { title: true, startAt: true } } }, orderBy: { project: { startAt: 'desc' } } }),
    prisma.projectRole.findMany({ where: { userId, project: { status: 'APPROVED', startAt: { lte: new Date() } } }, include: { project: { select: { title: true } } }, orderBy: { createdAt: 'desc' } }),
    prisma.clubPosition.findMany({ where: { userId, status: 'ACTIVE' }, include: { club: { select: { name: true } } }, orderBy: { term: 'desc' } }),
    // "Gems for good deeds, checked by chapter leaders": not the welcome bonus.
    gemTotals([userId], { earnedOnly: true }),
    prisma.clubMembership.findFirst({ where: { userId, status: { in: ['ACTIVE', 'SUSPENDED'] } }, include: { club: { select: { name: true } } } }),
    oldAppItems(userId),
  ]);
  // Newest first, old app projects included.
  const projects = [
    ...entries.map((e) => ({ title: e.project.title ?? 'Project', at: e.project.startAt })),
    ...old.map((o) => ({ title: o.title, at: o.date })),
  ].sort((a, b) => (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0));
  return {
    name: user.profile?.name?.trim() || 'Volunteer',
    chapter: membership?.club.name ?? '',
    memberSince: day(user.volunteerSince ? sinceDate(user) : (membership?.joinedAt ?? null)),
    minutes: totals.get(userId)?.minutes ?? 0,
    points: totals.get(userId)?.points ?? 0,
    projects: projects.map((p) => ({ title: p.title, date: day(p.at) })),
    projectCount: projects.length,
    roles: roles.map((r) => ({ title: r.title, project: r.project.title ?? 'a project' })),
    positions: positions.map((p) => ({ title: p.title, term: p.term, chapter: p.club.name })),
    gems: gems.get(userId) ?? 0,
  };
}

/** What the Volunteer still needs before they can ask. */
export async function letterRules(userId: string) {
  const [minPoints, minProjects, eligibility, facts] = await Promise.all([
    getSetting('LETTER_MIN_POINTS'),
    getSetting('LETTER_MIN_PROJECTS'),
    awardEligibility([userId]),
    verifiedContributions(userId),
  ]);
  const missing: string[] = [];
  if (facts.points < minPoints) missing.push(`${minPoints} volunteer points (you have ${facts.points})`);
  if (facts.projectCount < minProjects) missing.push(`${minProjects} projects attended (you have ${facts.projectCount})`);
  for (const m of eligibility.get(userId)!.missing) missing.push(`Gem activity: ${m.name}`);
  return { canAsk: missing.length === 0, minPoints, minProjects, missing };
}

function letterView(l: RecommendationLetter & { club?: { name: string } | null }) {
  return {
    id: l.id,
    number: l.number,
    purpose: l.purpose,
    addressedTo: l.addressedTo,
    note: l.note,
    status: l.status,
    chapter: l.club?.name ?? null,
    leaderNote: l.leaderNote,
    rejectReason: l.rejectReason,
    signerName: l.signerName,
    signerTitle: l.signerTitle,
    reviewedAt: l.reviewedAt,
    createdAt: l.createdAt,
    pdfReady: l.status === 'APPROVED',
  };
}

// ---------- volunteer app ----------

export async function myLetters(userId: string) {
  const [rules, letters] = await Promise.all([
    letterRules(userId),
    prisma.recommendationLetter.findMany({ where: { userId }, include: { club: { select: { name: true } } }, orderBy: { createdAt: 'desc' } }),
  ]);
  const waiting = letters.some((l) => l.status === 'WAITING');
  return {
    ...rules,
    canAsk: rules.canAsk && !waiting,
    waiting,
    // University chapter Volunteers verify their student profile before asking or downloading.
    needsStudentVerification: await studentVerificationNeeded(userId),
    letters: letters.map(letterView),
  };
}

export async function requestLetter(userId: string, input: { purpose: string; addressedTo?: string; note?: string }) {
  const membership = await prisma.clubMembership.findFirst({ where: { userId, status: 'ACTIVE' }, include: { club: true } });
  if (!membership && !(await noClubStateOf(userId))) throw new ForbiddenError('Join a chapter first.');
  if (!membership) await requireNotSuspended(userId);
  await requireVerifiedStudent(userId, 'ask for a recommendation letter');
  const rules = await letterRules(userId);
  if (!rules.canAsk) throw new ForbiddenError(`Not yet: you still need ${rules.missing.join(', ')}.`);
  if (await prisma.recommendationLetter.findFirst({ where: { userId, status: 'WAITING' } })) throw new ConflictError('You already have a letter waiting.');
  const letter = await prisma.recommendationLetter.create({
    data: { userId, clubId: membership?.clubId ?? null, purpose: input.purpose.trim(), addressedTo: input.addressedTo?.trim() || null, note: input.note?.trim() || null },
    include: { club: { select: { name: true } } },
  });
  const name = (await prisma.profile.findUnique({ where: { userId }, select: { name: true } }))?.name ?? 'A Volunteer';
  const alert = {
    title: 'Recommendation letter request',
    body: `${name} asks for a letter: ${letter.purpose}`,
    link: `/letters/?id=${letter.id}`,
  };
  await (membership ? notifyClubLeaders(membership.clubId, 'LETTER_REQUEST', alert) : notifyHeadOffice('LETTER_REQUEST', alert));
  return letterView(letter);
}

export async function myLetterPdf(userId: string, letterId: string) {
  const l = await prisma.recommendationLetter.findFirst({ where: { id: letterId, userId } });
  if (!l) throw new NotFoundError('Letter not found.');
  await requireVerifiedStudent(userId, 'download your letter');
  return letterPdf(l);
}

// ---------- portal ----------

/** Only the chapter's own leaders (Coordinator, President) or the super admin sign letters; the national team too without a club. */
function canSign(access: PortalAccess, clubId: string | null) {
  if (!clubId) return access.national;
  return access.superAdmin || access.clubIds.includes(clubId);
}

export async function listLetters(access: PortalAccess, query: { clubId?: string; clubs?: ClubSide; status?: 'WAITING' | 'APPROVED' | 'REJECTED' }) {
  const clubIds = query.clubId ? [query.clubId] : access.national ? undefined : access.clubIds;
  if (query.clubId) await requireManagedClub(access, query.clubId);
  const rows = await prisma.recommendationLetter.findMany({
    where: { ...(clubIds ? { clubId: { in: clubIds } } : {}), ...(query.clubs && !query.clubId ? (query.clubs === 'active' ? { OR: [{ clubId: null }, { club: clubSideWhere(query.clubs) }] } : { club: clubSideWhere(query.clubs) }) : {}), ...(query.status ? { status: query.status } : {}) },
    include: { club: { select: { name: true } }, user: { select: { email: true, phone: true, verifiedAt: true, memberships: verifiedMemberships, profile: { select: { name: true, imageUrl: true } } } } },
    orderBy: [{ status: 'desc' }, { createdAt: 'desc' }],
    take: 200,
  });
  return {
    waiting: rows.filter((r) => r.status === 'WAITING').length,
    items: rows.map((r) => ({
      ...letterView(r),
      clubId: r.clubId,
      volunteer: { userId: r.userId, name: r.user.profile?.name ?? r.user.email ?? 'Volunteer', email: r.user.email, phone: r.user.phone, photoUrl: r.user.profile?.imageUrl ?? null, verified: isVerified(r.user) },
      canReview: r.status === 'WAITING' && canSign(access, r.clubId),
    })),
  };
}

async function loadForReview(access: PortalAccess, letterId: string) {
  const l = await prisma.recommendationLetter.findUnique({ where: { id: letterId } });
  if (!l) throw new NotFoundError('Letter not found.');
  await requireClubOrHeadOffice(access, l.clubId);
  return l;
}

/** The letter page: the request plus what the letter would say. */
export async function getLetter(access: PortalAccess, letterId: string) {
  const l = await loadForReview(access, letterId);
  const club = l.clubId ? await prisma.club.findUnique({ where: { id: l.clubId }, select: { name: true } }) : null;
  return {
    ...letterView({ ...l, club }),
    clubId: l.clubId,
    facts: (l.facts as unknown as LetterFacts | null) ?? (await verifiedContributions(l.userId)),
    rules: await letterRules(l.userId),
    canReview: l.status === 'WAITING' && canSign(access, l.clubId),
  };
}

async function signer(access: PortalAccess, clubId: string | null) {
  const user = await prisma.portalUser.findUniqueOrThrow({ where: { id: access.portalUserId }, include: { roles: true } });
  if (!clubId) {
    const national = user.roles.find((r) => r.scope === 'NATIONAL');
    return { name: user.name, title: `${national?.title || (user.isSuperAdmin ? 'Founder' : 'National team')}, Zero Plastic Movement` };
  }
  const club = await prisma.club.findUniqueOrThrow({ where: { id: clubId }, select: { name: true } });
  const role = user.roles.find((r) => r.scope === 'CLUB' && r.scopeId === clubId);
  const title = role?.title || (role?.isCoordinator ? 'Coordinator' : role?.isAdvisor ? 'Advisor' : role ? 'President' : user.isSuperAdmin ? 'Founder' : 'Chapter leader');
  return { name: user.name, title: user.isSuperAdmin && !role ? `${title}, Zero Plastic Movement` : `${title}, ${club.name}` };
}

export async function approveLetter(access: PortalAccess, letterId: string, leaderNote: string | undefined, now = new Date()) {
  const l = await loadForReview(access, letterId);
  if (!canSign(access, l.clubId)) throw new ForbiddenError('Only the chapter’s leaders can sign its letters.');
  if (l.status !== 'WAITING') throw new ConflictError('This request was already answered.');
  const facts = await verifiedContributions(l.userId);
  const s = await signer(access, l.clubId);
  await prisma.recommendationLetter.update({
    where: { id: l.id },
    data: {
      status: 'APPROVED',
      leaderNote: leaderNote?.trim() || null,
      reviewedById: access.portalUserId,
      reviewedAt: now,
      signerName: s.name,
      signerTitle: s.title,
      facts: facts as unknown as Prisma.InputJsonValue,
    },
  });
  await notifyVolunteers([l.userId], 'LETTER_UPDATE', {
    title: 'Your recommendation letter is ready',
    body: `Download it from Awards. Signed by ${s.name}.`,
    link: `letter:${l.id}`,
  });
  return getLetter(access, l.id);
}

export async function rejectLetter(access: PortalAccess, letterId: string, reason: string, now = new Date()) {
  const l = await loadForReview(access, letterId);
  if (!canSign(access, l.clubId)) throw new ForbiddenError('Only the chapter’s leaders can answer its letter requests.');
  if (l.status !== 'WAITING') throw new ConflictError('This request was already answered.');
  if (!reason.trim()) throw new BadRequestError('Give a reason.');
  await prisma.recommendationLetter.update({
    where: { id: l.id },
    data: { status: 'REJECTED', rejectReason: reason.trim(), reviewedById: access.portalUserId, reviewedAt: now },
  });
  await notifyVolunteers([l.userId], 'LETTER_UPDATE', {
    title: 'About your recommendation letter',
    body: reason.trim(),
    link: `letter:${l.id}`,
  });
  return getLetter(access, l.id);
}

export async function portalLetterPdf(access: PortalAccess, letterId: string) {
  return letterPdf(await loadForReview(access, letterId));
}

// ---------- PDF ----------

async function letterPdf(l: RecommendationLetter): Promise<{ filename: string; pdf: Buffer }> {
  if (l.status !== 'APPROVED' || !l.facts) throw new ConflictError('The letter is ready once it is approved.');
  const f = l.facts as unknown as LetterFacts;
  const doc = new PDFDocument({ size: 'A4', margin: 64, info: { Title: `Recommendation letter ${l.number}`, Author: 'Zero Plastic Movement' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const ink = '#111111';
  doc.fillColor('#082E45').font('Helvetica-Bold').fontSize(18).text('Zero Plastic Movement');
  doc.fillColor('#555555').font('Helvetica').fontSize(9).text(`Sri Lanka · Letter no. ${l.number}`);
  doc.moveDown(2);
  doc.fillColor(ink).fontSize(11).text(day(l.reviewedAt) ?? '');
  doc.moveDown();
  doc.text(l.addressedTo ? `To ${l.addressedTo}` : 'To whom it may concern');
  doc.moveDown();
  doc.font('Helvetica-Bold').text(`Recommendation for ${f.name}`);
  doc.moveDown();
  const hours = hoursText(f.minutes);
  doc.font('Helvetica').text(
    `${f.name} has been a Volunteer with Zero Plastic Movement${f.chapter ? ` through the ${f.chapter}` : ''}${f.memberSince ? ` since ${f.memberSince}` : ''}. ` +
      `Our records show ${hours} of verified volunteering (${f.points.toLocaleString('en-GB')} volunteer points) across ${f.projectCount} project${f.projectCount === 1 ? '' : 's'}.`,
    { align: 'justify' },
  );
  if (f.projects.length) {
    doc.moveDown().text('Projects attended include:');
    for (const p of f.projects.slice(0, 8)) doc.text(`•  ${p.title}${p.date ? `, ${p.date}` : ''}`, { indent: 12 });
  }
  if (f.roles.length || f.positions.length) {
    doc.moveDown().text('Leadership:');
    for (const r of f.roles.slice(0, 6)) doc.text(`•  ${r.title}, ${r.project}`, { indent: 12 });
    for (const p of f.positions.slice(0, 6)) doc.text(`•  ${p.title}, ${p.chapter} (${p.term})`, { indent: 12 });
  }
  if (f.gems > 0) {
    doc.moveDown().text(`${f.name} has also earned ${f.gems} gems for good deeds for the environment, checked by ${l.clubId ? 'chapter leaders' : 'our team'}.`, { align: 'justify' });
  }
  if (l.leaderNote) doc.moveDown().text(l.leaderNote, { align: 'justify' });
  doc.moveDown().text(`We recommend ${f.name} ${l.purpose ? `for ${l.purpose}` : 'without reservation'}.`, { align: 'justify' });
  doc.moveDown(3);
  doc.font('Helvetica-Bold').text(l.signerName ?? '');
  doc.font('Helvetica').text(l.signerTitle ?? '');
  doc.moveDown(2);
  doc.fillColor('#555555').fontSize(8).text(`This letter lists only contributions verified in the Zero Plastic Movement system. Letter no. ${l.number}.`);
  doc.end();
  return { filename: `zeroplastic-letter-${l.number}.pdf`, pdf: await done };
}
