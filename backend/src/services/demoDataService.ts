import { districtClubName } from '../utils/sriLanka';
import { HOURLY_POLICY } from './markingPolicy';
import { currentTerm } from './positionService';
import { Prisma } from '@prisma/client';
import { randomBytes, randomUUID } from 'crypto';
import { env } from '../config/env';
import { prisma } from '../config/prisma';
import { ConflictError, NotFoundError } from '../utils/errors';
import { logger } from '../utils/logger';
import { hashPassword } from '../utils/password';

// Super admin only: a small, clearly labelled set of test data so the portal can be tried
// end to end before real chapters and Volunteers exist. Everything it creates can be removed
// again with removeDemoData. Emails use example.org (reserved, never delivered).

/** Old demo data lived in its own district; still removed if found. */
export const LEGACY_DEMO_DISTRICT = 'Demo District';
/** Demo data now lives in the real Colombo district: its district club plus a demo university chapter. */
export const DEMO_HOME_DISTRICT = 'Colombo';
const DEMO_UNI_CLUB = 'Demo University Chapter';
const DEMO_EMAIL_SUFFIX = '.demo@example.org';

const PORTAL_ACCOUNTS = [
  { key: 'districtDirector', name: 'Demo District Director', email: `district.director${DEMO_EMAIL_SUFFIX}`, label: 'District Director, and Coordinator of the district club' },
  { key: 'universityCoordinator', name: 'Demo University Coordinator', email: `uni.coordinator${DEMO_EMAIL_SUFFIX}`, label: 'University chapter leader (club admin)' },
  { key: 'chapterLeader', name: 'Demo Chapter Leader', email: `chapter.leader${DEMO_EMAIL_SUFFIX}`, label: 'District club leader (club admin)' },
  { key: 'projectHead', name: 'Demo Project Head', email: `project.head${DEMO_EMAIL_SUFFIX}`, label: 'Project head of the demo national project only' },
] as const;
const NATIONAL_DEMO_TITLE = 'Demo: national coastal clean-up day';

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

async function demoExists() {
  const [uni, legacy, accounts] = await Promise.all([
    prisma.club.findFirst({ where: { name: DEMO_UNI_CLUB, deletedAt: null } }),
    prisma.district.findUnique({ where: { name: LEGACY_DEMO_DISTRICT } }),
    prisma.portalUser.count({ where: { email: { in: PORTAL_ACCOUNTS.map((a) => a.email) } } }),
  ]);
  return Boolean(uni || legacy || accounts);
}

/** The Colombo district and its district club (created if missing, e.g. on a fresh database). */
async function colomboHome(tx: Prisma.TransactionClient, createdById: string) {
  const district =
    (await tx.district.findFirst({
      where: { name: { in: [DEMO_HOME_DISTRICT, `${DEMO_HOME_DISTRICT} District`], mode: 'insensitive' } },
    })) ?? (await tx.district.create({ data: { name: DEMO_HOME_DISTRICT } }));
  const club =
    (await tx.club.findFirst({ where: { name: districtClubName(DEMO_HOME_DISTRICT), deletedAt: null } })) ??
    (await tx.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: districtClubName(DEMO_HOME_DISTRICT), createdById } }));
  return { district, club };
}

export async function getDemoStatus() {
  return {
    exists: await demoExists(),
    accounts: PORTAL_ACCOUNTS.map((a) => ({ name: a.name, email: a.email, role: a.label })),
  };
}

