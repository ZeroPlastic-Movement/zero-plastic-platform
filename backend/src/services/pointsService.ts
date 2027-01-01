import { formatVolunteerNumber } from './volunteerNumberService';
import path from 'path';
import PDFDocument from 'pdfkit';
import { prisma } from '../config/prisma';
import { PortalAccess } from './portalAccess';
import { attendedMinutes, pointsFor } from './participationService';
import { ConflictError, NotFoundError } from '../utils/errors';
import { studentVerificationNeeded } from './studentVerificationService';
import { organiserName } from './projectAccess';
import { myOldApp, oldAppItems } from './oldAppService';
import { layoutName } from '../utils/nameLetters';

// Points, levels and the 500-point certificate (plan build step 5, design journey 6).
// Added points come from PointsEntry rows (written when a report is approved).
// Pending points are worked out live from attendance, the same way the project screen does.

export interface Level {
  key: 'ROOKIE' | 'CERTIFIED' | 'HERO' | 'SUPER_HERO' | 'LEGENDARY' | 'TITAN' | 'PLATINUM';
  name: string;
  min: number;
}

// The design names 500 (certificate), 1,000 Hero, 2,000 Super Hero and 3,000 Legendary.
// Titan and Platinum were added on 25 Dec 2026. The level is always worked out from the total,
// so a new step here applies at once to everyone who already has the points.
// It doesn't name the steps below 1,000, so "Rookie" and "Certified" are our labels.
export const LEVELS: Level[] = [
  { key: 'ROOKIE', name: 'Rookie', min: 0 },
  { key: 'CERTIFIED', name: 'Certified', min: 500 },
  { key: 'HERO', name: 'Hero', min: 1000 },
  { key: 'SUPER_HERO', name: 'Super Hero', min: 2000 },
  { key: 'LEGENDARY', name: 'Legendary', min: 3000 },
  { key: 'TITAN', name: 'Titan', min: 5000 },
  { key: 'PLATINUM', name: 'Platinum', min: 7000 },
];
export const CERTIFICATE_POINTS = 500;
/** "Close to next level" on the Volunteers list: this many points or fewer to go. */
export const CLOSE_TO_NEXT_LEVEL = 100;

