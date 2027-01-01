jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase, useEarlierRules } from './helpers';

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
  let team: Auth;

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
    team = (await portal('team@example.org', [{ scope: 'NATIONAL' }])).auth;
    president = (await portal('pres@example.org', [{ scope: 'CLUB', scopeId: colomboClub.id, isClubAdmin: true }])).auth;
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('national team creates it, the project head runs it, the national team approves', async () => {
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

    await useEarlierRules(id);
    // Drafts: head and national team only.
    expect((await request(app).get(`/portal/projects/${id}`).set(westernDD.auth)).status).toBe(404);
    expect((await request(app).get(`/portal/projects/${id}`).set(president)).status).toBe(403);
    await request(app).patch(`/portal/projects/${id}`).set(headAuth).send({ description: 'Updated by the head' }).expect(200);
    await request(app).post(`/portal/projects/${id}/submit`).set(headAuth).expect(200);
    const notes = await prisma.notification.findMany({ where: { type: 'PROJECT_SUBMITTED' }, include: { portalUser: true } });
    expect(notes.map((n) => n.portalUser?.email).sort()).toEqual(['admin@example.org', 'team@example.org']);
    expect(notes[0].body).toContain('ZeroPlastic National Movement');

    // The assigned District Director sees it but only the national team approves it.
    expect((await request(app).get(`/portal/projects/${id}`).set(southernDD)).status).toBe(403);
    await request(app).get(`/portal/projects/${id}`).set(westernDD.auth).expect(200);
    const ddList = await request(app).get('/portal/projects').query({ tab: 'WAITING' }).set(westernDD.auth).expect(200);
    expect(ddList.body).toMatchObject({ items: [], waitingForReview: 0 });
    const list = await request(app).get('/portal/projects').query({ tab: 'WAITING' }).set(team).expect(200);
    expect(list.body.items.map((p: { id: string }) => p.id)).toEqual([id]);
    for (const who of [westernDD.auth, southernDD, headAuth]) {
      expect((await request(app).post(`/portal/projects/${id}/approve`).set(who).send({})).status).toBe(403);
    }
    expect((await request(app).post(`/portal/projects/${id}/reject`).set(westernDD.auth).send({ reason: 'OTHER', note: 'No thanks' })).status).toBe(403);
    const approved = await request(app).post(`/portal/projects/${id}/approve`).set(team).send({ fixedPoints: 50 }).expect(200);
    expect(approved.body.fixedPoints).toBe(50);
    expect((await request(app).put(`/portal/projects/${id}/points`).set(westernDD.auth).send({ fixedPoints: 5 })).status).toBe(403);

    // Assign another district: its Director now sees it.
    await request(app).put(`/portal/projects/${id}/districts`).set(admin).send({ districtIds: [western.id, southern.id] }).expect(200);
    await request(app).get(`/portal/projects/${id}`).set(southernDD).expect(200);
    expect((await request(app).put(`/portal/projects/${id}/districts`).set(headAuth).send({ districtIds: [western.id] })).status).toBe(403);
  });

  it('shows to Volunteers in every district, and anyone in a chapter can RSVP', async () => {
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
    expect(mine.body[0]).toMatchObject({
      isNational: true,
      hostedByOtherClub: false,
      club: null,
      organiser: { kind: 'NATIONAL', name: 'ZeroPlastic National Movement' },
    });
    for (const where of ['MY_CLUB', 'DISTRICT']) {
      expect((await request(app).get('/projects').query({ where }).set(galle.auth)).body).toHaveLength(1);
    }
    expect((await request(app).get('/projects').query({ where: 'ALL' }).set(galle.auth)).body).toHaveLength(1);
    await request(app).put(`/projects/${created.body.id}/rsvp`).set(galle.auth).send({ status: 'GOING', answers: { transport: 'OWN', agreeGuidelines: true } }).expect(200);
  });

  it('national team publishes directly, with no districts, and every Volunteer is told once', async () => {
    const colombo = await volunteer('c@example.org', colomboClub.id);
    const galle = await volunteer('g@example.org', galleClub.id);
    const body = { ...fields(new Date(Date.now() + 14 * DAY)), suggestedPoints: 40 };
    for (const who of [westernDD.auth, president]) {
      expect((await request(app).post('/portal/national-projects').set(who).send(body)).status).toBe(403);
    }
    const created = await request(app).post('/portal/national-projects').set(team).send(body).expect(201);
    const id = created.body.id;
    expect(created.body).toMatchObject({ isNational: true, club: null, districts: [], organiser: { kind: 'NATIONAL' } });
    await useEarlierRules(id);
    const published = await request(app).post(`/portal/projects/${id}/submit`).set(team).expect(200);
    expect(published.body).toMatchObject({ status: 'APPROVED', fixedPoints: 40 });
    expect(published.body.history.map((h: { type: string }) => h.type)).toEqual(['CREATED', 'PUBLISHED']);
    expect((await request(app).post(`/portal/projects/${id}/submit`).set(team)).status).toBe(409);
    const told = await prisma.notification.findMany({ where: { type: 'NEW_PROJECT' } });
    expect(told.map((n) => n.userId).sort()).toEqual([colombo.id, galle.id].sort());
    expect(told[0].body).toContain('organised by ZeroPlastic National Movement');
    // The public map names the organiser too.
    const map = await request(app).get('/public/projects').query({ project: id }).expect(200);
    expect(map.body.projects[0].organiser.name).toBe('ZeroPlastic National Movement');
  });

  it('goes live for any future date, and needs every detail', async () => {
    // Less than 7 days: the national team loses marks, the super admin doesn't.
    for (const [who, marks] of [[team, 5], [admin, 0]] as const) {
      const soon = await request(app).post('/portal/national-projects').set(who).send(fields(new Date(Date.now() + 3 * DAY))).expect(201);
      const live = await request(app).post(`/portal/projects/${soon.body.id}/submit`).set(who).expect(200);
      expect(live.body).toMatchObject({ status: 'APPROVED', shortNoticeMarks: marks });
    }
    const empty = await request(app).post('/portal/national-projects').set(admin).send({ title: 'X' }).expect(201);
    expect((await request(app).post(`/portal/projects/${empty.body.id}/submit`).set(admin)).status).toBe(400);
  });

  it('a chapter project by the super admin still waits for its District Director', async () => {
    const p = await request(app).post('/portal/projects').set(admin).send({ clubId: colomboClub.id, ...fields(new Date(Date.now() + 14 * DAY)) }).expect(201);
    expect(p.body.organiser).toEqual({ kind: 'CHAPTER', name: 'Colombo District Club' });
    expect((await request(app).post(`/portal/projects/${p.body.id}/submit`).set(admin).expect(200)).body.status).toBe('PENDING_REVIEW');
    expect(await prisma.notification.count({ where: { portalUserId: westernDD.id, type: 'PROJECT_SUBMITTED' } })).toBe(1);
    await request(app).post(`/portal/projects/${p.body.id}/approve`).set(westernDD.auth).send({}).expect(200);
  });

  it('only the national team approves the final report', async () => {
    const created = await request(app).post('/portal/national-projects').set(admin).send({ districtIds: [western.id], ...fields(new Date(Date.now() + 14 * DAY)) }).expect(201);
    const id = created.body.id;
    await request(app).post(`/portal/projects/${id}/submit`).set(admin).expect(200);
    const v = await volunteer('c@example.org', colomboClub.id);
    const startAt = new Date(Date.now() - 2 * DAY);
    await prisma.project.update({ where: { id }, data: { startAt, fixedPoints: 40 } });
    await prisma.rsvp.create({ data: { projectId: id, userId: v.id, status: 'GOING' } });
    await prisma.attendance.create({
      data: { projectId: id, userId: v.id, checkedInAt: startAt, checkedOutAt: new Date(startAt.getTime() + 3 * 60 * 60 * 1000), checkOutType: 'NORMAL' },
    });
    await prisma.projectReport.create({
      data: { projectId: id, createdById: westernDD.id, status: 'WAITING_FOR_REVIEW', round: 1, submittedAt: new Date(), plasticKg: 10, bags: 2, wasteSentTo: 'Recycler', peopleReached: 5, photoUrls: ['https://media.example.org/p.jpg'], highlights: 'Good day' },
    });
    const dd = await request(app).get(`/portal/projects/${id}/report`).set(westernDD.auth).expect(200);
    expect(dd.body.canReview).toBe(false);
    expect((await request(app).get('/portal/reports').set(westernDD.auth).expect(200)).body.waiting).toEqual([]);
    expect((await request(app).get('/portal/reports').set(team).expect(200)).body.waiting).toHaveLength(1);
    expect((await request(app).post(`/portal/projects/${id}/report/approve`).set(westernDD.auth)).status).toBe(403);
    await request(app).post(`/portal/projects/${id}/report/approve`).set(team).send({ stars: 4, ratings: [] }).expect(200);
    const mine = await request(app).get('/users/me/points').set(v.auth).expect(200);
    expect(JSON.stringify(mine.body)).toContain('ZeroPlastic National Movement');
  });
});