export async function createDemoData(createdById: string) {
  if (await demoExists()) {
    throw new ConflictError('Demo data already exists. Remove it first to create it again.');
  }
  const taken = await prisma.portalUser.findFirst({ where: { email: { in: PORTAL_ACCOUNTS.map((a) => a.email) } } });
  if (taken) throw new ConflictError('A demo portal account already exists. Remove the demo data first.');

  const password = demoPassword();
  const passwordHash = await hashPassword(password);
  const now = new Date();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000);

  await prisma.$transaction(async (tx) => {
    const { district, club: districtClub } = await colomboHome(tx, createdById);
    const uniClub = await tx.club.create({
      data: {
        districtId: district.id,
        type: 'UNIVERSITY',
        name: DEMO_UNI_CLUB,
        university: 'Demo University',
        about: 'Test university chapter. Students verify with a university email or student ID.',
        emailDomains: ['uni.example.org'],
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
          roles: {
            // The project head's role is added once the national project exists.
            create:
              a.key === 'projectHead'
                ? []
                : a.key === 'districtDirector'
                  ? [roles[a.key], { scope: 'CLUB' as const, scopeId: districtClub.id, title: 'Coordinator', isClubAdmin: true, isCoordinator: true }]
                  : [roles[a.key]],
          },
        },
      });
      portalIds[a.key] = created.id;
    }

    // Volunteers: 6 active in the district club (one suspended) and 5 in the university chapter
    // (joining is instant): 2 verified students, 2 student IDs waiting for leaders, 1 not verified.
    type Verify = 'NOT_VERIFIED' | 'WAITING' | 'VERIFIED';
    const plan: Array<{ club: string; status: 'ACTIVE' | 'SUSPENDED'; days: number; faculty?: string; year?: number; previous?: string; verify?: Verify; byEmail?: boolean }> = [
      ...[1, 3, 8, 15, 30].map((d) => ({ club: districtClub.id, status: 'ACTIVE' as const, days: d })),
      { club: districtClub.id, status: 'SUSPENDED', days: 45 },
      { club: uniClub.id, status: 'ACTIVE', days: 5, faculty: 'Science', year: 2, verify: 'VERIFIED', byEmail: true },
      { club: uniClub.id, status: 'ACTIVE', days: 20, faculty: 'Engineering', year: 3, verify: 'VERIFIED' },
      { club: uniClub.id, status: 'ACTIVE', days: 1, faculty: 'Arts', year: 1, verify: 'WAITING' },
      { club: uniClub.id, status: 'ACTIVE', days: 2, faculty: 'Law', year: 2, verify: 'WAITING' },
      { club: uniClub.id, status: 'ACTIVE', days: 3, faculty: 'Medicine', year: 1, previous: districtClub.id },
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
          profile: {
            create: {
              name: VOLUNTEER_NAMES[i],
              // Adults: Volunteers without a birthday start hidden in the Feed.
              birthday: new Date(Date.UTC(1995 + (i % 6), i, 10)),
              // District club Volunteers show a mix of types; university ones are students.
              volunteerType: p.club === uniClub.id ? 'UNIVERSITY_STUDENT' : (['PROFESSIONAL', 'CORPORATE', 'UNIVERSITY_STUDENT', 'OTHER'] as const)[i % 4],
              companyName: p.club !== uniClub.id && i % 4 === 1 ? 'Demo Holdings' : null,
            },
          },
        },
      });
      if (p.previous) {
        // Moved here from the district club by the District Director.
        await tx.clubMembership.create({
          data: { clubId: p.previous, userId, status: 'LEFT', joinedAt: daysAgo(60), requestedAt: daysAgo(60), endedAt: daysAgo(p.days) },
        });
      }
      await tx.clubMembership.create({
        data: {
          clubId: p.club,
          userId,
          status: p.status,
          requestedAt: daysAgo(p.days),
          joinedAt: daysAgo(p.days),
          faculty: p.faculty,
          studyYear: p.year,
          universityEmail: p.byEmail ? `student${n}.demo@uni.example.org` : null,
          verifyStatus: p.verify ?? 'NOT_VERIFIED',
          verifyMethod: p.verify && p.verify !== 'NOT_VERIFIED' ? (p.byEmail ? 'UNIVERSITY_EMAIL' : 'STUDENT_ID') : null,
          studentId: p.verify && !p.byEmail ? `DEMO/${2025 - (p.year ?? 1)}/${String(100 + n)}` : null,
          verifyAskedAt: p.verify === 'WAITING' ? daysAgo(Math.max(0, p.days - 1)) : null,
          verifiedAt: p.verify === 'VERIFIED' ? daysAgo(p.days - 1) : null,
          previousClubId: p.previous ?? null,
          reason: p.status === 'SUSPENDED' ? 'Demo: suspended for testing' : null,
          decidedAt: p.status === 'SUSPENDED' ? daysAgo(2) : null,
        },
      });
    }

    // Exco and board: this year's officials (one suspended), and last year's for history.
    const term = currentTerm();
    const officials: Array<{ club: string; user: string; term: number; kind: 'EXCO' | 'BOARD'; title: string; status?: 'SUSPENDED' }> = [
      { club: districtClub.id, user: userIds[0], term, kind: 'EXCO', title: 'President' },
      { club: districtClub.id, user: userIds[1], term, kind: 'EXCO', title: 'Vice President' },
      { club: districtClub.id, user: userIds[2], term, kind: 'EXCO', title: 'Secretary' },
      { club: districtClub.id, user: userIds[3], term, kind: 'EXCO', title: 'Treasurer', status: 'SUSPENDED' },
      { club: districtClub.id, user: userIds[4], term, kind: 'BOARD', title: 'Director of Events' },
      { club: districtClub.id, user: userIds[0], term: term - 1, kind: 'EXCO', title: 'Secretary' },
      { club: districtClub.id, user: userIds[2], term: term - 1, kind: 'BOARD', title: 'Director of Media' },
      { club: uniClub.id, user: userIds[6], term, kind: 'EXCO', title: 'President' },
      { club: uniClub.id, user: userIds[7], term, kind: 'EXCO', title: 'Secretary' },
    ];
    for (const [i, o] of officials.entries()) {
      await tx.clubPosition.create({
        data: {
          clubId: o.club,
          userId: o.user,
          term: o.term,
          kind: o.kind,
          title: o.title,
          sortOrder: i,
          status: o.status ?? 'ACTIVE',
          reason: o.status ? 'Demo: missed three meetings' : null,
          appointedById: portalIds.districtDirector,
        },
      });
    }

    // A national project: organised by ZeroPlastic National Movement (no chapter), run by its project head.
    const national = await tx.project.create({
      data: {
        isNational: true,
        status: 'APPROVED',
        title: NATIONAL_DEMO_TITLE,
        description: 'Demo national project at two beaches. Any Volunteer can RSVP.',
        format: 'IN_PERSON',
        sdgGoals: [14],
        startAt: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000),
        durationMinutes: 240,
        locationName: 'Galle Face Green',
        latitude: 6.9271,
        longitude: 79.8449,
        checkInRadiusM: 200,
        expectedParticipants: 300,
        lastSavedStep: 4,
        submittedAt: new Date(),
        approvedAt: new Date(),
        createdById,
        districts: { create: [{ districtId: district.id }] },
        sites: { create: [{ name: 'Demo: Negombo beach', latitude: 7.2083, longitude: 79.8358, checkInRadiusM: 200 }] },
        history: { create: [{ type: 'CREATED', actorId: createdById }, { type: 'PUBLISHED', actorId: createdById }] },
      },
    });
    await tx.portalRole.create({
      data: { portalUserId: portalIds.projectHead, scope: 'PROJECT', scopeId: national.id, title: 'Project head' },
    });

    await createDemoProjects(tx, {
      districtId: district.id,
      districtClubId: districtClub.id,
      uniClubId: uniClub.id,
      leaderId: portalIds.chapterLeader,
      coordinatorId: portalIds.universityCoordinator,
      directorId: portalIds.districtDirector,
      // The 5 active district club Volunteers, then the 2 active university Volunteers.
      volunteers: userIds.slice(0, 5),
      uniVolunteers: userIds.slice(6, 8),
    });
    await createDemoGems(tx, {
      districtClubId: districtClub.id,
      uniClubId: uniClub.id,
      leaderId: portalIds.chapterLeader,
      coordinatorId: portalIds.universityCoordinator,
      volunteers: userIds.slice(0, 5),
      uniVolunteers: userIds.slice(6, 8),
    });
    await createDemoNotifications(tx, portalIds, userIds.slice(0, 5), daysAgo);
  });

  logger.info(`Demo data created by ${createdById}`);
  return {
    password,
    accounts: PORTAL_ACCOUNTS.map((a) => ({ name: a.name, email: a.email, role: a.label })),
    district: DEMO_HOME_DISTRICT,
    chapters: [districtClubName(DEMO_HOME_DISTRICT), DEMO_UNI_CLUB],
    volunteers: { districtClub: 6, universityChapter: 2, waitingForApproval: 3 },
    projects: [
      'Live now (with check-ins)',
      'Finished yesterday (report to add)',
      'Report waiting for review',
      'Report approved (points added)',
      'Older 3-day camp (one Volunteer past 500 points, with certificate)',
      'Upcoming (RSVPs open)',
      'Waiting for review',
      'Rejected',
      'Cancelled',
      'Draft',
    ],
    gems: [
      '4 claims waiting for review (one resubmitted)',
      'Approved claims (one with edited gems)',
      'Rejected claims (one can be resubmitted)',
    ],
    notifications: 'A few alerts in each demo account’s bell',
    exco: 'This year’s and last year’s Exco and board in both chapters',
    partners: 'Three partners (one waiting for approval); the upcoming project has one approved partner and one waiting',
    committee: 'Organizing committee on the upcoming and live projects; manual points (one waiting for the District Director)',
  };
}

