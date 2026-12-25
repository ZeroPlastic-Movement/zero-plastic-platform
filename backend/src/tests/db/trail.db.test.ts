jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const MIN = 60 * 1000;
// Start (Galle Face) and finish (Mount Lavinia) are about 9 km apart.
const START = { latitude: 6.9271, longitude: 79.8449 };
const FINISH = { latitude: 6.8389, longitude: 79.8653 };

describeDb('Trail projects: check in at the start, check out at the finish (database)', () => {
  let club: { id: string };
  let leaderId: string;
  let leaderAuth: Auth;

  async function volunteer(email: string) {
    const user = await prisma.user.create({ data: { email, detailsCompletedAt: new Date(), profile: { create: { name: email.split('@')[0] } } } });
    await prisma.clubMembership.create({ data: { clubId: club.id, userId: user.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: user.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, roles: [] })}` } as Auth };
  }

  async function trail(startAt: Date, durationMinutes = 180) {
    return prisma.project.create({
      data: {
        clubId: club.id,
        status: 'APPROVED',
        markingPolicy: 1,
        title: 'Zero Plastic Trail',
        format: 'IN_PERSON',
        startAt,
        durationMinutes,
        locationName: 'Galle Face',
        latitude: START.latitude,
        longitude: START.longitude,
        checkInRadiusM: 200,
        separateCheckOut: true,
        checkOutLocationName: 'Mount Lavinia beach',
        checkOutLatitude: FINISH.latitude,
        checkOutLongitude: FINISH.longitude,
        checkOutRadiusM: 200,
        createdById: leaderId,
      },
    });
  }

  beforeEach(async () => {
    await resetDatabase();
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "attendances", "attendance_fixes", "rsvps", "project_reports" CASCADE');
    const district = await prisma.district.create({ data: { name: 'Colombo' } });
    club = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo North' } });
    const leader = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead', roles: { create: [{ scope: 'CLUB', scopeId: club.id, isClubAdmin: true }] } } });
    leaderId = leader.id;
    leaderAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: leader.id, superAdmin: false })}` };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('the leader sets a finish point; it is needed before sending for review and must be in person', async () => {
    const created = await request(app)
      .post('/portal/projects')
      .set(leaderAuth)
      .send({ clubId: club.id, title: 'Trail', format: 'IN_PERSON', separateCheckOut: true, checkOutRadiusM: 1000 })
      .expect(400);
    expect(created.body.message ?? created.body.error?.message ?? JSON.stringify(created.body)).toMatch(/radius/i);

    const draft = await request(app)
      .post('/portal/projects')
      .set(leaderAuth)
      .send({
        clubId: club.id,
        title: 'Trail',
        description: 'Walk and clean',
        coverUrl: 'https://example.org/c.jpg',
        format: 'IN_PERSON',
        sdgGoals: [14],
        startAt: new Date(Date.now() + 30 * 24 * 60 * MIN).toISOString(),
        durationMinutes: 180,
        expectedParticipants: 50,
        locationName: 'Galle Face',
        ...START,
        checkInRadiusM: 200,
        separateCheckOut: true,
      })
      .expect(201);
    expect(draft.body).toMatchObject({ separateCheckOut: true, checkOutPoint: { name: null, latitude: null } });
    const submit = await request(app).post(`/portal/projects/${draft.body.id}/submit`).set(leaderAuth).expect(400);
    expect(JSON.stringify(submit.body)).toContain('checkOutLatitude');

    const done = await request(app)
      .patch(`/portal/projects/${draft.body.id}`)
      .set(leaderAuth)
      .send({ checkOutLocationName: 'Mount Lavinia beach', checkOutLatitude: FINISH.latitude, checkOutLongitude: FINISH.longitude, checkOutRadiusM: 200 })
      .expect(200);
    expect(done.body.checkOutPoint).toEqual({ name: 'Mount Lavinia beach', latitude: FINISH.latitude, longitude: FINISH.longitude, radiusM: 200 });
    await request(app).post(`/portal/projects/${draft.body.id}/submit`).set(leaderAuth).expect(200);
  });

  it('check in at the start, blocked at the start for check-out, check out at the finish; points from start to finish', async () => {
    const v = await volunteer('walker@example.org');
    const p = await trail(new Date(Date.now() - 60 * MIN));

    const detail = await request(app).get(`/projects/${p.id}`).set(v.auth).expect(200);
    expect(detail.body).toMatchObject({ separateCheckOut: true, checkOutPoint: { name: 'Mount Lavinia beach', radiusM: 200 } });

    // Check-in only at the start, never at the finish.
    expect((await request(app).post(`/projects/${p.id}/check-in`).set(v.auth).send(FINISH)).status).toBe(422);
    await request(app).post(`/projects/${p.id}/check-in`).set(v.auth).send(START).expect(200);
    await prisma.attendance.updateMany({ where: { projectId: p.id }, data: { checkedInAt: new Date(Date.now() - 60 * MIN) } });

    // Checking out at the start is blocked with a clear message; a location is required.
    const atStart = await request(app).post(`/projects/${p.id}/check-out`).set(v.auth).send(START).expect(422);
    expect(JSON.stringify(atStart.body)).toMatch(/from the finish \(Mount Lavinia beach\)/);
    expect((await request(app).post(`/projects/${p.id}/check-out`).set(v.auth).send({})).status).toBe(400);

    // At the finish, before the end time: a normal finish (no "early" warning).
    const out = await request(app).post(`/projects/${p.id}/check-out`).set(v.auth).send(FINISH).expect(200);
    expect(out.body).toMatchObject({ myStatus: 'CHECKED_OUT', myAttendance: { checkOutType: 'NORMAL', minutes: 60, possiblePoints: 10 } });
    expect((await prisma.attendance.findFirstOrThrow({ where: { projectId: p.id } })).checkOutDistanceM).toBeLessThan(5);
  });

  it('no automatic check-out on a trail: forgot to check out earns nothing until the leader marks them finished', async () => {
    const v = await volunteer('forgot@example.org');
    const p = await trail(new Date(Date.now() - 4 * 60 * MIN), 180); // ended an hour ago
    await prisma.attendance.create({ data: { projectId: p.id, userId: v.id, checkedInAt: p.startAt!, distanceM: 10 } });
    await prisma.rsvp.create({ data: { projectId: p.id, userId: v.id, status: 'GOING' } });

    let detail = await request(app).get(`/projects/${p.id}`).set(v.auth).expect(200);
    expect(detail.body).toMatchObject({ myStatus: 'NO_CHECK_OUT', myPoints: null, canCheckOut: true });

    // Still inside the 2-hour window: checking out at the finish now counts up to the end time.
    await request(app).post(`/projects/${p.id}/check-out`).set(v.auth).send(FINISH).expect(200);
    detail = await request(app).get(`/projects/${p.id}`).set(v.auth).expect(200);
    expect(detail.body).toMatchObject({ myStatus: 'ATTENDED', myPoints: { status: 'PENDING', points: 30 } });

    // Another walker whose phone died: the leader marks them as finished, with a reason.
    const w = await volunteer('phone@example.org');
    await prisma.attendance.create({ data: { projectId: p.id, userId: w.id, checkedInAt: p.startAt!, distanceM: 10 } });
    await prisma.rsvp.create({ data: { projectId: p.id, userId: w.id, status: 'GOING' } });
    let rows = await request(app).get(`/portal/projects/${p.id}/volunteers`).set(leaderAuth).expect(200);
    const items = rows.body.volunteers as Array<{ userId: string; status: string }>;
    expect(items.find((r) => r.userId === w.id)).toMatchObject({ status: 'NO_CHECK_OUT' });
    await request(app).put(`/portal/projects/${p.id}/attendance/${w.id}`).set(leaderAuth).send({ status: 'ATTENDED', minutes: 180, reason: 'Phone died, walked the whole trail' }).expect(200);
    rows = await request(app).get(`/portal/projects/${p.id}/volunteers`).set(leaderAuth).expect(200);
    expect((rows.body.volunteers as Array<{ userId: string; status: string }>).find((r) => r.userId === w.id)).toMatchObject({ status: 'ATTENDED' });
  });
});
