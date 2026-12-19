import PDFDocument from 'pdfkit';
import { prisma } from '../config/prisma';
import { PortalAccess } from './portalAccess';
import { attendedMinutes, pointsFor } from './participationService';
import { ConflictError, NotFoundError } from '../utils/errors';

// Points, levels and the 500-point certificate (plan build step 5, design journey 6).
// Added points come from PointsEntry rows (written when a report is approved).
// Pending points are worked out live from attendance, the same way the project screen does.

export interface Level {
  key: 'ROOKIE' | 'CERTIFIED' | 'HERO' | 'SUPER_HERO' | 'LEGENDARY';
  name: string;
  min: number;
}

// The design names 500 (certificate), 1,000 Hero, 2,000 Super Hero and 3,000+ Legendary.
// It doesn't name the steps below 1,000, so "Rookie" and "Certified" are our labels.
export const LEVELS: Level[] = [
  { key: 'ROOKIE', name: 'Rookie', min: 0 },
  { key: 'CERTIFIED', name: 'Certified', min: 500 },
  { key: 'HERO', name: 'Hero', min: 1000 },
  { key: 'SUPER_HERO', name: 'Super Hero', min: 2000 },
  { key: 'LEGENDARY', name: 'Legendary', min: 3000 },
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

/** Added points per volunteer (REVERSED entries don't count). */
export async function addedTotals(userIds: string[]): Promise<Map<string, { points: number; minutes: number }>> {
  if (!userIds.length) return new Map();
  const rows = await prisma.pointsEntry.groupBy({
    by: ['userId'],
    where: { userId: { in: userIds }, status: 'ADDED' },
    _sum: { points: true, minutes: true },
  });
  return new Map(rows.map((r) => [r.userId, { points: Number(r._sum.points ?? 0), minutes: r._sum.minutes ?? 0 }]));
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
  projectId: string;
  title: string | null;
  date: Date | null;
  clubName: string;
  minutes: number;
  points: number;
  status: 'PENDING' | 'ADDED';
  addedAt: Date | null;
};

/** Every project with its points: Added (report approved) and Pending (report not approved yet). */
async function historyItems(userId: string, now: Date): Promise<HistoryItem[]> {
  const projectSelect = { id: true, title: true, startAt: true, durationMinutes: true, status: true, deletedAt: true, club: { select: { name: true } }, report: { select: { status: true } } } as const;
  const [entries, atts, fixes] = await Promise.all([
    prisma.pointsEntry.findMany({ where: { userId, status: 'ADDED' }, include: { project: { select: projectSelect } } }),
    prisma.attendance.findMany({ where: { userId }, include: { project: { select: projectSelect } } }),
    prisma.attendanceFix.findMany({ where: { userId }, include: { project: { select: projectSelect } } }),
  ]);
  const items: HistoryItem[] = entries.map((e) => ({
    projectId: e.projectId,
    title: e.project.title,
    date: e.project.startAt,
    clubName: e.project.club.name,
    minutes: e.minutes,
    points: Number(e.points),
    status: 'ADDED',
    addedAt: e.addedAt,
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
    if (project.deletedAt || project.status === 'CANCELLED' || project.report?.status === 'APPROVED') continue;
    items.push({
      projectId,
      title: project.title,
      date: project.startAt,
      clubName: project.club.name,
      minutes,
      points: pointsFor(minutes),
      status: 'PENDING',
      addedAt: null,
    });
  }
  return items;
}

function monthKey(d: Date | null) {
  if (!d) return 'unknown';
  // Sri Lanka time, so a late-evening project lands in the right month.
  const local = new Date(d.getTime() + 330 * 60 * 1000);
  return `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Points summary plus history grouped by month (newest first; Pending before Added in each month). */
export async function pointsOverview(userId: string, now = new Date()) {
  const items = await historyItems(userId, now);
  const added = items.filter((i) => i.status === 'ADDED');
  const points = round2(added.reduce((s, i) => s + i.points, 0));
  const minutes = added.reduce((s, i) => s + i.minutes, 0);
  const pendingPoints = round2(items.filter((i) => i.status === 'PENDING').reduce((s, i) => s + i.points, 0));

  if (points >= CERTIFICATE_POINTS) await issueDueCertificates([userId], now);
  const cert = await prisma.certificate.findUnique({ where: { userId } });

  const byMonth = new Map<string, HistoryItem[]>();
  for (const i of items) {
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

  return {
    points,
    pendingPoints,
    hours: round2(minutes / 60),
    projects: added.length,
    ...levelFor(points),
    levels: LEVELS.map((l) => ({ ...l, reached: points >= l.min })),
    certificate: {
      points: CERTIFICATE_POINTS,
      unlocked: !!cert,
      number: cert ? certificateNumber(cert.number, cert.issuedAt) : null,
      issuedAt: cert?.issuedAt ?? null,
      // The app shows the popup once, on the next open after reaching 500.
      showPopup: !!cert && !cert.seenAt,
    },
    history,
  };
}

export async function markCertificateSeen(userId: string, now = new Date()) {
  const cert = await prisma.certificate.findUnique({ where: { userId } });
  if (!cert) throw new NotFoundError('No certificate yet: it unlocks at 500 points');
  if (!cert.seenAt) await prisma.certificate.update({ where: { userId }, data: { seenAt: now } });
}

function certificateNumber(n: number, issuedAt: Date) {
  return `ZPM-${issuedAt.getUTCFullYear()}-${String(n).padStart(6, '0')}`;
}

// ---------- PDF ----------

const NAVY = '#082E45';
const LIME = '#8BBA35';

/** Draws the certificate. Uses the volunteer's locked name, so it never changes once issued. */
export async function certificatePdf(userId: string): Promise<{ filename: string; pdf: Buffer }> {
  await pointsOverview(userId); // issues it if the volunteer just crossed 500
  const cert = await prisma.certificate.findUnique({ where: { userId }, include: { user: { include: { profile: true } } } });
  if (!cert) throw new NotFoundError('No certificate yet: it unlocks at 500 points');
  const name = cert.user.profile?.name?.trim();
  if (!name) throw new ConflictError('Add your name to your profile first: it prints on the certificate');
  const number = certificateNumber(cert.number, cert.issuedAt);
  const date = cert.issuedAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Colombo' });

  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 0, info: { Title: `Certificate ${number}`, Author: 'Zero Plastic Movement' } });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));

  const W = doc.page.width;
  const H = doc.page.height;
  doc.rect(0, 0, W, H).fill('#FFFFFF');
  doc.rect(0, 0, W, 96).fill(NAVY);
  doc.rect(0, 96, W, 6).fill(LIME);
  doc.rect(0, H - 24, W, 24).fill(NAVY);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(22).text('ZERO PLASTIC MOVEMENT', 0, 38, { width: W, align: 'center', characterSpacing: 3 });

  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(34).text('Certificate of Appreciation', 0, 150, { width: W, align: 'center' });
  doc.fillColor('#4A5B66').font('Helvetica').fontSize(14).text('This certificate is proudly presented to', 0, 210, { width: W, align: 'center' });
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(30).text(name, 60, 245, { width: W - 120, align: 'center' });
  doc.moveTo(W / 2 - 200, 292).lineTo(W / 2 + 200, 292).lineWidth(1.5).strokeColor(LIME).stroke();
  doc
    .fillColor('#4A5B66')
    .font('Helvetica')
    .fontSize(14)
    .text(
      `for earning ${CERTIFICATE_POINTS} volunteer points through hands-on service for cleaner, plastic-free communities as a Zero Plastic Movement Volunteer.`,
      130,
      312,
      { width: W - 260, align: 'center', lineGap: 4 },
    );

  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(12).text(date, 120, 440, { width: 220, align: 'center' });
  doc.moveTo(120, 460).lineTo(340, 460).lineWidth(1).strokeColor('#B8C4CC').stroke();
  doc.fillColor('#4A5B66').font('Helvetica').fontSize(10).text('Date issued', 120, 466, { width: 220, align: 'center' });

  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(12).text(number, W - 340, 440, { width: 220, align: 'center' });
  doc.moveTo(W - 340, 460).lineTo(W - 120, 460).lineWidth(1).strokeColor('#B8C4CC').stroke();
  doc.fillColor('#4A5B66').font('Helvetica').fontSize(10).text('Certificate number', W - 340, 466, { width: 220, align: 'center' });

  doc.end();
  return { filename: `zero-plastic-certificate-${number}.pdf`, pdf: await done };
}

// ---------- portal ----------

async function requireVolunteerInClub(access: PortalAccess, clubId: string, membershipId: string) {
  // Same scope rule as the Volunteer profile: leaders of the chapter, its District Director, national.
  const { getClubVolunteer } = await import('./clubAdminService');
  const v = await getClubVolunteer(access, clubId, membershipId);
  return v.userId;
}

export async function portalVolunteerPoints(access: PortalAccess, clubId: string, membershipId: string, now = new Date()) {
  const userId = await requireVolunteerInClub(access, clubId, membershipId);
  return pointsOverview(userId, now);
}

export async function portalCertificatePdf(access: PortalAccess, clubId: string, membershipId: string) {
  const userId = await requireVolunteerInClub(access, clubId, membershipId);
  return certificatePdf(userId);
}