const HOUR = 60 * 60 * 1000;

/** Projects at every stage so every project screen has something to show (RSVP and event-day testing). */
async function createDemoProjects(
  tx: Prisma.TransactionClient,
  ids: { districtId: string; districtClubId: string; uniClubId: string; leaderId: string; coordinatorId: string; directorId: string; volunteers: string[]; uniVolunteers: string[] },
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
  const make = async (data: { clubId: string; title: string; description: string; startAt: Date; durationMinutes: number; status: 'APPROVED' | 'PENDING_REVIEW'; createdById: string; markingPolicy?: number }) => {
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

  // App store reviewers can't check in at a real project, so their account joined this one: their Feed has people in it.
  const reviewer = env.reviewAccount.email
    ? await tx.user.findFirst({ where: { email: env.reviewAccount.email, deletedAt: null }, select: { id: true } })
    : null;
  if (reviewer) {
    await tx.rsvp.create({ data: { projectId: past.id, userId: reviewer.id, status: 'GOING' } });
    await tx.attendance.create({
      data: { projectId: past.id, userId: reviewer.id, checkedInAt: at(2), checkedOutAt: at(180), checkOutType: 'NORMAL', distanceM: 25 },
    });
    await tx.feedThanks.create({ data: { fromId: v1, toId: reviewer.id, kind: 'THANKS', about: `project:${past.id}`, createdAt: at(200) } });
  }

  await tx.feedback.createMany({
    data: [
      { projectId: past.id, userId: v1, rating: 5, organisation: 5, safety: 5, leadership: 4, volunteerAgain: 'YES', comment: 'Well organised, loved the team sorting.' },
      { projectId: past.id, userId: v2, rating: 4, organisation: 3, safety: 4, leadership: 4, volunteerAgain: 'MAYBE', comment: 'Start earlier, it got very hot.' },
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
  await tx.projectRole.createMany({
    data: [
      { projectId: reported.id, userId: v1, title: 'Project head', createdById: ids.leaderId },
      { projectId: reported.id, userId: v2, title: 'Logistics', createdById: ids.leaderId },
      { projectId: reported.id, userId: v3, title: 'Design and media', createdById: ids.leaderId },
    ],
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
      spending: [{ party: 'Colombo District Club', amount: 3500, gave: 'Snacks' }],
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
  // Held at two places: the main pin plus a second check-in point.
  await tx.checkInSite.create({
    data: { projectId: soon.id, name: 'Demo: Wellawatte canal bank', latitude: 6.8741, longitude: 79.8592, checkInRadiusM: 150 },
  });
  await tx.rsvp.createMany({
    data: [
      { projectId: soon.id, userId: v1, status: 'GOING' },
      { projectId: soon.id, userId: v2, status: 'GOING' },
      { projectId: soon.id, userId: v3, status: 'CANT_GO', cantGoReason: 'Exams that week' },
    ],
  });
  // Organizing committee (Project head uses another contact number).
  await tx.projectRole.createMany({
    data: [
      { projectId: soon.id, userId: v1, title: 'Project head', contactPhone: '+94771234567', sortOrder: 0, createdById: ids.leaderId },
      { projectId: soon.id, userId: v2, title: 'Deputy project head', sortOrder: 1, createdById: ids.leaderId },
      { projectId: soon.id, userId: v3, title: 'Design and media', sortOrder: 2, createdById: ids.leaderId },
      { projectId: live.id, userId: v2, title: 'Project head', sortOrder: 0, createdById: ids.leaderId },
    ],
  });
  // Partners: one approved (on the upcoming project, plus a link waiting for the DD), one waiting.
  const bank = await tx.partner.create({
    data: {
      name: 'Demo Green Bank', address: '10 Demo Road, Colombo', contactName: 'Demo Contact', email: 'partner.demo@example.org',
      phone: '+94770000100', status: 'APPROVED', districtId: ids.districtId, clubId: ids.districtClubId,
      createdById: ids.leaderId, reviewedById: ids.directorId, reviewedAt: new Date(now - 5 * 24 * HOUR),
    },
  });
  const foods = await tx.partner.create({
    data: {
      name: 'Demo Ocean Foods', address: '22 Demo Lane, Negombo', contactName: 'Demo Manager', email: 'foods.demo@example.org',
      phone: '+94770000101', status: 'APPROVED', districtId: ids.districtId, clubId: ids.districtClubId,
      createdById: ids.leaderId, reviewedById: ids.directorId, reviewedAt: new Date(now - 4 * 24 * HOUR),
    },
  });
  await tx.partner.create({
    data: {
      name: 'Demo Recycling Ltd', address: '5 Demo Avenue, Kandy', contactName: 'Demo Owner', email: 'recycle.demo@example.org',
      phone: '+94770000102', districtId: ids.districtId, clubId: ids.uniClubId, createdById: ids.coordinatorId,
    },
  });
  await tx.projectPartner.createMany({
    data: [
      {
        projectId: soon.id, partnerId: bank.id, name: bank.name, sortOrder: 0, contributionType: 'MONEY',
        contribution: 'Demo: sponsors gloves, bags and water', contributionValue: 75000, status: 'APPROVED',
        createdById: ids.leaderId, reviewedById: ids.directorId, reviewedAt: new Date(now - 3 * 24 * HOUR),
      },
      {
        projectId: soon.id, partnerId: foods.id, name: foods.name, sortOrder: 1, contributionType: 'IN_KIND',
        contribution: 'Demo: lunch packets for 20 Volunteers', status: 'PENDING', createdById: ids.leaderId,
      },
    ],
  });

  // Manual points: one added by the coordinator, one over 100 waiting for the District Director.
  await tx.bonusPoints.createMany({
    data: [
      {
        userId: v3, clubId: ids.districtClubId, projectId: soon.id, points: 30, reason: 'Demo: designed the event posters',
        status: 'ADDED', createdById: ids.directorId, reviewedById: ids.directorId, reviewedAt: new Date(now - 2 * HOUR),
      },
      {
        userId: v1, clubId: ids.districtClubId, projectId: soon.id, points: 150, reason: 'Demo: led planning for six weeks',
        status: 'WAITING_APPROVAL', createdById: ids.leaderId,
      },
    ],
  });

  // University chapter project waiting for the District Director.
  await make({
    clubId: ids.uniClubId, title: 'Demo: campus plastic audit (waiting for review)', description: 'Demo project for the District Director to review.',
    startAt: new Date(now + 12 * 24 * HOUR), durationMinutes: 120, status: 'PENDING_REVIEW', createdById: ids.coordinatorId,

  });

  // A draft the University Coordinator is still writing (reopens at step 2).
  await tx.project.create({
    data: {
      clubId: ids.uniClubId, status: 'DRAFT', title: 'Demo: tree planting (draft)', description: 'Demo draft, half filled in.',
      format: 'IN_PERSON', sdgGoals: [13, 15], startAt: new Date(now + 20 * 24 * HOUR), durationMinutes: 180,
      lastSavedStep: 2, createdById: ids.coordinatorId,
      history: { create: [{ type: 'CREATED', actorId: ids.coordinatorId }] },
    },
  });

  // Rejected by the District Director: the leader can revise and send it again.
  const rejectedAt = new Date(now - 24 * HOUR);
  await tx.project.create({
    data: {
      ...base, clubId: ids.districtClubId, status: 'REJECTED', title: 'Demo: canal clean-up (rejected)',
      description: 'Demo project sent back by the District Director.', startAt: new Date(now + 15 * 24 * HOUR), durationMinutes: 180,
      submittedAt: new Date(now - 3 * 24 * HOUR), createdById: ids.leaderId,
      reviews: { create: [{ reviewerId: ids.directorId, approved: false, reason: 'MISSING_DETAILS', note: 'Please add where volunteers should meet and what to bring.', createdAt: rejectedAt }] },
      history: {
        create: [
          { type: 'CREATED', actorId: ids.leaderId, createdAt: new Date(now - 4 * 24 * HOUR) },
          { type: 'SUBMITTED', actorId: ids.leaderId, createdAt: new Date(now - 3 * 24 * HOUR) },
          { type: 'REJECTED', actorId: ids.directorId, data: { reason: 'MISSING_DETAILS', note: 'Please add where volunteers should meet and what to bring.' }, createdAt: rejectedAt },
        ],
      },
    },
  });

  // Cancelled after approval (weather).
  const cancelled = await tx.project.create({
    data: {
      ...base, clubId: ids.districtClubId, status: 'CANCELLED', title: 'Demo: park clean-up (cancelled)',
      description: 'Demo project cancelled because of the weather.', startAt: new Date(now + 4 * 24 * HOUR), durationMinutes: 120,
      submittedAt: new Date(now - 12 * 24 * HOUR), approvedAt: new Date(now - 11 * 24 * HOUR), cancelledAt: new Date(now - 6 * HOUR),
      cancelReason: 'WEATHER', cancelNote: 'Heavy rain is forecast. We will plan a new date soon.', createdById: ids.leaderId,
      reviews: { create: [{ reviewerId: ids.directorId, approved: true, createdAt: new Date(now - 11 * 24 * HOUR) }] },
      history: {
        create: [
          { type: 'CREATED', actorId: ids.leaderId, createdAt: new Date(now - 13 * 24 * HOUR) },
          { type: 'SUBMITTED', actorId: ids.leaderId, createdAt: new Date(now - 12 * 24 * HOUR) },
          { type: 'APPROVED', actorId: ids.directorId, createdAt: new Date(now - 11 * 24 * HOUR) },
          { type: 'CANCELLED', actorId: ids.leaderId, data: { reason: 'WEATHER' }, createdAt: new Date(now - 6 * HOUR) },
        ],
      },
    },
  });
  await tx.rsvp.createMany({ data: [v1, v2].map((userId) => ({ projectId: cancelled.id, userId, status: 'GOING' as const })) });

  // University chapter project with an approved report: points already reached its Volunteers.
  const doneStart = new Date(now - 12 * 24 * HOUR);
  const done = await make({
    clubId: ids.uniClubId, title: 'Demo: campus waste sorting (report approved)', description: 'Demo project with an approved report and points.',
    startAt: doneStart, durationMinutes: 180, status: 'APPROVED', createdById: ids.coordinatorId, markingPolicy: HOURLY_POLICY,
  });
  const [u1, u2] = ids.uniVolunteers;
  await tx.rsvp.createMany({ data: [u1, u2].map((userId) => ({ projectId: done.id, userId, status: 'GOING' as const })) });
  await tx.attendance.createMany({
    data: [
      { projectId: done.id, userId: u1, checkedInAt: doneStart, checkedOutAt: new Date(doneStart.getTime() + 3 * HOUR), checkOutType: 'NORMAL', distanceM: 10 },
      { projectId: done.id, userId: u2, checkedInAt: doneStart, checkedOutAt: new Date(doneStart.getTime() + 90 * 60 * 1000), checkOutType: 'EARLY', distanceM: 35 },
    ],
  });
  await tx.feedback.create({ data: { projectId: done.id, userId: u1, rating: 5, organisation: 5, safety: 5, leadership: 5, volunteerAgain: 'YES', comment: 'Learned a lot about sorting plastics.', highlighted: true } });
  const approvedAt = new Date(now - 6 * 24 * HOUR);
  await tx.projectReport.create({
    data: {
      projectId: done.id, status: 'APPROVED', round: 1, submittedAt: new Date(now - 9 * 24 * HOUR), approvedAt, approvedById: ids.directorId,
      plasticKg: 18, bags: 6, wasteSentTo: 'Campus recycling centre', spending: [{ party: 'Demo University Chapter', amount: 2000, gave: 'Bins' }],
      peopleReached: 120, links: { social: [], blog: [], press: [] }, photoUrls: [],
      highlights: 'Demo: sorted waste from three faculties.', createdById: ids.coordinatorId,
    },
  });
  await tx.pointsEntry.createMany({
    data: [
      { userId: u1, projectId: done.id, minutes: 180, points: 30, addedAt: approvedAt },
      { userId: u2, projectId: done.id, minutes: 90, points: 15, addedAt: approvedAt },
    ],
  });
  await tx.projectEvent.createMany({
    data: [
      { projectId: done.id, actorId: ids.coordinatorId, type: 'REPORT_SUBMITTED', createdAt: new Date(now - 9 * 24 * HOUR) },
      { projectId: done.id, actorId: ids.directorId, type: 'REPORT_APPROVED', data: { volunteers: 2, points: 45 }, createdAt: approvedAt },
    ],
  });

  // An older 3-day camp with an approved report, so points history, levels and the certificate have data:
  // the first district Volunteer passes 500 points (certificate), the second is close to it.
  const campStart = new Date(now - 70 * 24 * HOUR);
  const camp = await make({
    clubId: ids.districtClubId, title: 'Demo: 3-day coastal clean-up camp', description: 'Demo project from earlier in the year, with points added.',
    startAt: campStart, durationMinutes: 3 * 24 * 60, status: 'APPROVED', createdById: ids.leaderId, markingPolicy: HOURLY_POLICY,
  });
  const campMinutes = [3120, 2460, 1440];
  const campers = ids.volunteers.slice(0, 3);
  await tx.rsvp.createMany({ data: campers.map((userId) => ({ projectId: camp.id, userId, status: 'GOING' as const })) });
  await tx.attendance.createMany({
    data: campers.map((userId, i) => ({
      projectId: camp.id, userId, checkedInAt: campStart, checkedOutAt: new Date(campStart.getTime() + campMinutes[i] * 60 * 1000), checkOutType: 'EARLY' as const, distanceM: 20,
    })),
  });
  const campApprovedAt = new Date(now - 60 * 24 * HOUR);
  await tx.projectReport.create({
    data: {
      projectId: camp.id, status: 'APPROVED', round: 1, submittedAt: new Date(now - 65 * 24 * HOUR), approvedAt: campApprovedAt, approvedById: ids.directorId,
      plasticKg: 410, bags: 96, wasteSentTo: 'Demo recycler', spending: [], peopleReached: 600, links: { social: [], blog: [], press: [] }, photoUrls: [],
      highlights: 'Demo: three days along the coast.', createdById: ids.leaderId,
    },
  });
  await tx.pointsEntry.createMany({
    data: campers.map((userId, i) => ({ userId, projectId: camp.id, minutes: campMinutes[i], points: campMinutes[i] / 6, addedAt: campApprovedAt })),
  });
  await tx.certificate.create({ data: { userId: campers[0], issuedAt: campApprovedAt } });
}

/** Gem claims at every stage: waiting (one resubmitted), approved (one with edited gems), rejected. */
async function createDemoGems(
  tx: Prisma.TransactionClient,
  ids: { districtClubId: string; uniClubId: string; leaderId: string; coordinatorId: string; volunteers: string[]; uniVolunteers: string[] },
) {
  const now = Date.now();
  const ago = (days: number) => new Date(now - days * 24 * HOUR);
  const photo = (n: number) => `${env.portal.url}/demo/photo-${n}.jpg`;
  const [v1, v2, v3, v4, v5] = ids.volunteers;
  const base = { clubId: ids.districtClubId, locationName: 'Mount Lavinia', latitude: 6.8389, longitude: 79.8633 };
  const approved = (userId: string, days: number, gems: number, title: string) =>
    tx.gemClaim.create({
      data: {
        ...base, userId, title, description: `Demo: ${title.toLowerCase()}.`, happenedOn: ago(days + 1), photoUrls: [photo(1)],
        status: 'APPROVED', gems, reviewedById: ids.leaderId, reviewedAt: ago(days - 1 > 0 ? days - 1 : 0), createdAt: ago(days),
      },
    });
  await approved(v1, 40, 4, 'Taught my street to sort plastics');
  const edited = await approved(v1, 10, 2, 'Brought reusable bags for a shop');
  await tx.gemEdit.create({ data: { claimId: edited.id, oldGems: 3, newGems: 2, reason: 'Demo: one-off act, so 2 gems', editedById: ids.leaderId, createdAt: ago(8) } });
  await approved(v2, 200, 3, 'Cleaned the bus stop');
  await approved(v3, 400, 1, 'Picked up litter at the market');

  const rejected = await tx.gemClaim.create({
    data: {
      ...base, userId: v2, title: 'Helped at the beach', description: 'Demo: photo shows only the sea.', happenedOn: ago(21), photoUrls: [photo(2)],
      status: 'REJECTED', rejectReason: 'PHOTOS_DONT_SHOW_ACT', reviewedById: ids.leaderId, reviewedAt: ago(19), createdAt: ago(20),
    },
  });
  await tx.gemClaim.create({
    data: {
      ...base, userId: v3, title: 'Gave water bottles away', description: 'Demo: claimed twice.', happenedOn: ago(16), photoUrls: [photo(3)],
      status: 'REJECTED', rejectReason: 'ALREADY_CLAIMED', reviewedById: ids.leaderId, reviewedAt: ago(14), createdAt: ago(15),
    },
  });

  // Waiting for review (oldest first in the queue).
  await tx.gemClaim.createMany({
    data: [
      { ...base, userId: v4, title: 'Fixed a leaking water tap at school', description: 'Demo: saved water for a whole school.', happenedOn: ago(3), photoUrls: [photo(1), photo(2)], createdAt: ago(2) },
      { ...base, userId: v5, title: 'Swapped plastic straws at a café', description: 'Demo: talked the owner into paper straws.', happenedOn: ago(2), photoUrls: [photo(3)], createdAt: ago(1) },
      {
        ...base, userId: v2, title: 'Helped at the beach (new photos)', description: 'Demo: resubmitted with photos of the clean-up.', happenedOn: ago(21),
        photoUrls: [photo(1), photo(2), photo(3)], resubmittedFromId: rejected.id, createdAt: ago(0.1),
      },
    ],
  });
  const [u1] = ids.uniVolunteers;
  await tx.gemClaim.create({
    data: { clubId: ids.uniClubId, userId: u1, title: 'Ran a campus bottle swap', description: 'Demo: university chapter claim.', happenedOn: ago(4), photoUrls: [photo(2)], createdAt: ago(3) },
  });
}

/** Removes everything createDemoData made, including any memberships in the demo chapters. */
/** A few bell alerts per demo account, so the bell and Notifications page have something to show. */
async function createDemoNotifications(
  tx: Prisma.TransactionClient,
  portalIds: Record<string, string>,
  volunteers: string[],
  daysAgo: (d: number) => Date,
) {
  const hoursAgo = (h: number) => daysAgo(h / 24);
  const rows: Prisma.NotificationCreateManyInput[] = [
    { portalUserId: portalIds.districtDirector, type: 'REPORT_SUBMITTED', needsAction: true, createdAt: hoursAgo(2), title: 'Report sent for review', body: 'Demo: beach clean-up report · Colombo District Club. Approve it or ask for changes.', link: '/reports/' },
    { portalUserId: portalIds.districtDirector, type: 'PROJECT_SUBMITTED', needsAction: true, createdAt: hoursAgo(5), title: 'New project sent for review', body: 'Demo: a project from Demo University Chapter. Approve or reject it.', link: '/projects/' },
    { portalUserId: portalIds.districtDirector, type: 'PROJECT_SUBMITTED', createdAt: daysAgo(3), readAt: daysAgo(2), title: 'New project sent for review', body: 'Demo: an earlier project you already looked at.', link: '/projects/' },
    { portalUserId: portalIds.chapterLeader, type: 'GEM_CLAIM_NEW', needsAction: true, createdAt: hoursAgo(1), title: 'New gem claim', body: 'Demo: a Volunteer sent a gem claim to review.', link: '/gems/' },
    { portalUserId: portalIds.chapterLeader, type: 'REPORT_REVIEWED', createdAt: hoursAgo(20), title: 'Report approved', body: 'Demo: your report is approved. Volunteers got their points.', link: '/reports/' },
    { portalUserId: portalIds.chapterLeader, type: 'VOLUNTEER_JOINED', createdAt: daysAgo(1), readAt: daysAgo(1), title: 'New volunteer joined', body: 'Demo: a new Volunteer joined Colombo District Club.', link: '/volunteers/' },
    { portalUserId: portalIds.universityCoordinator, type: 'STUDENT_ID_WAITING', needsAction: true, createdAt: hoursAgo(3), title: 'Student ID to check', body: 'Demo: a student sent their student ID to verify their student profile.', link: '/volunteers/?verify=WAITING' },
    { portalUserId: portalIds.universityCoordinator, type: 'PROJECT_REVIEWED', createdAt: daysAgo(2), title: 'Project not approved', body: 'Demo: a project needs changes before it can go live.', link: '/projects/' },
    ...volunteers.map((userId) => ({ userId, type: 'NEW_PROJECT', createdAt: daysAgo(1), title: 'New project in your club', body: 'Demo: RSVP to save your spot.' })),
  ];
  await tx.notification.createMany({ data: rows });
}

export async function removeDemoData(removedById: string) {
  if (!(await demoExists())) throw new NotFoundError('There is no demo data to remove.');
  const portalEmails = PORTAL_ACCOUNTS.map((a) => a.email);
  const legacy = await prisma.district.findUnique({ where: { name: LEGACY_DEMO_DISTRICT }, include: { clubs: true } });
  const uni = await prisma.club.findFirst({ where: { name: DEMO_UNI_CLUB } });
  const home = await prisma.club.findFirst({ where: { name: districtClubName(DEMO_HOME_DISTRICT), deletedAt: null } });
  // Only demo chapters go; the real Colombo District Club stays and loses just its demo projects.
  const demoClubIds = [
    ...(legacy?.clubs.filter((c) => !/ District Club$/.test(c.name) || c.name === 'Demo District Club').map((c) => c.id) ?? []),
    ...(uni ? [uni.id] : []),
  ];
  await prisma.$transaction(async (tx) => {
    await tx.portalUser.deleteMany({ where: { email: { in: portalEmails } } });
    const nationals = await tx.project.findMany({ where: { isNational: true, title: NATIONAL_DEMO_TITLE }, select: { id: true } });
    await tx.portalRole.deleteMany({ where: { scope: 'PROJECT', scopeId: { in: nationals.map((p) => p.id) } } });
    await tx.project.deleteMany({ where: { id: { in: nationals.map((p) => p.id) } } });
    // Projects (and their partners, documents, reviews, history by cascade).
    await tx.project.deleteMany({ where: { clubId: { in: demoClubIds } } });
    if (home) await tx.project.deleteMany({ where: { clubId: home.id, title: { startsWith: 'Demo' } } });
    await tx.portalRole.deleteMany({ where: { scope: 'CLUB', scopeId: { in: demoClubIds } } });
    await tx.clubMembership.deleteMany({ where: { clubId: { in: demoClubIds } } });
    if (legacy) await tx.portalRole.deleteMany({ where: { scope: 'DISTRICT', scopeId: legacy.id } });
    // Demo Volunteers (their memberships, RSVPs, gems and points go with them).
    await tx.user.deleteMany({ where: { email: { endsWith: DEMO_EMAIL_SUFFIX } } });
    await tx.partner.deleteMany({ where: { email: { endsWith: DEMO_EMAIL_SUFFIX } } });
    if (demoClubIds.length) await tx.club.deleteMany({ where: { id: { in: demoClubIds } } });
    if (legacy) {
      // Any real clubs left in the old demo district (none expected) keep the district alive.
      const left = await tx.club.count({ where: { districtId: legacy.id } });
      if (!left) {
        await tx.partner.deleteMany({ where: { districtId: legacy.id } });
        await tx.district.delete({ where: { id: legacy.id } });
      }
    }
  });
  logger.info(`Demo data removed by ${removedById}`);
}
