jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

describeDb('Demo data (database)', () => {
  let auth: Record<string, string>;

  beforeEach(async () => {
    await resetDatabase();
    const admin = await prisma.portalUser.create({ data: { email: 'admin@example.org', name: 'Admin', isSuperAdmin: true } });
    auth = { Authorization: `Bearer ${signPortalAccessToken({ sub: admin.id, superAdmin: true })}` };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('gives the app store review account people in its Feed, and takes them away again', async () => {
    const before = env.reviewAccount.email;
    env.reviewAccount.email = 'reviewer@example.org';
    try {
      const reviewer = await prisma.user.create({
        data: { email: 'reviewer@example.org', profile: { create: { name: 'Play Review', birthday: new Date('1990-01-01') } } },
      });
      const mine = { Authorization: `Bearer ${signAccessToken({ sub: reviewer.id, roles: [] })}` };
      await request(app).post('/portal/admin/demo-data').set(auth).expect(201);
      const feed = (await request(app).get('/users/me/feed').set(mine).expect(200)).body;
      expect(feed.people.map((p: { name: string }) => p.name).sort()).toEqual(['Amaya Demo', 'Nimal Demo', 'Ruwan Demo', 'Sachini Demo']);
      expect(feed.news.items.map((i: { type: string }) => i.type)).toContain('THANKS');
      await request(app).delete('/portal/admin/demo-data').set(auth);
      expect((await request(app).get('/users/me/feed').set(mine).expect(200)).body).toMatchObject({ total: 0 });
      expect(await prisma.user.count({ where: { id: reviewer.id } })).toBe(1);
    } finally {
      env.reviewAccount.email = before;
    }
  });

  it('super admin creates demo data, signs in as a demo account, and removes it again', async () => {
    const other = await prisma.portalUser.create({ data: { email: 'dd@example.org', name: 'DD' } });
    const otherAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: other.id, superAdmin: false })}` };
    expect((await request(app).post('/portal/admin/demo-data').set(otherAuth)).status).toBe(403);

    expect((await request(app).get('/portal/admin/demo-data').set(auth)).body.exists).toBe(false);
    const created = await request(app).post('/portal/admin/demo-data').set(auth);
    expect(created.status).toBe(201);
    expect(created.body.password).toHaveLength(16);
    expect(created.body.accounts).toHaveLength(4);
    expect((await request(app).post('/portal/admin/demo-data').set(auth)).status).toBe(409);

    // A demo District Director can sign in and sees both demo chapters.
    const login = await request(app)
      .post('/portal/auth/login')
      .send({ email: 'district.director.demo@example.org', password: created.body.password });
    expect(login.status).toBe(200);
    const ddAuth = { Authorization: `Bearer ${login.body.tokens.accessToken}` };
    const clubs = (await request(app).get('/portal/clubs').set(ddAuth)).body as Array<{ id: string; name: string; type: string }>;
    expect(clubs.map((c) => c.name)).toEqual(['Colombo District Club', 'Demo University Chapter']);
    const uni = clubs.find((c) => c.type === 'UNIVERSITY')!;
    const waiting = await request(app).get(`/portal/clubs/${uni.id}/volunteers`).query({ verify: 'WAITING' }).set(ddAuth);
    expect(waiting.body).toMatchObject({ approvalsWaiting: 0, studentIdsWaiting: 2 });
    expect(await prisma.project.count()).toBe(11);
    expect(await prisma.attendance.count()).toBe(14);
    expect(await prisma.rsvp.count()).toBe(22);
    expect(await prisma.projectReport.count()).toBe(3);
    expect(await prisma.pointsEntry.count()).toBe(5);
    expect(await prisma.certificate.count()).toBe(1);
    expect(await prisma.gemClaim.count()).toBe(10);
    expect(await prisma.gemEdit.count()).toBe(1);

    // A project in a demo chapter is removed with it.
    await prisma.project.create({ data: { clubId: uni.id, createdById: login.body.user.id, title: 'Demo cleanup' } });

    await request(app).delete('/portal/admin/demo-data').set(auth).expect(204);
    expect(await prisma.district.count()).toBe(1); // the real Colombo district stays
    expect((await prisma.club.findMany()).map((c) => c.name)).toEqual(['Colombo District Club']);
    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.project.count()).toBe(0);
    expect(await prisma.rsvp.count()).toBe(0);
    expect(await prisma.certificate.count()).toBe(0);
    expect(await prisma.gemClaim.count()).toBe(0);
    expect(await prisma.pointsEntry.count()).toBe(0);
    expect(await prisma.portalUser.count()).toBe(2);
    expect((await request(app).delete('/portal/admin/demo-data').set(auth)).status).toBe(404);
  });
});
