/**
 * DEVELOPMENT ONLY: adds seven sample projects at different Project Excellence stages to a
 * local or test database, so the portal screens can be tried. Never run against production.
 *
 *   ALLOW_SAMPLE_DATA=yes npx ts-node-dev --transpile-only src/scripts/seedExcellenceSamples.ts
 *   ALLOW_SAMPLE_DATA=yes npx ts-node-dev --transpile-only src/scripts/seedExcellenceSamples.ts --remove
 *
 * It refuses to run when NODE_ENV is "production" or the database host is not local.
 * Sample projects are titled "[Sample] ..." and are removed with --remove.
 */
import { prisma } from '../config/prisma';
import { DEFAULT_FRAMEWORK } from '../services/excellence/defaultFramework';
import { currentFramework, configOf, referenceNumber } from '../services/excellence/common';
import { computeScore } from '../services/excellence/scoring';

const PREFIX = '[Sample] ';
const DAY = 86_400_000;

function guard() {
  const url = process.env.DATABASE_URL ?? '';
  const host = (() => {
    try {
      return new URL(url).hostname;
    } catch {
      return '';
    }
  })();
  const local = ['localhost', '127.0.0.1', 'db', 'postgres'].includes(host);
  if (process.env.NODE_ENV === 'production' || process.env.ALLOW_SAMPLE_DATA !== 'yes' || !local) {
    console.error('Refusing to add sample data: development databases only (set ALLOW_SAMPLE_DATA=yes and use a local DATABASE_URL).');
    process.exit(1);
  }
}

const REFERENCE: Record<string, number> = { C01: 10, C02: 8, C03: 9, C04: 6, C05: 8, C06: 9, C07: 8, C08: 9, C09: 8, C10: 7, C11: 9, C12: 8, C13: 9, C14: 6, C15: 9 };
const STRONG: Record<string, number> = { C01: 10, C02: 10, C03: 9, C04: 10, C05: 9, C06: 10, C07: 9, C08: 10, C09: 10, C10: 9, C11: 10, C12: 9, C13: 10, C14: 9, C15: 10 };

async function remove() {
  const projects = await prisma.project.findMany({ where: { title: { startsWith: PREFIX } }, select: { id: true } });
  const ids = projects.map((p) => p.id);
  // Results are protected by a trigger against edits, not deletes of the whole evaluation in development.
  await prisma.project.deleteMany({ where: { id: { in: ids } } });
  await prisma.portalUser.deleteMany({ where: { email: { endsWith: '.sample@example.org' } } });
  console.log(`Removed ${ids.length} sample projects.`);
}

async function evaluator(email: string, name: string, moderator = false) {
  const u = await prisma.portalUser.upsert({ where: { email }, create: { email, name }, update: {} });
  await prisma.evaluationPanelMember.upsert({ where: { portalUserId: u.id }, create: { portalUserId: u.id, isEvaluator: true, isModerator: moderator }, update: {} });
  return u;
}

