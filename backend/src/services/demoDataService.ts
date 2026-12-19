import { randomBytes, randomUUID } from 'crypto';
import { prisma } from '../config/prisma';
import { ConflictError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { hashPassword } from '../utils/password';

// Super admin only: a small, clearly labelled set of test data so the portal can be tried
// end to end before real chapters and Volunteers exist. Everything it creates can be removed
// again with removeDemoData. Emails use example.org (reserved, never delivered).

export const DEMO_DISTRICT = 'Demo District';
const DEMO_EMAIL_SUFFIX = '.demo@example.org';

const PORTAL_ACCOUNTS = [
  { key: 'districtDirector', name: 'Demo District Director', email: `district.director${DEMO_EMAIL_SUFFIX}`, label: 'District Director' },
  { key: 'universityCoordinator', name: 'Demo University Coordinator', email: `uni.coordinator${DEMO_EMAIL_SUFFIX}`, label: 'University chapter leader (club admin)' },
  { key: 'chapterLeader', name: 'Demo Chapter Leader', email: `chapter.leader${DEMO_EMAIL_SUFFIX}`, label: 'District club leader (club admin)' },
] as const;

const VOLUNTEER_NAMES = [
  'Amaya Demo', 'Nimal Demo', 'Sachini Demo', 'Ruwan Demo', 'Dilani Demo', 'Tharindu Demo',
  'Ishara Demo', 'Kasun Demo', 'Hiruni Demo', 'Chamath Demo', 'Minuri Demo',
];

function demoPassword(): string {
  // 16 characters, easy to type: no look-alike letters.
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(16);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export async function getDemoStatus() {
  const district = await prisma.district.findUnique({ where: { name: DEMO_DISTRICT } });
  return {
    exists: Boolean(district),
    accounts: PORTAL_ACCOUNTS.map((a) => ({ name: a.name, email: a.email, role: a.label })),
  };
}

export async function createDemoData(createdById: string) {
  if (await prisma.district.findUnique({ where: { name: DEMO_DISTRICT } })) {
    throw new ConflictError('Demo data already exists. Remove it first to create it again.');
  }
  const taken = await prisma.portalUser.findFirst({ where: { email: { in: PORTAL_ACCOUNTS.map((a) => a.email) } } });
  if (taken) throw new ConflictError('A demo portal account already exists. Remove the demo data first.');

  const password = demoPassword();
  const passwordHash = await hashPassword(password);
  const now = new Date();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

  await prisma.$transaction(async (tx) => {
    const district = await tx.district.create({
      data: { name: DEMO_DISTRICT, about: 'Test district for trying the portal. Safe to remove.' },
    });
    const districtClub = await tx.club.create({
      data: {
        districtId: district.id,
        type: 'DISTRICT',
        name: 'Demo District Club',
        about: 'Test district club. Volunteers join straight away.',
        contactEmail: `club${DEMO_EMAIL_SUFFIX}`,
        createdById,
      },
    });
    const uniClub = await tx.club.create({
      data: {
        districtId: district.id,
        type: 'UNIVERSITY',
        name: 'Demo University Chapter',
        university: 'Demo University',
        about: 'Test university chapter. New Volunteers need approval.',
        contactEmail: `uni${DEMO_EMAIL_SUFFIX}`,
        createdById,
      },
    });

    const roles = {
      districtDirector: { scope: 'DISTRICT' as const, scopeId: district.id, title: 'District Director', isClubAdmin: false },
      universityCoordinator: { scope: 'CLUB' as const, scopeId: uniClub.id, title: 'University coordinator', isClubAdmin: true },
      chapterLeader: { scope: 'CLUB' as const, scopeId: districtClub.id, title: 'President', isClubAdmin: true },
    };
    for (const a of PORTAL_ACCOUNTS) {
      await tx.portalUser.create({
        data: {
          email: a.email,
          name: a.name,
          phone: '+94770000000',
          passwordHash,
          createdById,
          roles: { create: [roles[a.key]] },
        },
      });
    }

    // Volunteers: 6 active in the district club (one suspended), 2 active in the university
    // chapter, and 3 waiting for approval there (one switching from the district club).
    const plan: Array<{ club: string; status: 'ACTIVE' | 'SUSPENDED' | 'PENDING'; days: number; faculty?: string; year?: number; previous?: string }> = [
      ...[1, 3, 8, 15, 30].map((d) => ({ club: districtClub.id, status: 'ACTIVE' as const, days: d })),
      { club: districtClub.id, status: 'SUSPENDED', days: 45 },
      { club: uniClub.id, status: 'ACTIVE', days: 5, faculty: 'Science', year: 2 },
      { club: uniClub.id, status: 'ACTIVE', days: 20, faculty: 'Engineering', year: 3 },
      { club: uniClub.id, status: 'PENDING', days: 1, faculty: 'Arts', year: 1 },
      { club: uniClub.id, status: 'PENDING', days: 2, faculty: 'Law', year: 2 },
      { club: uniClub.id, status: 'PENDING', days: 3, faculty: 'Medicine', year: 1, previous: districtClub.id },
    ];
    for (const [i, p] of plan.entries()) {
      const n = i + 1;
      const userId = randomUUID();
      await tx.user.create({
        data: {
          id: userId,
          email: `volunteer${n}${DEMO_EMAIL_SUFFIX}`,
          phone: `+9477900${String(n).padStart(4, '0')}`,
          detailsCompletedAt: daysAgo(p.days + 1),
          profile: { create: { name: VOLUNTEER_NAMES[i] } },
        },
      });
      if (p.previous) {
        // Switching: still active in the district club while the university request waits.
        await tx.clubMembership.create({
          data: { clubId: p.previous, userId, status: 'ACTIVE', joinedAt: daysAgo(60), requestedAt: daysAgo(60) },
        });
      }
      await tx.clubMembership.create({
        data: {
          clubId: p.club,
          userId,
          status: p.status,
          requestedAt: daysAgo(p.days),
          joinedAt: p.status === 'PENDING' ? null : daysAgo(p.days),
          faculty: p.faculty,
          studyYear: p.year,
          universityEmail: p.faculty ? `student${n}.demo@uni.example.org` : null,
          previousClubId: p.previous ?? null,
          reason: p.status === 'SUSPENDED' ? 'Demo: suspended for testing' : null,
          decidedAt: p.status === 'SUSPENDED' ? daysAgo(2) : null,
        },
      });
    }
  });

  logger.info(`Demo data created by ${createdById}`);
  return {
    password,
    accounts: PORTAL_ACCOUNTS.map((a) => ({ name: a.name, email: a.email, role: a.label })),
    district: DEMO_DISTRICT,
    chapters: ['Demo District Club', 'Demo University Chapter'],
    volunteers: { districtClub: 6, universityChapter: 2, waitingForApproval: 3 },
  };
}


/** Removes everything createDemoData made, including any memberships in the demo chapters. */
export async function removeDemoData(removedById: string) {
  const district = await prisma.district.findUnique({ where: { name: DEMO_DISTRICT }, include: { clubs: true } });
  const portalEmails = PORTAL_ACCOUNTS.map((a) => a.email);
  if (!district && !(await prisma.portalUser.count({ where: { email: { in: portalEmails } } }))) {
    throw new NotFoundError('There is no demo data to remove');
  }
  const clubIds = district?.clubs.map((c) => c.id) ?? [];
  await prisma.$transaction(async (tx) => {
    await tx.portalUser.deleteMany({ where: { email: { in: portalEmails } } });
    if (clubIds.length) {
      // Projects (and their partners, documents, reviews, history by cascade) in demo chapters.
      await tx.project.deleteMany({ where: { clubId: { in: clubIds } } });
      await tx.portalRole.deleteMany({ where: { scope: 'CLUB', scopeId: { in: clubIds } } });
      await tx.clubMembership.deleteMany({ where: { clubId: { in: clubIds } } });
    }
    if (district) await tx.portalRole.deleteMany({ where: { scope: 'DISTRICT', scopeId: district.id } });
    await tx.user.deleteMany({ where: { email: { endsWith: DEMO_EMAIL_SUFFIX } } });
    if (clubIds.length) await tx.club.deleteMany({ where: { id: { in: clubIds } } });
    if (district) await tx.district.delete({ where: { id: district.id } });
  });
  logger.info(`Demo data removed by ${removedById}`);
}