export function levelFor(points: number) {
  let i = 0;
  while (i + 1 < LEVELS.length && points >= LEVELS[i + 1].min) i++;
  const level = LEVELS[i];
  const next = LEVELS[i + 1] ?? null;
  const progressPercent = next ? Math.floor(((points - level.min) / (next.min - level.min)) * 100) : 100;
  return {
    level,
    nextLevel: next ? { ...next, pointsToGo: round2(next.min - points) } : null,
    progressPercent,
  };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/** Added points per volunteer (REVERSED entries don't count), including manual points and linked old app history. */
export async function addedTotals(userIds: string[]): Promise<Map<string, { points: number; minutes: number }>> {
  if (!userIds.length) return new Map();
  const [rows, bonuses, old] = await Promise.all([
    prisma.pointsEntry.groupBy({
      by: ['userId'],
      where: { userId: { in: userIds }, status: 'ADDED' },
      _sum: { points: true, minutes: true },
    }),
    prisma.bonusPoints.groupBy({ by: ['userId'], where: { userId: { in: userIds }, status: 'ADDED' }, _sum: { points: true } }),
    prisma.oldAppEntry.groupBy({ by: ['userId'], where: { userId: { in: userIds }, duplicate: false, excluded: false }, _sum: { points: true, minutes: true } }),
  ]);
  const totals = new Map(rows.map((r) => [r.userId, { points: Number(r._sum.points ?? 0), minutes: r._sum.minutes ?? 0 }]));
  for (const b of bonuses) {
    const t = totals.get(b.userId) ?? { points: 0, minutes: 0 };
    totals.set(b.userId, { points: round2(t.points + (b._sum.points ?? 0)), minutes: t.minutes });
  }
  for (const o of old) {
    const t = totals.get(o.userId!) ?? { points: 0, minutes: 0 };
    totals.set(o.userId!, { points: round2(t.points + Number(o._sum.points ?? 0)), minutes: t.minutes + (o._sum.minutes ?? 0) });
  }
  return totals;
}

/** Issue the certificate to anyone who has reached 500 points and doesn't have one yet. */
export async function issueDueCertificates(userIds: string[], now = new Date()) {
  const totals = await addedTotals(userIds);
  const due = [...totals].filter(([, t]) => t.points >= CERTIFICATE_POINTS).map(([userId]) => userId);
  if (!due.length) return 0;
  const res = await prisma.certificate.createMany({ data: due.map((userId) => ({ userId, issuedAt: now })), skipDuplicates: true });
  return res.count;
}

type HistoryItem = {
  /** Project id, the manual award's id, or the old app entry's id. */
  id: string;
  kind: 'PROJECT' | 'BONUS' | 'OLD_APP';
  projectId: string | null;
  /** Manual points: why they were given. */
  reason: string | null;
  title: string | null;
  date: Date | null;
  clubName: string;
  minutes: number;
  points: number;
  /** SUSPENDED: the project was suspended and these points were taken back (shown in red, not counted). */
  status: 'PENDING' | 'ADDED' | 'SUSPENDED';
  addedAt: Date | null;
  /** Newer marks rules: the two parts of `points`, and the Volunteer's committee role and rating. Null: no split recorded. */
  participation?: number | null;
  contribution?: number | null;
  committee?: { title: string; rating: number } | null;
  /** Why the project was suspended (SUSPENDED items only). */
  suspendReason?: string | null;
  /** Manual points: who gave them (portal only). */
  addedBy?: string | null;
  /** Old app: checked in but never out, so the project's full marks were given. */
  noCheckOut?: boolean;
};

export const OLD_APP_CLUB = 'Old app';

/** Every project with its points: Added (report approved) and Pending (report not approved yet). */
export async function historyItems(userId: string, now: Date): Promise<HistoryItem[]> {
  const projectSelect = { id: true, title: true, startAt: true, durationMinutes: true, fixedPoints: true, extraMarks: true, markingPolicy: true, separateCheckOut: true, status: true, deletedAt: true, suspendReason: true, club: { select: { name: true } }, report: { select: { status: true } } } as const;
  const [entries, atts, fixes, ratings] = await Promise.all([
    // REVERSED entries belong to suspended projects: still listed, in red.
    prisma.pointsEntry.findMany({ where: { userId }, include: { project: { select: projectSelect } } }),
    prisma.attendance.findMany({ where: { userId }, include: { project: { select: projectSelect } } }),
    prisma.attendanceFix.findMany({ where: { userId }, include: { project: { select: projectSelect } } }),
    prisma.committeeRating.findMany({ where: { userId } }),
  ]);
  const ratingBy = new Map(ratings.map((r) => [r.projectId, { title: r.title, rating: r.rating }]));
  const items: HistoryItem[] = entries.map((e) => ({
    id: e.projectId,
    kind: 'PROJECT',
    reason: null,
    projectId: e.projectId,
    title: e.project.title,
    date: e.project.startAt,
    clubName: organiserName(e.project),
    minutes: e.minutes,
    points: Number(e.points),
    status: e.status === 'REVERSED' ? 'SUSPENDED' : 'ADDED',
    addedAt: e.addedAt,
    participation: e.participation === null ? null : Number(e.participation),
    contribution: e.contribution === null ? null : Number(e.contribution),
    committee: e.contribution === null ? null : (ratingBy.get(e.projectId) ?? null),
    ...(e.status === 'REVERSED' ? { suspendReason: e.project.suspendReason } : {}),
  }));
  const done = new Set(entries.map((e) => e.projectId));
  const fixBy = new Map(fixes.map((f) => [f.projectId, f]));
  const pendingProjects = new Map<string, { project: (typeof atts)[number]['project']; minutes: number }>();
  for (const a of atts) {
    const fix = fixBy.get(a.projectId);
    pendingProjects.set(a.projectId, { project: a.project, minutes: fix ? fix.minutes : attendedMinutes(a.project, a, now) });
  }
  // A leader can mark someone as attended who never checked in.
  for (const f of fixes) if (!pendingProjects.has(f.projectId)) pendingProjects.set(f.projectId, { project: f.project, minutes: f.minutes });
  for (const [projectId, { project, minutes }] of pendingProjects) {
    const fix = fixBy.get(projectId);
    if (done.has(projectId) || minutes <= 0 || fix?.status === 'NO_SHOW') continue;
    if (project.deletedAt || project.status === 'CANCELLED') continue;
    const suspended = project.status === 'SUSPENDED';
    if (!suspended && project.report?.status === 'APPROVED') continue;
    items.push({
      id: projectId,
      kind: 'PROJECT',
      reason: null,
      projectId,
      title: project.title,
      date: project.startAt,
      clubName: organiserName(project),
      minutes,
      points: pointsFor(minutes, project),
      status: suspended ? 'SUSPENDED' : 'PENDING',
      addedAt: null,
      ...(suspended ? { suspendReason: project.suspendReason } : {}),
    });
  }
  // Manual points: added, or waiting for the District Director (shown as Pending).
  const bonuses = await prisma.bonusPoints.findMany({
    where: { userId, status: { in: ['ADDED', 'WAITING_APPROVAL', 'REVERSED'] } },
    include: { club: { select: { name: true } }, project: { select: { title: true, suspendReason: true } } },
  });
  for (const b of bonuses) {
    // Manual points that were still waiting when the project was suspended were never received.
    if (b.status === 'REVERSED' && b.reversedFrom !== 'ADDED') continue;
    items.push({
      id: b.id,
      kind: 'BONUS',
      projectId: b.projectId,
      reason: b.reason,
      title: (b.projectName ?? b.project?.title) ? `Extra points: ${b.projectName ?? b.project?.title}` : 'Extra points',
      // The day of the work, so it sits in the right month. Older awards have no date of their own.
      date: b.projectDate ?? b.createdAt,
      clubName: b.club?.name ?? 'Zero Plastic Movement',
      minutes: 0,
      points: b.points,
      status: b.status === 'ADDED' ? 'ADDED' : b.status === 'REVERSED' ? 'SUSPENDED' : 'PENDING',
      addedAt: b.status === 'ADDED' || b.status === 'REVERSED' ? (b.reviewedAt ?? b.createdAt) : null,
      ...(b.status === 'REVERSED' ? { suspendReason: b.project?.suspendReason ?? null } : {}),
    });
  }
  for (const o of await oldAppItems(userId)) {
    items.push({
      id: o.id,
      kind: 'OLD_APP',
      projectId: null,
      reason: null,
      title: o.title,
      date: o.date,
      clubName: OLD_APP_CLUB,
      minutes: o.minutes,
      points: o.points,
      status: 'ADDED',
      addedAt: null,
      noCheckOut: o.noCheckOut,
    });
  }
  return items;
}

/** First day as a Volunteer: the first record in the old app when there is one, else the sign-up here. */
export function sinceDate(u: { createdAt: Date; volunteerSince: Date | null }) {
  return u.volunteerSince && u.volunteerSince < u.createdAt ? u.volunteerSince : u.createdAt;
}

function sumOf(items: HistoryItem[], points: (i: HistoryItem) => number) {
  return round2(items.reduce((s, i) => s + points(i), 0));
}

function monthKey(d: Date | null) {
  if (!d) return 'unknown';
  // Sri Lanka time, so a late-evening project lands in the right month.
  const local = new Date(d.getTime() + 330 * 60 * 1000);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Points summary plus history grouped by month (newest first; Pending before Added in each month).
 * `oldAppApart`: old app projects come only in `oldApp`, for screens with an "Old app history" section.
 * App versions before 2.0.2 have no such section, so they get them in the monthly history.
 */
export async function pointsOverview(userId: string, now = new Date(), oldAppApart = false) {
  const items = await historyItems(userId, now);
  const oldItems = items.filter((i) => i.kind === 'OLD_APP');
  const added = items.filter((i) => i.status === 'ADDED');
  const points = round2(added.reduce((s, i) => s + i.points, 0));
  const minutes = added.reduce((s, i) => s + i.minutes, 0);
  const pendingPoints = round2(items.filter((i) => i.status === 'PENDING').reduce((s, i) => s + i.points, 0));
  // Only points that had been added count as "taken back" (not pending ones that never arrived).
  const suspendedPoints = round2(items.filter((i) => i.status === 'SUSPENDED' && i.addedAt).reduce((s, i) => s + i.points, 0));

  if (points >= CERTIFICATE_POINTS) await issueDueCertificates([userId], now);
  const issued = await prisma.certificate.findUnique({ where: { userId } });
  // A certificate is withdrawn while a suspension or deleted extra points keep the Volunteer under 500, and comes back at 500.
  const withdrawn = !!issued && points < CERTIFICATE_POINTS;
  const cert = withdrawn ? null : issued;

  const byMonth = new Map<string, HistoryItem[]>();
  for (const i of oldAppApart ? items.filter((x) => x.kind !== 'OLD_APP') : items) {
    const k = monthKey(i.date);
    byMonth.set(k, [...(byMonth.get(k) ?? []), i]);
  }
  const history = [...byMonth.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, list]) => ({
      month,
      points: round2(list.filter((i) => i.status === 'ADDED').reduce((s, i) => s + i.points, 0)),
      items: list.sort((a, b) =>
        a.status !== b.status ? (a.status === 'PENDING' ? -1 : 1) : (b.date?.getTime() ?? 0) - (a.date?.getTime() ?? 0),
      ),
    }));

  const [user, mine] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { createdAt: true, volunteerSince: true, volunteerNumber: true, profile: { select: { name: true, certificateName: true } } } }),
    myOldApp(userId),
  ]);

  return {
    points,
    pendingPoints,
    // Points taken back because a project was suspended (history shows them in red).
    suspendedPoints,
    hours: round2(minutes / 60),
    projects: added.filter((i) => i.kind !== 'BONUS').length,
    // Where the total comes from. `earlier` has no split: it was never recorded.
    breakdown: {
      participation: sumOf(added, (i) => i.participation ?? 0),
      contribution: sumOf(added, (i) => i.contribution ?? 0),
      extra: sumOf(added, (i) => (i.kind === 'BONUS' ? i.points : 0)),
      earlierThisApp: sumOf(added, (i) => (i.kind === 'PROJECT' && i.participation == null ? i.points : 0)),
      oldApp: sumOf(added, (i) => (i.kind === 'OLD_APP' ? i.points : 0)),
    },
    volunteerSince: sinceDate(user),
    volunteerNumber: formatVolunteerNumber(user.volunteerNumber),
    // Projects and marks from the old app, already counted in the totals above.
    oldApp: {
      ...mine,
      points: round2(oldItems.reduce((s, i) => s + i.points, 0)),
      projects: oldItems.length,
      items: oldItems.map((i) => ({ id: i.id, title: i.title, date: i.date, points: i.points, minutes: i.minutes, noCheckOut: !!i.noCheckOut })),
    },
    ...levelFor(points),
    levels: LEVELS.map((l) => ({ ...l, reached: points >= l.min })),
    certificate: {
      points: CERTIFICATE_POINTS,
      name: nameOnCertificate(user.profile),
      unlocked: !!cert,
      number: cert ? certificateNumber(cert.number, cert.issuedAt) : null,
      issuedAt: cert?.issuedAt ?? null,
      // The app shows the popup once, on the next open after reaching 500.
      showPopup: !!cert && !cert.seenAt,
      withdrawn,
      // University chapter Volunteers verify their student profile before downloading it.
      needsStudentVerification: await studentVerificationNeeded(userId),
    },
    history,
  };
}

