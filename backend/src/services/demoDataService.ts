import { Prisma } from '@prisma/client';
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
    const portalIds: Record<string, string> = {};
    for (const a of PORTAL_ACCOUNTS) {
      const created = await tx.portalUser.create({
        data: {
          email: a.email,
          name: a.name,
          phone: '+94770000000',
          passwordHash,
          createdById,
          roles: { create: [roles[a.key]] },
        },
      });
      portalIds[a.key] = created.id;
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
    const userIds: string[] = [];
    for (const [i, p] of plan.entries()) {
      const n = i + 1;
      const userId = randomUUID();
      userIds.push(userId);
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

    await createDemoProjects(tx, {
      districtClubId: districtClub.id,
      uniClubId: uniClub.id,
      leaderId: portalIds.chapterLeader,
      coordinatorId: portalIds.universityCoordinator,
      directorId: portalIds.districtDirector,
      // The 5 active district club Volunteers.
      volunteers: userIds.slice(0, 5),
    });
  });

  logger.info(`Demo data created by ${createdById}`);
  return {
    password,
    accounts: PORTAL_ACCOUNTS.map((a) => ({ name: a.name, email: a.email, role: a.label })),
    district: DEMO_DISTRICT,
    chapters: ['Demo District Club', 'Demo University Chapter'],
    volunteers: { districtClub: 6, universityChapter: 2, waitingForApproval: 3 },
    projects: ['Live now (with check-ins)', 'Finished yesterday (attendance)', 'Report waiting for review', 'Upcoming (RSVPs open)', 'Waiting for review'],
  };
}

const HOUR = 60 * 60 * 1000;

