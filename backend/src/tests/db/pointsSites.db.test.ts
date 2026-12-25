jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { pointsFor } from '../../services/participationService';
import { describeDb, resetDatabase, useEarlierRules } from './helpers';

type Auth = Record<string, string>;
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const PIN = { latitude: 6.838, longitude: 79.863 };

describe('fixed project points', () => {
  it('gives the set number for any attended time, else 10 an hour', () => {
    expect(pointsFor(45, { markingPolicy: 1, fixedPoints: 50 })).toBe(50);
    expect(pointsFor(0, { markingPolicy: 1, fixedPoints: 50 })).toBe(0);
    expect(pointsFor(60, { markingPolicy: 1, fixedPoints: null })).toBe(10);
  });
});

describeDb('Project points, check-in sites and district clubs (database)', () => {
  let district: { id: string };
  let club: { id: string };
  let president: { id: string; auth: Auth };
  let director: Auth;
  let superAdmin: Auth;

  const portal = async (email: string, roles: object[], isSuperAdmin = false) => {
    const u = await prisma.portalUser.create({ data: { email, name: email.split('@')[0], isSuperAdmin, roles: { create: roles as never } } });
    return { id: u.id, auth: { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: isSuperAdmin })}` } as Auth };
  };
  const volunteer = async (email: string, clubId?: string) => {
    const user = await prisma.user.create({ data: { email, detailsCompletedAt: new Date(), profile: { create: { name: 'V' } } } });
    if (clubId) await prisma.clubMembership.create({ data: { clubId, userId: user.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: user.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, roles: [] })}` } as Auth };
  };

  beforeEach(async () => {
    await resetDatabase();
    district = await prisma.district.create({ data: { name: 'Western' } });
    club = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo North' } });
    president = await portal('pres@example.org', [{ scope: 'CLUB', scopeId: club.id, title: 'President', isClubAdmin: true }]);
    director = (await portal('dd@example.org', [{ scope: 'DISTRICT', scopeId: district.id }])).auth;
    superAdmin = (await portal('admin@example.org', [], true)).auth;
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('President suggests points, District Director sets and changes them', async () => {
    const draft = await request(app)
      .post('/portal/projects')
      .set(president.auth)
      .send({ clubId: club.id, title: 'Beach', suggestedPoints: 40 })
      .expect(201);
    expect(draft.body.suggestedPoints).toBe(40);
    await useEarlierRules(draft.body.id);
    await prisma.project.update({
      where: { id: draft.body.id },
      data: { status: 'PENDING_REVIEW', startAt: new Date(Date.now() + 10 * DAY), durationMinutes: 120 },
    });
    expect((await request(app).post(`/portal/projects/${draft.body.id}/approve`).set(director).send({ fixedPoints: 0 })).status).toBe(400);
    const approved = await request(app).post(`/portal/projects/${draft.body.id}/approve`).set(director).send({}).expect(200);
    expect(approved.body.fixedPoints).toBe(40);
    expect((await request(app).put(`/portal/projects/${draft.body.id}/points`).set(president.auth).send({ fixedPoints: 99 })).status).toBe(403);
    const changed = await request(app).put(`/portal/projects/${draft.body.id}/points`).set(director).send({ fixedPoints: 60 }).expect(200);
    expect(changed.body.fixedPoints).toBe(60);
    const hourly = await request(app).put(`/portal/projects/${draft.body.id}/points`).set(director).send({ fixedPoints: null }).expect(200);
    expect(hourly.body.fixedPoints).toBeNull();
  });

  it('checks in at the nearest of several sites', async () => {
    const p = await prisma.project.create({
      data: {
        clubId: club.id, status: 'APPROVED', title: 'Coast clean-up', format: 'IN_PERSON', startAt: new Date(Date.now() - 10 * MIN),
        durationMinutes: 180, locationName: 'Mount Lavinia', ...PIN, checkInRadiusM: 100, markingPolicy: 1, fixedPoints: 30, createdById: president.id,
        sites: { create: [{ name: 'Negombo beach', latitude: 7.21, longitude: 79.835, checkInRadiusM: 150 }] },
      },
    });
    const a = await volunteer('a@example.org', club.id);
    const b = await volunteer('b@example.org', club.id);
    const far = await request(app).post(`/projects/${p.id}/check-in`).set(a.auth).send({ latitude: 7.22, longitude: 79.835 });
    expect(far.status).toBe(422);
    expect(far.body.error.message).toContain('Negombo beach');
    const ok = await request(app).post(`/projects/${p.id}/check-in`).set(a.auth).send({ latitude: 7.2105, longitude: 79.835 }).expect(200);
    expect(ok.body.myAttendance.siteId).toBeTruthy();
    expect(ok.body.myPoints).toBeNull();
    await request(app).post(`/projects/${p.id}/check-in`).set(b.auth).send(PIN).expect(200);
    const view = await request(app).get(`/projects/${p.id}`).set(a.auth).expect(200);
    expect(view.body.sites).toHaveLength(1);
    expect(view.body.fixedPoints).toBe(30);
  });

  it('a new district gets its district club, which runs the other clubs of the district', async () => {
    const created = await request(app).post('/portal/districts').set(superAdmin).send({ name: 'Galle' }).expect(201);
    const galleClub = await prisma.club.findFirstOrThrow({ where: { districtId: created.body.id } });
    expect(galleClub).toMatchObject({ name: 'Galle District Club', type: 'DISTRICT' });

    // Non-students join it straight away.
    const v = await volunteer('corp@example.org');
    await prisma.profile.update({ where: { userId: v.id }, data: { volunteerType: 'CORPORATE', companyName: 'Acme' } });
    const joined = await request(app).post(`/clubs/${galleClub.id}/join`).set(v.auth).send({});
    expect(joined.status).toBeLessThan(300);
    expect(await prisma.clubMembership.count({ where: { userId: v.id, clubId: galleClub.id, status: 'ACTIVE' } })).toBe(1);

    // The district club's President manages a university chapter in the same district, not elsewhere.
    const ruhuna = await prisma.club.create({ data: { districtId: created.body.id, type: 'UNIVERSITY', name: 'Ruhuna Club', university: 'Ruhuna' } });
    const uniElsewhere = await prisma.club.create({ data: { districtId: district.id, type: 'UNIVERSITY', name: 'Colombo Uni', university: 'UoC' } });
    const galleHead = await portal('galle@example.org', [{ scope: 'CLUB', scopeId: galleClub.id, title: 'President', isClubAdmin: true }]);
    await request(app).get(`/portal/clubs/${ruhuna.id}/volunteers`).set(galleHead.auth).expect(200);
    expect((await request(app).get(`/portal/clubs/${uniElsewhere.id}/volunteers`).set(galleHead.auth)).status).toBe(403);
    const me = await request(app).get('/portal/auth/me').set(galleHead.auth).expect(200);
    expect(me.body.managedClubIds.sort()).toEqual([galleClub.id, ruhuna.id].sort());
  });
});