export async function markCertificateSeen(userId: string, now = new Date()) {
  const cert = await prisma.certificate.findUnique({ where: { userId } });
  if (!cert) throw new NotFoundError('No certificate yet. It unlocks at 500 points.');
  if (!cert.seenAt) await prisma.certificate.update({ where: { userId }, data: { seenAt: now } });
}

function certificateNumber(n: number, issuedAt: Date) {
  return `ZPM-${issuedAt.getUTCFullYear()}-${String(n).padStart(6, '0')}`;
}

// ---------- PDF ----------

// The organisation's own certificate design (portrait, 904 x 1280 px), with the signature
// already on it. We write the name, chapter, hours and date over its dotted lines.
const TEMPLATE = path.join(__dirname, '..', '..', 'assets', 'certificate-template.jpg');
const TEMPLATE_W = 904;
const INK = '#111111';

export function hoursText(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const hours = `${h.toLocaleString('en-GB')} ${h === 1 ? 'hour' : 'hours'}`;
  return m ? `${hours} ${m} minutes` : hours;
}

/** The name on the certificate: the one they chose for it, else their profile name. */
const nameOnCertificate = (p: { name: string | null; certificateName: string | null } | null) => p?.certificateName?.trim() || p?.name?.trim() || null;

/** Draws the certificate. Hours are their added hours today. */
export async function certificatePdf(userId: string): Promise<{ filename: string; pdf: Buffer }> {
  const overview = await pointsOverview(userId); // issues it if the volunteer just crossed 500
  const cert = await prisma.certificate.findUnique({ where: { userId }, include: { user: { include: { profile: true } } } });
  if (!cert) throw new NotFoundError('No certificate yet. It unlocks at 500 points.');
  if (overview.certificate.withdrawn) {
    throw new ConflictError('The certificate is withdrawn because the points dropped under 500. It comes back at 500 points.');
  }
  const name = nameOnCertificate(cert.user.profile);
  if (!name) throw new ConflictError('Add your name to your profile first. It prints on the certificate.');
  const [totals, membership] = await Promise.all([
    addedTotals([userId]),
    prisma.clubMembership.findFirst({ where: { userId, status: { in: ['ACTIVE', 'SUSPENDED'] } }, include: { club: { select: { name: true } } } }),
  ]);
  const minutes = totals.get(userId)?.minutes ?? 0;
  const number = certificateNumber(cert.number, cert.issuedAt);
  const date = cert.issuedAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Colombo' });

  const doc = new PDFDocument({ size: 'A4', layout: 'portrait', margin: 0, info: { Title: `Certificate ${number}`, Author: 'ZeroPlastic Movement' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const W = doc.page.width;
  const H = doc.page.height;
  const k = W / TEMPLATE_W; // template pixels to PDF points
  doc.image(TEMPLATE, 0, 0, { width: W, height: H });

  const line = (text: string, topPx: number, size: number, font = 'Helvetica-Bold', x0Px = 150, x1Px = 754) =>
    doc.fillColor(INK).font(font).fontSize(size).text(text, x0Px * k, topPx * k, { width: (x1Px - x0Px) * k, align: 'center', lineBreak: false, ellipsis: true });

  const nameWidth = (724 - 180) * k; // the dotted line
  const nameSize = 20;
  if (/^[\x20-\x7E\u00A0-\u00FF]+$/.test(name)) {
    // A long name gets smaller letters on the same line, so it always prints in full.
    const size = Math.min(nameSize, (nameSize * nameWidth * 0.99) / doc.font('Helvetica-Bold').fontSize(nameSize).widthOfString(name));
    line(name, 428 + ((nameSize - size) * 0.72) / k, size);
  } else {
    // The PDF's own fonts have no Sinhala or Tamil letters.
    const style = { size: nameSize, weight: 700 as const };
    const wide = layoutName(name, style).width;
    if (!wide) throw new ConflictError('Write the name for your certificate in English, Sinhala or Tamil letters. You can add it in Edit profile.');
    const { width, letters } = layoutName(name, { ...style, size: Math.min(nameSize, (nameSize * nameWidth) / wide) });
    const left = 180 * k + (nameWidth - width) / 2;
    const base = 428 * k + nameSize * 0.72;
    for (const l of letters) doc.save().translate(left + l.x, base + l.y).scale(l.scale, -l.scale).path(l.path).fill(INK).restore();
  }
  line(membership?.club.name ?? (cert.user.profile?.independentAt ? 'Independent Volunteer' : ''), 514, 14, 'Helvetica');
  line(hoursText(minutes), 631, 14);
  line(date, 1036, 11, 'Helvetica', 110, 355);
  doc.fillColor('#555555').font('Helvetica').fontSize(7).text(`Certificate no. ${number}`, 0, 1170 * k, { width: W, align: 'center' });

  doc.end();
  return { filename: `zeroplastic-certificate-${number}.pdf`, pdf: await done };
}

// ---------- portal ----------

async function requireVolunteerInClub(access: PortalAccess, clubId: string, membershipId: string) {
  // Same scope rule as the Volunteer profile: leaders of the chapter, its District Director, national.
  const { getClubVolunteer } = await import('./clubAdminService');
  const v = await getClubVolunteer(access, clubId, membershipId);
  return v.userId;
}

export async function portalVolunteerPoints(access: PortalAccess, clubId: string, membershipId: string, now = new Date()) {
  return pointsForLeaders(await requireVolunteerInClub(access, clubId, membershipId), now);
}

/** The Points history tab of a Volunteer's page. The caller has checked that this person may see it. */
export async function pointsForLeaders(userId: string, now = new Date()) {
  const overview = await pointsOverview(userId, now, true);
  // Leaders also see who gave points by hand.
  const items = overview.history.flatMap((m) => m.items).filter((i) => i.kind === 'BONUS');
  const awards = await prisma.bonusPoints.findMany({ where: { id: { in: items.map((i) => i.id) } }, select: { id: true, createdById: true } });
  const people = await prisma.portalUser.findMany({ where: { id: { in: awards.map((a) => a.createdById) } }, select: { id: true, name: true } });
  for (const i of items) i.addedBy = people.find((p) => p.id === awards.find((a) => a.id === i.id)?.createdById)?.name ?? null;
  return overview;
}

export async function portalCertificatePdf(access: PortalAccess, clubId: string, membershipId: string) {
  const userId = await requireVolunteerInClub(access, clubId, membershipId);
  return certificatePdf(userId);
}
