jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

const fields = (startAt: Date) => ({
  title: 'National coastal clean-up',
  coverUrl: 'https://media.example.org/c.jpg',
  description: 'One day, every coast',
  format: 'IN_PERSON',
  sdgGoals: [14],
  startAt: startAt.toISOString(),
  durationMinutes: 180,
  locationName: 'Galle Face',
  latitude: 6.927,
  longitude: 79.845,
  checkInRadiusM: 150,
  expectedParticipants: 500,
  sites: [{ name: 'Negombo beach', latitude: 7.21, longitude: 79.835, checkInRadiusM: 150 }],
});

describeDb('National projects (database)', () => {
  let western: { id: string };
  let southern: { id: string };
  let colomboClub: { id: string };
  let galleClub: { id: string };
  let admin: Auth;
  let westernDD: { id: string; auth: Auth };
  let southernDD: Auth;
  let president: Auth;

  const portal = async (email: string, roles: object[], isSuperAdmin = false) => {
    const u = await prisma.portalUser.create({ data: { email, name: email.split('@')[0], isSuperAdmin, roles: { create: roles as never } } });
    return { id: u.id, auth: { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: isSuperAdmin })}` } as Auth };
  };
  const volunteer = async (email: string, clubId: string) => {
    const user = await prisma.user.create({ data: { email, detailsCompletedAt: new Date(), profile: { create: { name: email } } } });
    await prisma.clubMembership.create({ data: { clubId, userId: user.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: user.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, roles: [] })}` } as Auth };
  };

  beforeEach(async () => {
    await resetDatabase();
    western = await prisma.district.create({ data: { name: 'Western' } });
    southern = await prisma.district.create({ data: { name: 'Southern' } });
    colomboClub = await prisma.club.create({ data: { districtId: western.id, type: 'DISTRICT', name: 'Colombo District Club' } });
    galleClub = await prisma.club.create({ data: { districtId: southern.id, type: 'DISTRICT', name: 'Galle District Club' } });
    admin = (await portal('admin@example.org', [], true)).auth;
    westernDD = await portal('wdd@example.org', [{ scope: 'DISTRICT', scopeId: western.id }]);
    southernDD = (await portal('sdd@example.org', [{ scope: 'DISTRICT', scopeId: southern.id }])).auth;
    president = (await portal('pres@example.org', [{ scope: 'CLUB', scopeId: colomboClub.id, isClubAdmin: true }])).auth;
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('national team creates it, the project head runs it, the assigned District Director approves', async () => {
    expect((await request(app).post('/portal/national-projects').set(westernDD.auth).send({ districtIds: [western.id], title: 'X' })).status).toBe(403);
    const created = await request(app)
      .post('/portal/national-projects')
      .set(admin)
      .send({ districtIds: [western.id], ...fields(new Date(Date.now() + 14 * DAY)) })
      .expect(201);
    const id = created.body.id;
    expect(created.body).toMatchObject({ isNational: true, club: null, districts: [{ id: western.id, name: 'Western' }] });

    // Project head login, scoped to this project.
    const head = await request(app)
      .post('/portal/admin/users')
      .set(admin)
      .send({ email: 'head@example.org', name: 'Head', roles: [{ scope: 'PROJECT', scopeId: id, title: 'Project head' }] })
      .expect(201);
    const headAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: head.body.id, superAdmin: false })}` };
    expect((await request(app).post('/portal/admin/users').set(admin).send({ email: 'x@example.org', name: 'X', roles: [{ scope: 'PROJECT', scopeId: colomboClub.id }] })).status).toBe(400);

    // Drafts: head and national team only.
    expect((await request(app).get(`/portal/projects/${id}`).set(westernDD.auth)).status).toBe(404);
    expect((await request(app).get(`/portal/projects/${id}`).set(president)).status).toBe(403);
    await request(app).patch(`/portal/projects/${id}`).set(headAuth).send({ description: 'Updated by the head' }).expect(200);
    await request(app).post(`/portal/projects/${id}/submit`).set(headAuth).expect(200);
    const note = await prisma.notification.findFirst({ where: { portalUserId: westernDD.id, type: 'PROJECT_SUBMITTED' } });
    expect(note?.body).toContain('National project');

    // Only the assigned district reviews it.
    expect((await request(app).get(`/portal/projects/${id}`).set(southernDD)).status).toBe(403);
    const list = await request(app).get('/portal/projects').query({ tab: 'WAITING' }).set(westernDD.auth).expect(200);
    expect(list.body.items.map((p: { id: string }) => p.id)).toEqual([id]);
    expect((await request(app).post(`/portal/projects/${id}/approve`).set(southernDD).send({})).status).toBe(403);
    expect((await request(app).post(`/portal/projects/${id}/approve`).set(headAuth).send({})).status).toBe(403);
    const approved = await request(app).post(`/portal/projects/${id}/approve`).set(westernDD.auth).send({ fixedPoints: 50 }).expect(200);
    expect(approved.body.fixedPoints).toBe(50);

    // Assign another district: its Director now sees it.
    await request(app).put(`/portal/projects/${id}/districts`).set(admin).send({ districtIds: [western.id, southern.id] }).expect(200);
    await request(app).get(`/portal/projects/${id}`).set(southernDD).expect(200);
    expect((await request(app).put(`/portal/projects/${id}/districts`).set(headAuth).send({ districtIds: [western.id] })).status).toBe(403);
  });

  it('shows to Volunteers in assigned districts, and anyone in a chapter can RSVP', async () => {
    const created = await request(app)
      .post('/portal/national-projects')
      .set(admin)
      .send({ districtIds: [western.id], ...fields(new Date(Date.now() + 14 * DAY)) })
      .expect(201);
    await prisma.project.update({ where: { id: created.body.id }, data: { status: 'APPROVED' } });
    const colombo = await volunteer('c@example.org', colomboClub.id);
    const galle = await volunteer('g@example.org', galleClub.id);
    const mine = await request(app).get('/projects').query({ where: 'MY_CLUB' }).set(colombo.auth).expect(200);
    expect(mine.body.map((p: { id: string }) => p.id)).toEqual([created.body.id]);
    expect(mine.body[0]).toMatchObject({ isNational: true, hostedByOtherClub: false, club: null });
    expect((await request(app).get('/projects').query({ where: 'MY_CLUB' }).set(galle.auth)).body).toEqual([]);
    expect((await request(app).get('/projects').query({ where: 'ALL' }).set(galle.auth)).body).toHaveLength(1);
    await request(app).put(`/projects/${created.body.id}/rsvp`).set(galle.auth).send({ status: 'GOING', answers: { transport: 'OWN', agreeGuidelines: true } }).expect(200);
  });
});