async function main() {
  guard();
  if (process.argv.includes('--remove')) return remove();
  // Prefer a club that has a leader on the portal, so the club's own view can be tried too.
  const led = await prisma.portalRole.findFirst({ where: { scope: 'CLUB', scopeId: { not: null } }, orderBy: { createdAt: 'asc' } });
  const club = (led?.scopeId ? await prisma.club.findFirst({ where: { id: led.scopeId, status: 'ACTIVE' } }) : null) ?? (await prisma.club.findFirst({ where: { status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } }));
  const admin = await prisma.portalUser.findFirst({ where: { isSuperAdmin: true } });
  if (!club || !admin) throw new Error('Create a club and a super admin first (for example with the portal’s Demo data button).');
  const framework = await currentFramework();
  const config = configOf(framework);
  const ev1 = await evaluator('evaluator1.sample@example.org', 'Sample Evaluator One');
  const ev2 = await evaluator('evaluator2.sample@example.org', 'Sample Evaluator Two', true);
  const now = Date.now();

  async function project(title: string, category: string, daysAgo: number) {
    return prisma.project.create({
      data: {
        clubId: club!.id, title: PREFIX + title, status: 'APPROVED', format: 'IN_PERSON', category, reachLevel: 'COMMUNITY',
        startAt: new Date(now - daysAgo * DAY), durationMinutes: 240, approvedAt: new Date(now - (daysAgo + 14) * DAY), createdById: admin!.id,
      },
    });
  }
  async function report(projectId: string, status: 'DRAFT' | 'SUBMITTED' | 'CLARIFICATION_REQUESTED' | 'ACCEPTED') {
    return prisma.excellenceReport.create({
      data: {
        projectId, status, createdById: admin!.id, round: status === 'DRAFT' ? 0 : 1, submittedAt: status === 'DRAFT' ? null : new Date(now - 5 * DAY),
        answers: { A_DELIVERY: 'Physical', A_CHAIR: 'Sample Chairperson', F1: 'Collected and sorted waste with the community.' },
        volunteerStats: { activeMembership: 40, targetVolunteers: 35, registeredVolunteers: 35, attendedVolunteers: 30, activeContributors: 27, externalVolunteers: 6, volunteerHours: 120, directReach: 250, intendedAudience: 300 },
        finance: { zeroBudget: true }, groups: { team: [{ id: 't1', name: 'Sample Chairperson', position: 'Chair', hours: 10 }] },
      },
    });
  }
  async function evaluation(projectId: string, stage: 'IN_PROGRESS' | 'PENDING_MODERATION' | 'APPROVED' | 'PUBLISHED', r1: Record<string, number>, r2: Record<string, number>) {
    const e = await prisma.projectEvaluation.create({ data: { projectId, frameworkId: framework.id, stage, createdById: admin!.id, dueAt: new Date(now + 7 * DAY) } });
    for (const [u, ratings] of [[ev1, r1], [ev2, r2]] as const) {
      await prisma.evaluatorAssignment.create({
        data: {
          evaluationId: e.id, portalUserId: u.id, round: 1, status: stage === 'IN_PROGRESS' ? 'IN_PROGRESS' : 'SUBMITTED', conflict: 'NO_CONFLICT', assignedById: admin!.id,
          submittedAt: stage === 'IN_PROGRESS' ? null : new Date(now - 2 * DAY),
          ratings: { create: Object.entries(ratings).map(([criterionKey, rating]) => ({ criterionKey, rating, comment: 'Sample comment', justification: rating >= 9 || rating <= 3 ? 'Sample justification' : null })) },
        },
      });
    }
    if (stage === 'PENDING_MODERATION') {
      for (const k of Object.keys(r1)) {
        const spread = Math.abs(r1[k] - r2[k]);
        if (spread >= config.moderationThreshold) await prisma.moderationFlag.create({ data: { evaluationId: e.id, round: 1, criterionKey: k, ratings: [r1[k], r2[k]], spread } });
      }
    }
    if (stage === 'APPROVED' || stage === 'PUBLISHED') {
      const avg = Object.fromEntries(Object.keys(r1).map((k) => [k, (r1[k] + r2[k]) / 2]));
      const score = computeScore(config, avg);
      const result = await prisma.evaluationResult.create({
        data: {
          evaluationId: e.id, frameworkId: framework.id, round: 1, referenceNo: referenceNumber(), finalScore: score.finalScore!, classification: score.classification!.key,
          criterionResults: score.criteria as never, pillarResults: score.pillars as never, evaluatorCount: 2, approvedById: admin!.id,
          strengths: ['Measured impact', 'Strong leadership', 'Clear evidence'], improvements: ['Media outreach', 'Follow-up plan', 'Partner retention'],
          overallComments: 'Sample: a well-run, well-evidenced project.', recommendations: 'Sample: plan a permanent collection point with a recycler.',
        },
      });
      await prisma.projectEvaluation.update({ where: { id: e.id }, data: { currentResultId: result.id, ...(stage === 'PUBLISHED' ? { publishedAt: new Date(), publishedById: admin!.id } : {}) } });
    }
  }

  const beach = await project('Mount Lavinia beach cleanup', 'BEACH_CLEANUP', 40);
  await report(beach.id, 'ACCEPTED');
  await evaluation(beach.id, 'PUBLISHED', REFERENCE, REFERENCE); // 81, Gold

  const school = await project('School awareness programme', 'SCHOOL_AWARENESS', 20);
  await report(school.id, 'DRAFT');

  const recycling = await project('Campus plastic recycling drive', 'PLASTIC_RECYCLING', 15);
  await report(recycling.id, 'SUBMITTED');

  const webinar = await project('Plastic-free living workshop', 'WORKSHOP', 25);
  await report(webinar.id, 'CLARIFICATION_REQUESTED');
  await prisma.clarificationRequest.create({ data: { projectId: webinar.id, message: 'Sample: please add the attendance sheet.', evidenceRequested: true, dueAt: new Date(now + 5 * DAY), raisedById: admin!.id, fields: ['O'] } });

  const pens = await project('Pen collection campaign', 'PEN_COLLECTION', 30);
  await report(pens.id, 'ACCEPTED');
  await evaluation(pens.id, 'PENDING_MODERATION', REFERENCE, { ...REFERENCE, C02: 5 });

  const trees = await project('Mangrove planting', 'TREE_PLANTING', 50);
  await report(trees.id, 'ACCEPTED');
  await evaluation(trees.id, 'APPROVED', STRONG, STRONG);

  await project('Community cleanup (not evaluated)', 'COMMUNITY_CLEANUP', 60);

  console.log(`Added 7 sample projects to ${club.name} using framework v${framework.version} (${DEFAULT_FRAMEWORK.pillars.length} pillars).`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
