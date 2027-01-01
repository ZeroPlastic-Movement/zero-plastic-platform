jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';
import { DEFAULT_FRAMEWORK } from '../../services/excellence/defaultFramework';
import { runExcellenceReminders } from '../../services/excellence/reminderService';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;
const REFERENCE: Record<string, number> = { C01: 10, C02: 8, C03: 9, C04: 6, C05: 8, C06: 9, C07: 8, C08: 9, C09: 8, C10: 7, C11: 9, C12: 8, C13: 9, C14: 6, C15: 9 };
const DECLARATION = { accurate: true, impactSupported: true, financeComplete: true, policiesFollowed: true, authorised: true, acceptsVerification: true };

const ratings = (over: Record<string, number> = {}) =>
  Object.entries({ ...REFERENCE, ...over }).map(([criterionKey, rating]) => ({
    criterionKey,
    rating,
    comment: 'Seen in the report',
    justification: rating >= 9 || rating <= 3 ? 'Strong verified evidence in the report and discussion' : null,
  }));

async function resetExcellence() {
  await prisma.$executeRawUnsafe('TRUNCATE TABLE "award_candidates", "award_configs", "evaluation_panel_members", "evaluation_reminders", "evaluation_results", "project_evaluations", "evaluation_frameworks" CASCADE');
}

const auth = (id: string, superAdmin = false): Auth => ({ Authorization: `Bearer ${signPortalAccessToken({ sub: id, superAdmin })}` });

