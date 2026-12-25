jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;

const FULL = {
  plasticKg: 124.5,
  bags: 31,
  wasteSentTo: 'Recycler',
  spending: [
    { party: 'Club', amount: 4500 },
    { party: 'Local hotel', amount: 12000, gave: 'Bags, transport' },
  ],
  budgetFileUrl: 'https://media.example.org/budget.pdf',
  budgetFileName: 'budget.pdf',
  peopleReached: 150,
  links: { social: ['https://instagram.com/p/x'], blog: [], press: [] },
  photoUrls: ['https://media.example.org/1.jpg', 'https://media.example.org/2.jpg'],
  highlights: 'Cleared the north end first.',
  problems: 'Not enough gloves.',
};

describeDb('Reports, review and points (database)', () => {
  let leaderAuth: Auth;
  let ddAuth: Auth;
  let otherDdAuth: Auth;
  let club: { id: string };

  async function volunteer(email: string) {
    const user = await prisma.user.create({ data: { email, detailsCompletedAt: new Date(), profile: { create: { name: email.split('@')[0] } } } });
    await prisma.clubMembership.create({ data: { clubId: club.id, userId: user.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: user.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, roles: [] })}` } as Auth };
  }

  async function project(startAt: Date) {
    const leader = await prisma.portalUser.findFirstOrThrow({ where: { email: 'lead@example.org' } });
    return prisma.project.create({
      data: {
        clubId: club.id, status: 'APPROVED', markingPolicy: 1, title: 'Beach clean-up', format: 'IN_PERSON', startAt, durationMinutes: 180,
        latitude: 6.838, longitude: 79.863, checkInRadiusM: 100, createdById: leader.id,
        partners: { create: [{ name: 'Local hotel', status: 'APPROVED' }] },
      },
    });
  }

  beforeEach(async () => {
    await resetDatabase();
    const district = await prisma.district.create({ data: { name: 'Colombo' } });
    const other = await prisma.district.create({ data: { name: 'Gampaha' } });
    club = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo North' } });
    const leader = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead', roles: { create: [{ scope: 'CLUB', scopeId: club.id }] } } });
    const dd = await prisma.portalUser.create({ data: { email: 'dd@example.org', name: 'DD', roles: { create: [{ scope: 'DISTRICT', scopeId: district.id }] } } });
    const otherDd = await prisma.portalUser.create({ data: { email: 'dd2@example.org', name: 'DD2', roles: { create: [{ scope: 'DISTRICT', scopeId: other.id }] } } });
    leaderAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: leader.id, superAdmin: false })}` };
    ddAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: dd.id, superAdmin: false })}` };
    otherDdAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: otherDd.id, superAdmin: false })}` };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('full flow: draft, fix attendance, feedback, submit, send back, resubmit, approve and points', async () => {
    const start = new Date(Date.now() - 2 * DAY);
    const p = await project(start);
    const stayed = await volunteer('a@example.org');
    const gpsFailed = await volunteer('b@example.org');
    const noShow = await volunteer('c@example.org');
    for (const v of [stayed, gpsFailed, noShow]) await prisma.rsvp.create({ data: { projectId: p.id, userId: v.id, status: 'GOING' } });
    await prisma.attendance.create({ data: { projectId: p.id, userId: stayed.id, checkedInAt: start } });

    // Not for a project that hasn't ended.
    const future = await project(new Date(Date.now() + 3 * DAY));
    expect((await request(app).get(`/portal/projects/${future.id}/report`).set(leaderAuth)).status).toBe(409);

    // Reports list: due.
    let list = await request(app).get('/portal/reports').set(leaderAuth).expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].status).toBe('DUE');
    expect((await request(app).get('/portal/projects').set(leaderAuth)).body.items.find((x: { id: string }) => x.id === p.id).reportStatus).toBe('DUE');

    const empty = await request(app).get(`/portal/projects/${p.id}/report`).set(leaderAuth).expect(200);
    expect(empty.body).toMatchObject({ report: null, canEdit: true, canReview: false, status: 'DUE' });
    expect(empty.body.attendance.counts).toMatchObject({ attended: 1, noShow: 2, turnoutPercent: 33 });
    expect(empty.body.project.partners).toEqual(['Local hotel']);

    // Feedback from the app: only Volunteers who attended, once.
    const survey = { rating: 4, organisation: 5, safety: 2, leadership: 4, volunteerAgain: 'YES', comment: 'Well organised, but no first aid kit' };
    expect((await request(app).post(`/projects/${p.id}/feedback`).set(noShow.auth).send(survey)).status).toBe(403);
    // All four scores and "volunteer again" are needed.
    expect((await request(app).post(`/projects/${p.id}/feedback`).set(stayed.auth).send({ rating: 4 })).status).toBe(400);
    const given = await request(app).post(`/projects/${p.id}/feedback`).set(stayed.auth).send(survey).expect(201);
    expect(given.body).toMatchObject({ rating: 4, organisation: 5, safety: 2, leadership: 4, volunteerAgain: 'YES' });
    expect((await request(app).post(`/projects/${p.id}/feedback`).set(stayed.auth).send(survey)).status).toBe(409);
    expect((await request(app).post(`/projects/${p.id}/feedback`).set(stayed.auth).send({ ...survey, rating: 6 })).status).toBe(400);
    // Safety 2 or less alerts the leaders and the District Director.
    expect(await prisma.notification.count({ where: { type: 'SAFETY_CONCERN' } })).toBe(2);

    // Fix attendance for the volunteer whose GPS failed.
    expect((await request(app).put(`/portal/projects/${p.id}/attendance/${gpsFailed.id}`).set(leaderAuth).send({ status: 'ATTENDED' })).status).toBe(400);
    const fixed = await request(app)
      .put(`/portal/projects/${p.id}/attendance/${gpsFailed.id}`)
      .set(leaderAuth)
      .send({ status: 'ATTENDED', minutes: 130, reason: 'GPS failed, I saw her there' });
    expect(fixed.status).toBe(200);
    const row = fixed.body.attendance.volunteers.find((v: { userId: string }) => v.userId === gpsFailed.id);
    expect(row).toMatchObject({ status: 'ATTENDED', minutes: 120, possiblePoints: 20, fix: { reason: 'GPS failed, I saw her there' } });
    expect((await request(app).put(`/portal/projects/${p.id}/attendance/${gpsFailed.id}`).set(ddAuth).send({ status: 'NO_SHOW', reason: 'xxx' })).status).toBe(403);
    // The fixed volunteer can now rate the project, and sees pending points.
    const mine = await request(app).get(`/projects/${p.id}`).set(gpsFailed.auth).expect(200);
    expect(mine.body).toMatchObject({ myStatus: 'ATTENDED', myPoints: { status: 'PENDING', points: 20 }, canGiveFeedback: true });

    // Draft, then submit with missing fields.
    await request(app).put(`/portal/projects/${p.id}/report`).set(leaderAuth).send({ plasticKg: 10 }).expect(200);
    const missing = await request(app).post(`/portal/projects/${p.id}/report/submit`).set(leaderAuth);
    expect(missing.status).toBe(400);
    expect(missing.body.error.message).toMatch(/photoUrls/);
    expect((await request(app).put(`/portal/projects/${p.id}/report`).set(leaderAuth).send({ photoUrls: Array(11).fill('https://x.org/a.jpg') })).status).toBe(400);
    const saved = await request(app).put(`/portal/projects/${p.id}/report`).set(leaderAuth).send(FULL).expect(200);
    expect(saved.body.report).toMatchObject({ status: 'DRAFT', plasticKg: 124.5, spendingTotal: 16500 });
    expect(saved.body.feedback).toMatchObject({
      count: 1,
      average: 4,
      averages: { overall: 4, organisation: 5, safety: 2, leadership: 4 },
      volunteerAgain: { yes: 1, maybe: 0, no: 0 },
      concerns: 1,
    });
    await request(app).post(`/portal/projects/${p.id}/report/submit`).set(leaderAuth).expect(200);

    // Locked while in review.
    expect((await request(app).put(`/portal/projects/${p.id}/report`).set(leaderAuth).send({ bags: 1 })).status).toBe(409);
    expect((await request(app).put(`/portal/projects/${p.id}/attendance/${noShow.id}`).set(leaderAuth).send({ status: 'ATTENDED', reason: 'late add' })).status).toBe(409);

    // District Director: only their own district, comment per section.
    expect((await request(app).get(`/portal/projects/${p.id}/report`).set(otherDdAuth)).status).toBe(403);
    expect((await request(app).post(`/portal/projects/${p.id}/report/approve`).set(leaderAuth)).status).toBe(403);
    list = await request(app).get('/portal/reports').set(ddAuth).expect(200);
    expect(list.body.waiting).toHaveLength(1);
    expect((await request(app).post(`/portal/projects/${p.id}/report/send-back`).set(ddAuth).send({ comments: [] })).status).toBe(400);
    const back = await request(app)
      .post(`/portal/projects/${p.id}/report/send-back`)
      .set(ddAuth)
      .send({ comments: [{ section: 'SPENDING', body: 'Add the budget for gloves' }], note: 'Nearly there' });
    expect(back.status).toBe(200);
    expect(back.body).toMatchObject({ status: 'NEEDS_CHANGES', canReview: false, report: { sendBackNote: 'Nearly there' } });
    expect(back.body.comments).toHaveLength(1);

    // Leader fixes and resubmits; the comments move to history.
    const leaderView = await request(app).get(`/portal/projects/${p.id}/report`).set(leaderAuth).expect(200);
    expect(leaderView.body.canEdit).toBe(true);
    await request(app).put(`/portal/projects/${p.id}/report`).set(leaderAuth).send({ spending: [...FULL.spending, { party: 'Gloves', amount: 3000 }] }).expect(200);
    const again = await request(app).post(`/portal/projects/${p.id}/report/submit`).set(leaderAuth).expect(200);
    expect(again.body).toMatchObject({ resubmitted: true, comments: [], earlierComments: [{ section: 'SPENDING' }] });

    // Approve: points for the two who attended.
    const ok = await request(app).post(`/portal/projects/${p.id}/report/approve`).set(ddAuth).expect(200);
    expect(ok.body.status).toBe('APPROVED');
    const points = await prisma.pointsEntry.findMany({ orderBy: { points: 'desc' } });
    expect(points.map((x) => [x.userId, Number(x.points), x.minutes])).toEqual([
      [stayed.id, 30, 180],
      [gpsFailed.id, 20, 120],
    ]);
    expect((await request(app).post(`/portal/projects/${p.id}/report/approve`).set(ddAuth)).status).toBe(409);
    const after = await request(app).get(`/projects/${p.id}`).set(stayed.auth).expect(200);
    expect(after.body.myPoints).toEqual({ status: 'ADDED', points: 30, minutes: 180 });
    const history = (await request(app).get(`/portal/projects/${p.id}`).set(leaderAuth)).body.history.map((h: { type: string }) => h.type);
    expect(history).toEqual(expect.arrayContaining(['ATTENDANCE_FIXED', 'REPORT_SUBMITTED', 'REPORT_SENT_BACK', 'REPORT_RESUBMITTED', 'REPORT_APPROVED']));

    // Highlight a quote.
    const fb = await prisma.feedback.findFirstOrThrow();
    await request(app).put(`/portal/projects/${p.id}/feedback/${fb.id}`).set(leaderAuth).send({ highlighted: true }).expect(200);
    expect((await prisma.feedback.findFirstOrThrow()).highlighted).toBe(true);
  });

  it('marks reports overdue 7 days after the project', async () => {
    await project(new Date(Date.now() - 9 * DAY));
    const list = await request(app).get('/portal/reports').set(leaderAuth).expect(200);
    expect(list.body.items[0].status).toBe('OVERDUE');
    expect(list.body.metrics).toMatchObject({ total: 1, overdue: 1 });
    expect((await request(app).get('/portal/reports').query({ status: 'DUE' }).set(leaderAuth)).body.items).toHaveLength(0);
  });

  it('online webinar: people who joined get no points, the organizing committee does', async () => {
    const start = new Date(Date.now() - 2 * DAY);
    const leader = await prisma.portalUser.findFirstOrThrow({ where: { email: 'lead@example.org' } });
    const p = await prisma.project.create({
      data: { clubId: club.id, status: 'APPROVED', markingPolicy: 1, title: 'Plastic talk', format: 'ONLINE', meetingUrl: 'https://meet.example.org/x', startAt: start, durationMinutes: 90, createdById: leader.id },
    });
    const joined = await volunteer('joined@example.org');
    const speaker = await volunteer('speaker@example.org');
    await prisma.rsvp.create({ data: { projectId: p.id, userId: joined.id, status: 'GOING' } });
    await prisma.attendance.create({ data: { projectId: p.id, userId: joined.id, checkedInAt: start, markedById: leader.id } });
    await prisma.projectRole.create({ data: { projectId: p.id, userId: speaker.id, title: 'Speaker', createdById: leader.id } });
    const mine = await request(app).get(`/projects/${p.id}`).set(joined.auth).expect(200);
    expect(mine.body.myPoints?.points ?? 0).toBe(0);
    await request(app).put(`/portal/projects/${p.id}/report`).set(leaderAuth).send(FULL).expect(200);
    await request(app).post(`/portal/projects/${p.id}/report/submit`).set(leaderAuth).expect(200);
    await request(app).post(`/portal/projects/${p.id}/report/approve`).set(ddAuth).expect(200);
    const points = await prisma.pointsEntry.findMany();
    expect(points.map((x) => [x.userId, Number(x.points), x.minutes])).toEqual([[speaker.id, 15, 90]]);
  });
});