/** Five projects so every project screen has something to show (RSVP and event-day testing). */
async function createDemoProjects(
  tx: Prisma.TransactionClient,
  ids: { districtClubId: string; uniClubId: string; leaderId: string; coordinatorId: string; directorId: string; volunteers: string[] },
) {
  const now = Date.now();
  const base = {
    // No cover photo: the portal shows its placeholder.
    coverUrl: null,
    format: 'IN_PERSON' as const,
    sdgGoals: [12, 14],
    locationName: 'Mount Lavinia Beach',
    latitude: 6.8389,
    longitude: 79.8633,
    checkInRadiusM: 150,
    expectedParticipants: 20,
    lastSavedStep: 4,
  };
  const make = async (data: { clubId: string; title: string; description: string; startAt: Date; durationMinutes: number; status: 'APPROVED' | 'PENDING_REVIEW'; createdById: string }) => {
    const approved = data.status === 'APPROVED';
    return tx.project.create({
      data: {
        ...base,
        ...data,
        submittedAt: new Date(data.startAt.getTime() - 10 * 24 * HOUR),
        approvedAt: approved ? new Date(data.startAt.getTime() - 9 * 24 * HOUR) : null,
        history: {
          create: [
            { type: 'CREATED', actorId: data.createdById, createdAt: new Date(data.startAt.getTime() - 11 * 24 * HOUR) },
            { type: 'SUBMITTED', actorId: data.createdById, createdAt: new Date(data.startAt.getTime() - 10 * 24 * HOUR) },
            ...(approved ? [{ type: 'APPROVED', actorId: ids.directorId, createdAt: new Date(data.startAt.getTime() - 9 * 24 * HOUR) }] : []),
          ],
        },
        ...(approved ? { reviews: { create: [{ reviewerId: ids.directorId, approved: true, createdAt: new Date(data.startAt.getTime() - 9 * 24 * HOUR) }] } } : {}),
      },
    });
  };
  const [v1, v2, v3, v4, v5] = ids.volunteers;

  // Live now: started an hour ago. 2 checked in by GPS, 1 marked as here, 1 not here yet, 1 can't go.
  const liveStart = new Date(now - HOUR);
  const live = await make({
    clubId: ids.districtClubId, title: 'Demo: beach clean-up (live now)', description: 'Demo project happening right now.',
    startAt: liveStart, durationMinutes: 240, status: 'APPROVED', createdById: ids.leaderId,
  });
  await tx.rsvp.createMany({
    data: [
      ...[v1, v2, v3, v4].map((userId) => ({ projectId: live.id, userId, status: 'GOING' as const })),
      { projectId: live.id, userId: v5, status: 'CANT_GO' as const, cantGoReason: 'Family event' },
    ],
  });
  await tx.attendance.createMany({
    data: [
      { projectId: live.id, userId: v1, checkedInAt: new Date(liveStart.getTime() - 10 * 60 * 1000), checkInLat: 6.839, checkInLng: 79.8634, distanceM: 15 },
      { projectId: live.id, userId: v2, checkedInAt: new Date(liveStart.getTime() + 20 * 60 * 1000), checkInLat: 6.8395, checkInLng: 79.8631, distanceM: 70 },
      { projectId: live.id, userId: v3, checkedInAt: new Date(liveStart.getTime() + 35 * 60 * 1000), markedById: ids.leaderId },
    ],
  });

  // Finished yesterday: 3 attended (one forgot to check out), 1 left early, 1 no-show.
  const pastStart = new Date(now - 26 * HOUR);
  const past = await make({
    clubId: ids.districtClubId, title: 'Demo: mangrove planting (finished)', description: 'Demo project that ended yesterday.',
    startAt: pastStart, durationMinutes: 180, status: 'APPROVED', createdById: ids.leaderId,
  });
  await tx.rsvp.createMany({ data: [v1, v2, v3, v4, v5].map((userId) => ({ projectId: past.id, userId, status: 'GOING' as const })) });
  const at = (min: number) => new Date(pastStart.getTime() + min * 60 * 1000);
  await tx.attendance.createMany({
    data: [
      { projectId: past.id, userId: v1, checkedInAt: at(-5), checkedOutAt: at(182), checkOutType: 'NORMAL', distanceM: 20 },
      { projectId: past.id, userId: v2, checkedInAt: at(10), checkedOutAt: at(175), checkOutType: 'NORMAL', distanceM: 40 },
      { projectId: past.id, userId: v3, checkedInAt: at(0), distanceM: 30 },
      { projectId: past.id, userId: v4, checkedInAt: at(5), checkedOutAt: at(80), checkOutType: 'EARLY', distanceM: 25 },
    ],
  });

  await tx.feedback.createMany({
    data: [
      { projectId: past.id, userId: v1, rating: 5, comment: 'Well organised, loved the team sorting.' },
      { projectId: past.id, userId: v2, rating: 4, comment: 'Start earlier, it got very hot.' },
    ],
  });

  // Ended 5 days ago; the report is waiting for the District Director.
  const reportStart = new Date(now - 5 * 24 * HOUR);
  const reported = await make({
    clubId: ids.districtClubId, title: 'Demo: lagoon clean-up (report waiting)', description: 'Demo project with a report to review.',
    startAt: reportStart, durationMinutes: 120, status: 'APPROVED', createdById: ids.leaderId,
  });
  await tx.rsvp.createMany({ data: [v1, v2].map((userId) => ({ projectId: reported.id, userId, status: 'GOING' as const })) });
  await tx.attendance.createMany({
    data: [v1, v2].map((userId) => ({ projectId: reported.id, userId, checkedInAt: reportStart, checkedOutAt: new Date(reportStart.getTime() + 2 * HOUR), checkOutType: 'NORMAL' as const, distanceM: 30 })),
  });
  await tx.projectReport.create({
    data: {
      projectId: reported.id,
      status: 'WAITING_FOR_REVIEW',
      round: 1,
      submittedAt: new Date(now - 2 * 24 * HOUR),
      plasticKg: 42.5,
      bags: 12,
      wasteSentTo: 'Demo recycler',
      spending: [{ party: 'Demo District Club', amount: 3500, gave: 'Snacks' }],
      peopleReached: 60,
      links: { social: ['https://example.org/demo-post'], blog: [], press: [] },
      photoUrls: [],
      highlights: 'Demo report: most waste was bottles and food wrappers.',
      problems: 'Not enough gloves.',
      createdById: ids.leaderId,
    },
  });
  await tx.projectEvent.create({ data: { projectId: reported.id, actorId: ids.leaderId, type: 'REPORT_SUBMITTED', createdAt: new Date(now - 2 * 24 * HOUR) } });

  // Upcoming in 10 days, RSVPs open.
  const soon = await make({
    clubId: ids.districtClubId, title: 'Demo: river bank clean-up (upcoming)', description: 'Demo project with RSVPs open.',
    startAt: new Date(now + 10 * 24 * HOUR), durationMinutes: 180, status: 'APPROVED', createdById: ids.leaderId,
  });
  await tx.rsvp.createMany({
    data: [
      { projectId: soon.id, userId: v1, status: 'GOING' },
      { projectId: soon.id, userId: v2, status: 'GOING' },
      { projectId: soon.id, userId: v3, status: 'CANT_GO', cantGoReason: 'Exams that week' },
    ],
  });

  // University chapter project waiting for the District Director.
  await make({
    clubId: ids.uniClubId, title: 'Demo: campus plastic audit (waiting for review)', description: 'Demo project for the District Director to review.',
    startAt: new Date(now + 12 * 24 * HOUR), durationMinutes: 120, status: 'PENDING_REVIEW', createdById: ids.coordinatorId,
  });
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