describeDb('Project Excellence Rating System (database)', () => {
  let leader: Auth;
  let otherLeader: Auth;
  let dd: Auth;
  let admin: Auth;
  let superAdmin: Auth;
  let ev1: Auth;
  let ev2: Auth;
  let moderator: Auth;
  let ids: Record<string, string>;
  let club: { id: string; districtId: string };

  async function project(over: Record<string, unknown> = {}) {
    return prisma.project.create({
      data: {
        clubId: club.id, status: 'APPROVED', title: 'Mount Lavinia beach cleanup', format: 'IN_PERSON', startAt: new Date(Date.now() - 5 * DAY),
        durationMinutes: 240, approvedAt: new Date(Date.now() - 20 * DAY), createdById: ids.leader, ...over,
      },
    });
  }

  /** Fills every required part of the report and returns the latest view. */
  async function fillReport(projectId: string) {
    const view = await request(app).get(`/portal/excellence/projects/${projectId}/report`).set(leader).expect(200);
    const answers: Record<string, string> = {};
    const cat = await request(app).get('/portal/excellence/catalogue').set(leader).expect(200);
    for (const s of cat.body.sections) for (const q of s.questions) {
      if (q.stage === 'proposal' && view.body.proposal.locked) continue;
      answers[q.key] = q.type === 'yesno' ? 'No' : q.type === 'choice' ? q.options[0] : `Answer for ${q.key}`;
    }
    await request(app).put(`/portal/excellence/projects/${projectId}/report`).set(leader).send({
      answers,
      project: { category: 'BEACH_CLEANUP', reachLevel: 'COMMUNITY' },
      stats: { activeMembership: 40, attendedVolunteers: 30, activeContributors: 27, volunteerHours: 120, registeredVolunteers: 35, externalVolunteers: 6, targetVolunteers: 30, directBeneficiaries: 200 },
      finance: { zeroBudget: true },
      groups: { team: [{ name: 'Ama Perera', position: 'Chair', responsibility: 'Lead', contribution: 'Planned everything', hours: 20 }] },
    }).expect(200);
    const evidence = [];
    for (const category of ['PHOTOGRAPHS', 'ATTENDANCE_RECORDS', 'WASTE_HANDOVER']) {
      const e = await request(app).post(`/portal/excellence/projects/${projectId}/evidence`).set(leader)
        .send({ category, name: `${category}.pdf`, url: `https://media.example.org/${category}.pdf` }).expect(201);
      evidence.push(e.body);
    }
    await request(app).put(`/portal/excellence/projects/${projectId}/impacts`).set(leader).send({
      rows: [{ presetKey: 'PLASTIC_KG', name: 'Plastic collected', category: 'ENVIRONMENTAL', level: 'OUTPUT', target: 100, actual: 124.5, unit: 'kg', direction: 'INCREASE', dataType: 'MEASURED', evidenceIds: [evidence[0].id] }],
    }).expect(200);
    return evidence;
  }

  beforeEach(async () => {
    await resetDatabase();
    await resetExcellence();
    const district = await prisma.district.create({ data: { name: 'Colombo' } });
    const c = await prisma.club.create({ data: { districtId: district.id, type: 'UNIVERSITY', name: 'UoC ZeroPlastic', university: 'University of Colombo' } });
    const other = await prisma.club.create({ data: { districtId: district.id, type: 'UNIVERSITY', name: 'SLIIT ZeroPlastic', university: 'SLIIT' } });
    club = c;
    const mk = async (email: string, roles: Array<{ scope: 'CLUB' | 'DISTRICT' | 'NATIONAL'; scopeId?: string; isClubAdmin?: boolean }>, isSuperAdmin = false) =>
      prisma.portalUser.create({ data: { email, name: email.split('@')[0], isSuperAdmin, roles: { create: roles } } });
    const u = {
      leader: await mk('lead@example.org', [{ scope: 'CLUB', scopeId: c.id, isClubAdmin: true }]),
      otherLeader: await mk('other@example.org', [{ scope: 'CLUB', scopeId: other.id }]),
      dd: await mk('dd@example.org', [{ scope: 'DISTRICT', scopeId: district.id }]),
      admin: await mk('nat@example.org', [{ scope: 'NATIONAL' }]),
      superAdmin: await mk('root@example.org', [], true),
      ev1: await mk('ev1@example.org', []),
      ev2: await mk('ev2@example.org', []),
      moderator: await mk('mod@example.org', []),
    };
    ids = Object.fromEntries(Object.entries(u).map(([k, v]) => [k, v.id]));
    leader = auth(u.leader.id);
    otherLeader = auth(u.otherLeader.id);
    dd = auth(u.dd.id);
    admin = auth(u.admin.id);
    superAdmin = auth(u.superAdmin.id, true);
    ev1 = auth(u.ev1.id);
    ev2 = auth(u.ev2.id);
    moderator = auth(u.moderator.id);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('runs the whole workflow: report, review, two evaluators, moderation, approval (81, Gold), publication, PDF, reopening', async () => {
    const p = await project();

    // Historical projects show as Not evaluated, never as zero.
    let list = await request(app).get('/portal/excellence/projects').set(admin).expect(200);
    expect(list.body.rows[0]).toMatchObject({ id: p.id, finalScore: null, stage: { key: 'NOT_STARTED', label: 'Not evaluated' } });

    // Other clubs can't read it.
    expect((await request(app).get(`/portal/excellence/projects/${p.id}/report`).set(otherLeader)).status).toBe(403);

    // Draft: missing parts are listed and block submission.
    const empty = await request(app).get(`/portal/excellence/projects/${p.id}/report`).set(leader).expect(200);
    expect(empty.body.permissions).toMatchObject({ canEdit: true, canSubmit: false });
    expect(empty.body.completion.missing.length).toBeGreaterThan(10);
    expect(empty.body.metrics.volunteers.attendanceRate.value).toBeNull(); // zero denominator -> Not available
    expect((await request(app).post(`/portal/excellence/projects/${p.id}/report/submit`).set(leader).send({ declaration: DECLARATION })).status).toBe(400);

    // Validation: bad numbers, unknown questions, incompatible units.
    expect((await request(app).put(`/portal/excellence/projects/${p.id}/report`).set(leader).send({ stats: { attendedVolunteers: 2.5 } })).status).toBe(400);
    expect((await request(app).put(`/portal/excellence/projects/${p.id}/report`).set(leader).send({ answers: { A99: 'x' } })).status).toBe(400);
    expect((await request(app).put(`/portal/excellence/projects/${p.id}/impacts`).set(leader).send({ rows: [{ name: 'Waste', category: 'ENVIRONMENTAL', level: 'OUTPUT', actual: 5, direction: 'INCREASE', dataType: 'MEASURED' }] })).status).toBe(400);
    expect((await request(app).post(`/portal/excellence/projects/${p.id}/evidence`).set(leader).send({ category: 'PHOTOGRAPHS', name: 'x', url: 'http://insecure.example.org/x.jpg' })).status).toBe(400);

    // The objective is added after approval, so it needs a reason and an approval.
    expect((await request(app).post(`/portal/excellence/projects/${p.id}/objectives`).set(leader).send({ objective: 'Collect plastic', target: 100, unit: 'kg' })).status).toBe(400);
    await request(app).post(`/portal/excellence/projects/${p.id}/objectives`).set(leader).send({ objective: 'Collect plastic', target: 100, unit: 'kg', reason: 'Not recorded at proposal time' }).expect(201);
    const pending = await prisma.objectiveRevision.findFirstOrThrow({ where: { status: 'PENDING' } });
    expect((await request(app).post(`/portal/excellence/revisions/${pending.id}/decide`).set(leader).send({ approve: true })).status).toBe(403);
    await request(app).post(`/portal/excellence/revisions/${pending.id}/decide`).set(dd).send({ approve: true, note: 'Fine' }).expect(200);

    await fillReport(p.id);

    // Concurrent edits: a stale lockVersion is refused.
    const v = await request(app).get(`/portal/excellence/projects/${p.id}/report`).set(leader).expect(200);
    expect(v.body.permissions.canSubmit).toBe(true);
    expect(v.body.metrics.volunteers).toMatchObject({ attendanceRate: { value: 85.71 }, activeContributionRate: { value: 90 }, internalParticipationRate: { value: 60 }, averageHours: { value: 4 } });
    expect(v.body.metrics.finance).toMatchObject({ zeroBudget: true, totalExpenditure: 0, costPerDirectBeneficiary: { value: null } });
    expect((await request(app).put(`/portal/excellence/projects/${p.id}/report`).set(leader).send({ lockVersion: v.body.report.lockVersion - 1, answers: { F1: 'changed' } })).status).toBe(409);

    // A partial declaration is refused; a full one submits and freezes version 1.
    expect((await request(app).post(`/portal/excellence/projects/${p.id}/report/submit`).set(leader).send({ declaration: { ...DECLARATION, accurate: false } })).status).toBe(400);
    const submitted = await request(app).post(`/portal/excellence/projects/${p.id}/report/submit`).set(leader).send({ declaration: DECLARATION }).expect(200);
    expect(submitted.body.report).toMatchObject({ status: 'SUBMITTED', declaredRole: 'President' });
    expect(submitted.body.report.versions).toHaveLength(1);
    await expect(prisma.$executeRawUnsafe('UPDATE "excellence_report_versions" SET "version" = 9')).rejects.toThrow();
    // Locked for the club now.
    expect((await request(app).put(`/portal/excellence/projects/${p.id}/report`).set(leader).send({ answers: { F1: 'x' } })).status).toBe(409);
    expect(await prisma.notification.count({ where: { type: 'EXCELLENCE_SUBMITTED' } })).toBeGreaterThanOrEqual(2);

    // Only the national team runs the review.
    expect((await request(app).post(`/portal/excellence/projects/${p.id}/review/start`).set(dd)).status).toBe(403);
    await request(app).post(`/portal/excellence/projects/${p.id}/review/start`).set(admin).expect(200);
    await request(app).post(`/portal/excellence/projects/${p.id}/clarifications`).set(admin).send({ fields: ['F3'], message: 'Please attach the recycler receipt.', evidenceRequested: true }).expect(201);
    const reopened = await request(app).get(`/portal/excellence/projects/${p.id}/report`).set(leader).expect(200);
    expect(reopened.body.report.status).toBe('CLARIFICATION_REQUESTED');
    expect(reopened.body.clarifications[0]).toMatchObject({ status: 'OPEN', evidenceRequested: true });
    await request(app).put(`/portal/excellence/projects/${p.id}/report`).set(leader).send({ answers: { F3: 'Recycler receipt attached' } }).expect(200);
    expect((await request(app).post(`/portal/excellence/projects/${p.id}/report/submit`).set(leader).send({ declaration: DECLARATION })).status).toBe(400);
    const re = await request(app).post(`/portal/excellence/projects/${p.id}/report/submit`).set(leader).send({ declaration: DECLARATION, clarificationResponse: 'Added the receipt.' }).expect(200);
    expect(re.body.report.status).toBe('RESUBMITTED');
    expect(re.body.report.versions).toHaveLength(2);
    await request(app).post(`/portal/excellence/projects/${p.id}/review/accept`).set(admin).expect(200);
    const evaluation = await prisma.projectEvaluation.findUniqueOrThrow({ where: { projectId: p.id }, include: { framework: true } });
    expect(evaluation).toMatchObject({ stage: 'EVIDENCE_VERIFICATION', round: 1 });
    expect(evaluation.framework.version).toBe(1);

    // Panel: only the super admin manages it.
    expect((await request(app).put(`/portal/excellence/panel/${ids.ev1}`).set(admin).send({ isEvaluator: true, isModerator: false })).status).toBe(403);
    for (const id of [ids.ev1, ids.ev2, ids.leader]) await request(app).put(`/portal/excellence/panel/${id}`).set(superAdmin).send({ isEvaluator: true, isModerator: false }).expect(200);
    await request(app).put(`/portal/excellence/panel/${ids.moderator}`).set(superAdmin).send({ isEvaluator: false, isModerator: true }).expect(200);

    // Evaluators can't score their own club's projects, or non-panel people.
    expect((await request(app).post(`/portal/excellence/projects/${p.id}/assignments`).set(admin).send({ portalUserId: ids.leader })).status).toBe(409);
    expect((await request(app).post(`/portal/excellence/projects/${p.id}/assignments`).set(admin).send({ portalUserId: ids.dd })).status).toBe(400);
    const a1 = (await request(app).post(`/portal/excellence/projects/${p.id}/assignments`).set(admin).send({ portalUserId: ids.ev1 }).expect(201)).body.id;
    const a2 = (await request(app).post(`/portal/excellence/projects/${p.id}/assignments`).set(admin).send({ portalUserId: ids.ev2 }).expect(201)).body.id;
    expect((await request(app).post(`/portal/excellence/projects/${p.id}/assignments`).set(admin).send({ portalUserId: ids.ev2 })).status).toBe(409);

    // Discussion with the club, with the seven standard questions.
    const meeting = await request(app).post(`/portal/excellence/projects/${p.id}/meetings`).set(admin).send({ scheduledAt: new Date(Date.now() + DAY).toISOString(), format: 'ONLINE', evaluatorIds: [ids.ev1], chairperson: 'Ama Perera' }).expect(201);
    const m = await prisma.evaluationMeeting.findUniqueOrThrow({ where: { id: meeting.body.id } });
    expect((m.answers as unknown[]).length).toBe(7);
    await request(app).patch(`/portal/excellence/meetings/${m.id}`).set(ev1).send({ internalNotes: 'Strong chair', clubFeedback: 'Great evidence pack' }).expect(200);
    expect((await request(app).patch(`/portal/excellence/meetings/${m.id}`).set(ev1).send({ status: 'COMPLETED' })).status).toBe(403);
    await request(app).patch(`/portal/excellence/meetings/${m.id}`).set(admin).send({ status: 'COMPLETED' }).expect(200);

    // Scoring rules: conflict declaration first; ratings 1-10; pending is not a rating.
    expect((await request(app).put(`/portal/excellence/assignments/${a1}/ratings`).set(ev1).send({ ratings: ratings() })).status).toBe(409);
    expect((await request(app).put(`/portal/excellence/assignments/${a1}/ratings`).set(ev2).send({ ratings: [] })).status).toBe(404);
    await request(app).post(`/portal/excellence/assignments/${a1}/conflict`).set(ev1).send({ conflict: false }).expect(200);
    await request(app).post(`/portal/excellence/assignments/${a2}/conflict`).set(ev2).send({ conflict: false }).expect(200);
    expect((await request(app).put(`/portal/excellence/assignments/${a1}/ratings`).set(ev1).send({ ratings: [{ criterionKey: 'C01', rating: 11 }] })).status).toBe(400);
    expect((await request(app).put(`/portal/excellence/assignments/${a1}/ratings`).set(ev1).send({ ratings: [{ criterionKey: 'C01', rating: 0 }] })).status).toBe(400);
    expect((await request(app).put(`/portal/excellence/assignments/${a1}/ratings`).set(ev1).send({ ratings: [{ criterionKey: 'C99', rating: 5 }] })).status).toBe(400);
    const draft = await request(app).put(`/portal/excellence/assignments/${a1}/ratings`).set(ev1).send({ ratings: [{ criterionKey: 'C02', pending: true }, { criterionKey: 'C01', rating: 10 }] }).expect(200);
    expect(draft.body.assignment.problems.join(' ')).toMatch(/pending verification/);
    expect(draft.body.assignment.problems.join(' ')).toMatch(/needs a written justification/);
    expect(draft.body.assignment.preview).toMatchObject({ complete: false, finalScore: null });
    expect((await request(app).post(`/portal/excellence/assignments/${a1}/submit`).set(ev1)).status).toBe(400);
    expect((await prisma.projectEvaluation.findUniqueOrThrow({ where: { projectId: p.id } })).stage).toBe('IN_PROGRESS');

    await request(app).put(`/portal/excellence/assignments/${a1}/ratings`).set(ev1).send({ ratings: ratings() }).expect(200);
    // Blind: before submitting, evaluator 2 can't see evaluator 1.
    expect((await request(app).get(`/portal/excellence/projects/${p.id}/workspace`).set(ev2).expect(200)).body.others).toBeNull();
    const s1 = await request(app).post(`/portal/excellence/assignments/${a1}/submit`).set(ev1).expect(200);
    expect(s1.body.assignment.preview.finalScore).toBe(81);
    expect((await request(app).post(`/portal/excellence/assignments/${a1}/submit`).set(ev1)).status).toBe(409);

    // Evaluator 2 differs by exactly 3 on Actual Impact (8 vs 5): flagged for moderation.
    await request(app).put(`/portal/excellence/assignments/${a2}/ratings`).set(ev2).send({ ratings: ratings({ C02: 5 }) }).expect(200);
    await request(app).post(`/portal/excellence/assignments/${a2}/submit`).set(ev2).expect(200);
    let c = await request(app).get(`/portal/excellence/projects/${p.id}/case`).set(admin).expect(200);
    expect(c.body.evaluation.stage).toBe('PENDING_MODERATION');
    expect(c.body.evaluation.moderation).toHaveLength(1);
    expect(c.body.evaluation.moderation[0]).toMatchObject({ criterionKey: 'C02', spread: 3 });
    expect(c.body.evaluation.provisional.finalScore).toBe(78.75); // C02 averages 6.5 (9.75 of 15) until moderated
    const approvalBody = { strengths: ['Measured impact', 'Strong leadership', 'Great storytelling'], improvements: ['Media outreach', 'Follow-up plan', 'Sustainability'], overallComments: 'An excellent, well-evidenced cleanup.', recommendations: 'Partner with a recycler for a permanent collection point.' };
    expect((await request(app).post(`/portal/excellence/projects/${p.id}/approve`).set(admin).send(approvalBody)).status).toBe(409);

    // Evaluators can't moderate; a moderator resolves with a written reason. Original scores stay.
    expect((await request(app).post(`/portal/excellence/moderation/${c.body.evaluation.moderation[0].id}/resolve`).set(ev1).send({ rating: 8, resolution: 'Evidence verified' })).status).toBe(403);
    await request(app).post(`/portal/excellence/moderation/${c.body.evaluation.moderation[0].id}/resolve`).set(moderator).send({ rating: 8, resolution: 'Weighbridge receipt verified the 124.5 kg.' }).expect(200);
    c = await request(app).get(`/portal/excellence/projects/${p.id}/case`).set(admin).expect(200);
    expect(c.body.evaluation.stage).toBe('PENDING_APPROVAL');
    expect(c.body.evaluation.assignments.find((x: { id: string }) => x.id === a2).ratings.find((r: { criterionKey: string }) => r.criterionKey === 'C02').rating).toBe(5);

    // Approval needs exactly three strengths and three improvements.
    expect((await request(app).post(`/portal/excellence/projects/${p.id}/approve`).set(admin).send({ ...approvalBody, strengths: ['One', 'Two'] })).status).toBe(400);
    expect((await request(app).post(`/portal/excellence/projects/${p.id}/approve`).set(ev1).send(approvalBody)).status).toBe(403);
    const approved = await request(app).post(`/portal/excellence/projects/${p.id}/approve`).set(admin).send(approvalBody).expect(200);
    expect(approved.body).toMatchObject({ finalScore: 81, classification: 'GOLD' });
    const result = await prisma.evaluationResult.findFirstOrThrow({ where: { evaluation: { projectId: p.id } } });
    expect((result.pillarResults as Array<{ earned: string }>).map((x) => Number(x.earned))).toEqual([27.5, 21.5, 11.5, 8.5, 12]);
    // Approved results can't be changed silently.
    await expect(prisma.$executeRawUnsafe(`UPDATE "evaluation_results" SET "finalScore" = 99 WHERE id = '${result.id}'`)).rejects.toThrow();

    // Not visible to the club until published.
    expect((await request(app).get(`/portal/excellence/projects/${p.id}/result`).set(leader).expect(200)).body.published).toBe(false);
    expect((await request(app).get(`/portal/excellence/projects/${p.id}/result/pdf`).set(leader)).status).toBe(409);
    list = await request(app).get('/portal/excellence/projects').set(leader).expect(200);
    expect(list.body.rows[0].finalScore).toBeNull();

    // An open serious investigation withholds publication.
    const flag = await request(app).post(`/portal/excellence/projects/${p.id}/compliance`).set(admin).send({ category: 'MISLEADING_ATTENDANCE', description: 'Attendance sheet looks duplicated.' }).expect(201);
    expect((await request(app).get('/portal/excellence/compliance').set(leader)).status).toBe(403);
    expect((await request(app).post(`/portal/excellence/projects/${p.id}/publish`).set(admin)).status).toBe(409);
    expect((await request(app).patch(`/portal/excellence/compliance/${flag.body.id}`).set(admin).send({ status: 'DISMISSED' })).status).toBe(400);
    await request(app).patch(`/portal/excellence/compliance/${flag.body.id}`).set(admin).send({ status: 'DISMISSED', resolution: 'Sheet was a photocopy of a valid list.' }).expect(200);
    await request(app).post(`/portal/excellence/projects/${p.id}/publish`).set(admin).expect(200);

    const club1 = await request(app).get(`/portal/excellence/projects/${p.id}/result`).set(leader).expect(200);
    expect(club1.body).toMatchObject({ published: true, result: { finalScore: 81, classification: 'GOLD' } });
    expect(JSON.stringify(club1.body)).not.toMatch(/Strong chair|internalNotes|Attendance sheet/);
    expect(club1.body.discussionFeedback[0].feedback).toBe('Great evidence pack');
    const pdf = await request(app).get(`/portal/excellence/projects/${p.id}/result/pdf`).set(leader).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.slice(0, 4).toString()).toBe('%PDF');
    expect((await request(app).get(`/portal/excellence/projects/${p.id}/result`).set(otherLeader)).status).toBe(403);
    expect(await prisma.notification.count({ where: { type: 'EXCELLENCE_RESULT' } })).toBe(1);

    // Club performance and the national dashboard only count official results.
    const perf = await request(app).get(`/portal/excellence/clubs/${club.id}/performance`).set(leader).expect(200);
    expect(perf.body).toMatchObject({ evaluatedProjects: 1, averageScore: 81, medianScore: 81, highestScore: 81 });
    expect(perf.body.classifications.find((x: { key: string }) => x.key === 'GOLD').count).toBe(1);
    expect((await request(app).get(`/portal/excellence/clubs/${club.id}/performance`).set(otherLeader)).status).toBe(403);
    await project({ title: 'Older project, never evaluated' });
    const dash = await request(app).get('/portal/excellence/dashboard').set(admin).expect(200);
    expect(dash.body.cards).toMatchObject({ evaluated: 1, published: 1, averageScore: 81, highestScore: 81, notEvaluated: 1 });
    expect((await request(app).get('/portal/excellence/dashboard').set(leader)).status).toBe(403);
    const filtered = await request(app).get('/portal/excellence/dashboard?classification=SILVER').set(admin).expect(200);
    expect(filtered.body.cards.evaluated).toBe(0);
    const csv = await request(app).get('/portal/excellence/export/evaluations?classification=GOLD').set(admin).expect(200);
    expect(csv.text).toMatch(/Mount Lavinia beach cleanup/);
    expect(csv.text).not.toMatch(/Older project/);
    expect((await request(app).get('/portal/excellence/export/evaluations').set(leader)).status).toBe(403);

    // A project sent at short notice loses marks from the next approval on; approved results stay.
    await prisma.project.update({ where: { id: p.id }, data: { shortNoticeMarks: 5 } });
    expect((await request(app).get(`/portal/excellence/projects/${p.id}/result`).set(leader).expect(200)).body.result).toMatchObject({ finalScore: 81, shortNoticeMarks: 0 });
    await expect(prisma.$executeRawUnsafe(`UPDATE "evaluation_results" SET "shortNoticeMarks" = 9 WHERE id = '${result.id}'`)).rejects.toThrow();

    // Reopening needs a reason and keeps the earlier result as history.
    expect((await request(app).post(`/portal/excellence/projects/${p.id}/reopen`).set(admin).send({})).status).toBe(400);
    await request(app).post(`/portal/excellence/projects/${p.id}/reopen`).set(admin).send({ reason: 'Recycler corrected the weight.' }).expect(200);
    c = await request(app).get(`/portal/excellence/projects/${p.id}/case`).set(admin).expect(200);
    expect(c.body.evaluation).toMatchObject({ stage: 'IN_PROGRESS', round: 2 });
    expect(c.body.evaluation.results[0]).toMatchObject({ finalScore: 81, supersededReason: 'Recycler corrected the weight.' });
    expect(c.body.evaluation.assignments.filter((x: { round: number }) => x.round === 2)).toHaveLength(2);
    expect((await request(app).get(`/portal/excellence/projects/${p.id}/result`).set(leader).expect(200)).body.published).toBe(false);
    expect(c.body.timeline.map((t: { type: string }) => t.type)).toEqual(expect.arrayContaining(['REPORT_SUBMITTED', 'EVIDENCE_REQUESTED', 'REPORT_ACCEPTED', 'EVALUATOR_ASSIGNED', 'MODERATED', 'APPROVED', 'PUBLISHED', 'REOPENED']));

    for (const [who, ev] of [[ids.ev1, ev1], [ids.ev2, ev2]] as const) {
      const a = c.body.evaluation.assignments.find((x: { round: number; portalUserId: string }) => x.round === 2 && x.portalUserId === who);
      await request(app).put(`/portal/excellence/assignments/${a.id}/ratings`).set(ev).send({ ratings: ratings() }).expect(200);
      await request(app).post(`/portal/excellence/assignments/${a.id}/submit`).set(ev).expect(200);
    }
    c = await request(app).get(`/portal/excellence/projects/${p.id}/case`).set(admin).expect(200);
    expect(c.body.evaluation.provisional).toMatchObject({ exactScore: '81', finalScore: 76, shortNoticeMarks: 5 });
    expect((await request(app).post(`/portal/excellence/projects/${p.id}/approve`).set(admin).send(approvalBody).expect(200)).body).toMatchObject({ finalScore: 76, classification: 'SILVER' });
    await request(app).post(`/portal/excellence/projects/${p.id}/publish`).set(admin).expect(200);
    await request(app).get(`/portal/excellence/projects/${p.id}/result/pdf`).set(leader).expect(200);

    // Every action is in the permanent audit log with a readable label.
    const labels = (await prisma.auditLog.findMany({ select: { label: true } })).map((l) => l.label);
    expect(labels).toEqual(expect.arrayContaining(['Submitted an Excellence report', 'Submitted an evaluation', 'Resolved a scoring disagreement (moderation)', 'Approved an evaluation result', 'Published an evaluation result', 'Reopened an evaluation']));
  });

  it('locks objectives when the District Director approves the project, and keeps the originals', async () => {
    const p = await project({ status: 'PENDING_REVIEW', startAt: new Date(Date.now() + 10 * DAY), approvedAt: null });
    await request(app).put(`/portal/excellence/projects/${p.id}/proposal`).set(leader).send({ answers: { B1: 'Plastic on the beach', C1: 'Two-hour sweep' }, category: 'BEACH_CLEANUP' }).expect(200);
    const created = await request(app).post(`/portal/excellence/projects/${p.id}/objectives`).set(leader).send({ objective: 'Collect plastic', target: 100, unit: 'kg' }).expect(201);
    const objId = created.body.objectives[0].id;
    // Free to edit before approval.
    await request(app).patch(`/portal/excellence/objectives/${objId}`).set(leader).send({ target: 120 }).expect(200);
    await request(app).post(`/portal/projects/${p.id}/approve`).set(dd).send({}).expect(200);
    const o = await prisma.projectObjective.findUniqueOrThrow({ where: { id: objId } });
    expect(o.lockedAt).not.toBeNull();
    expect(o.originalValues).toMatchObject({ target: 120, unit: 'kg' });
    expect((await request(app).put(`/portal/excellence/projects/${p.id}/proposal`).set(leader).send({ answers: { B1: 'changed' } })).status).toBe(409);
    // No silent changes: a reason, then approval; the original stays.
    expect((await request(app).patch(`/portal/excellence/objectives/${objId}`).set(leader).send({ target: 60 })).status).toBe(400);
    await request(app).patch(`/portal/excellence/objectives/${objId}`).set(leader).send({ target: 60, reason: 'Storm closed half the beach' }).expect(200);
    expect(Number((await prisma.projectObjective.findUniqueOrThrow({ where: { id: objId } })).target)).toBe(120);
    expect((await request(app).patch(`/portal/excellence/objectives/${objId}`).set(leader).send({ target: 50, reason: 'Again' })).status).toBe(409);
    const rev = await prisma.objectiveRevision.findFirstOrThrow({ where: { objectiveId: objId } });
    await request(app).post(`/portal/excellence/revisions/${rev.id}/decide`).set(admin).send({ approve: true }).expect(200);
    const after = await prisma.projectObjective.findUniqueOrThrow({ where: { id: objId } });
    expect(Number(after.target)).toBe(60);
    expect(after.originalValues).toMatchObject({ target: 120 });
    expect(await prisma.objectiveRevision.findUniqueOrThrow({ where: { id: rev.id } })).toMatchObject({ status: 'APPROVED', previous: expect.objectContaining({ target: 120 }), reason: 'Storm closed half the beach' });
  });

  it('versions the framework: weights must total 100, bands can’t leave gaps, old evaluations keep their version', async () => {
    const list = await request(app).get('/portal/excellence/frameworks').set(superAdmin).expect(200);
    expect(list.body).toHaveLength(1);
    expect((await request(app).post('/portal/excellence/frameworks').set(admin).send({})).status).toBe(403);
    const draft = await request(app).post('/portal/excellence/frameworks').set(superAdmin).send({ notes: 'More weight on impact' }).expect(201);
    expect(draft.body).toMatchObject({ version: 2, status: 'DRAFT' });
    const config = JSON.parse(JSON.stringify(DEFAULT_FRAMEWORK));
    config.pillars[0].criteria[1].maxMarks = 20; // total 105
    await request(app).patch(`/portal/excellence/frameworks/${draft.body.id}`).set(superAdmin).send({ config }).expect(200);
    const bad = await request(app).post(`/portal/excellence/frameworks/${draft.body.id}/activate`).set(superAdmin).send({ effectiveFrom: new Date().toISOString() });
    expect(bad.status).toBe(400);
    expect(bad.body.error.message).toMatch(/total exactly 100 \(now 105\)/);
    config.pillars[4].criteria[0].maxMarks = 0; // invalid
    await request(app).patch(`/portal/excellence/frameworks/${draft.body.id}`).set(superAdmin).send({ config }).expect(200);
    expect((await request(app).post(`/portal/excellence/frameworks/${draft.body.id}/activate`).set(superAdmin).send({ effectiveFrom: new Date().toISOString() })).status).toBe(400);
    config.pillars[4].criteria[0].maxMarks = 5;
    config.pillars[2].criteria[0].maxMarks = 5; // C09 10 -> 5 balances C02 15 -> 20: total 100
    await request(app).patch(`/portal/excellence/frameworks/${draft.body.id}`).set(superAdmin).send({ config }).expect(200);

    // An evaluation opened now keeps version 1.
    const p = await project();
    await request(app).post(`/portal/excellence/projects/${p.id}/objectives`).set(leader).send({ objective: 'Collect plastic', target: 100, unit: 'kg', reason: 'Not recorded at proposal time' }).expect(201);
    await prisma.objectiveRevision.updateMany({ data: { status: 'APPROVED' } });
    await prisma.projectObjective.updateMany({ where: { projectId: p.id }, data: { removedAt: null } });
    await fillReport(p.id);
    await request(app).post(`/portal/excellence/projects/${p.id}/report/submit`).set(leader).send({ declaration: DECLARATION }).expect(200);
    await request(app).post(`/portal/excellence/projects/${p.id}/review/accept`).set(admin).expect(200);

    await request(app).post(`/portal/excellence/frameworks/${draft.body.id}/activate`).set(superAdmin).send({ effectiveFrom: new Date(Date.now() - 1000).toISOString() }).expect(200);
    expect((await request(app).patch(`/portal/excellence/frameworks/${draft.body.id}`).set(superAdmin).send({ notes: 'x' })).status).toBe(409);
    const cat = await request(app).get('/portal/excellence/catalogue').set(leader).expect(200);
    expect(cat.body.framework.version).toBe(2);
    const e = await prisma.projectEvaluation.findUniqueOrThrow({ where: { projectId: p.id }, include: { framework: true } });
    expect(e.framework.version).toBe(1);
  });

  it('keeps restricted evidence away from District Directors, signs private files, and runs reminders once', async () => {
    const p = await project();
    await request(app).put(`/portal/excellence/projects/${p.id}/report`).set(leader).send({ finance: { approvedBudget: 10000 }, groups: { expenses: [{ category: 'Transport', quantity: 2, unitCost: 1500 }], income: [{ source: 'Club', category: 'Club contribution', amount: 5000 }] }, stats: { directBeneficiaries: 100 } }).expect(200);
    await request(app).post(`/portal/excellence/projects/${p.id}/evidence`).set(leader).send({ category: 'RECEIPTS', name: 'receipt.pdf', url: 'private:excellence-private/0b6f8d1e-2d4c-4c5e-9a1b-1c2d3e4f5a6b.pdf' }).expect(201);
    await request(app).post(`/portal/excellence/projects/${p.id}/evidence`).set(leader).send({ category: 'PHOTOGRAPHS', name: 'photo.jpg', url: 'https://media.example.org/photo.jpg' }).expect(201);
    const mine = await request(app).get(`/portal/excellence/projects/${p.id}/report`).set(leader).expect(200);
    expect(mine.body.evidence).toHaveLength(2);
    expect(mine.body.evidence[0]).toMatchObject({ restricted: true, url: null });
    expect(mine.body.metrics.finance).toMatchObject({ totalIncome: 5000, totalExpenditure: 3000, remainingBalance: 2000, budgetVariance: -7000, budgetUtilization: { value: 30 }, costPerDirectBeneficiary: { value: 30 } });
    const ddView = await request(app).get(`/portal/excellence/projects/${p.id}/report`).set(dd).expect(200);
    expect(ddView.body.evidence).toHaveLength(1);
    expect(ddView.body.metrics.finance).toBeNull();
    expect(ddView.body.groups.expenses).toEqual([]);
    expect((await request(app).get(`/portal/excellence/evidence/${mine.body.evidence[0].id}/download`).set(dd)).status).toBe(403);

    // Follow-ups: reminders go once.
    const end = new Date(p.startAt!.getTime() + 240 * 60 * 1000);
    await request(app).post(`/portal/excellence/projects/${p.id}/follow-ups`).set(leader).send({ activity: 'Check the bins', dueDate: new Date(end.getTime() - DAY).toISOString() }).expect(201);
    expect(await runExcellenceReminders()).toBe(1);
    expect(await runExcellenceReminders()).toBe(0);
    expect(await prisma.notification.count({ where: { type: 'EXCELLENCE_FOLLOW_UP' } })).toBeGreaterThanOrEqual(1);
  });

  it('builds award shortlists from published results without declaring winners', async () => {
    await request(app).post('/portal/excellence/awards/standard').set(admin).send({ year: new Date().getUTCFullYear() }).expect(201);
    const awards = await request(app).get('/portal/excellence/awards').set(admin).expect(200);
    expect(awards.body).toHaveLength(13);
    expect((await request(app).get('/portal/excellence/awards').set(leader).expect(200)).body).toHaveLength(0);
    const best = awards.body.find((a: { name: string }) => a.name === 'Best Project of the Year');
    const shortlist = await request(app).post(`/portal/excellence/awards/${best.id}/shortlist`).set(admin).expect(200);
    expect(shortlist.body.candidates).toEqual([]);
    expect(shortlist.body.candidates.some((c: { status: string }) => c.status === 'WINNER')).toBe(false);
    expect((await request(app).post(`/portal/excellence/awards/${best.id}/shortlist`).set(leader)).status).toBe(403);
  });
});
