jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

describeDb('Project committee and manual points (database)', () => {
  let club: { id: string; districtId: string };
  let projectId: string;
  let president: Auth;
  let coordinator: Auth;
  let director: Auth;
  let directorId: string;
  let vol: { id: string; auth: Auth };
  let outsider: { id: string };

  const portal = async (email: string, roles: object[]) => {
    const u = await prisma.portalUser.create({ data: { email, name: email.split('@')[0], roles: { create: roles as never } } });
    return { id: u.id, auth: { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: false })}` } as Auth };
  };
  const volunteer = async (email: string, clubId: string, phone: string) => {
    const u = await prisma.user.create({ data: { email, phone, detailsCompletedAt: new Date(), profile: { create: { name: email } } } });
    await prisma.clubMembership.create({ data: { clubId, userId: u.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  };

  beforeEach(async () => {
    await resetDatabase();
    const d = await prisma.district.create({ data: { name: 'Colombo' } });
    club = await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Colombo North' } });
    const other = await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Colombo South' } });
    const pres = await portal('pres@example.org', [{ scope: 'CLUB', scopeId: club.id, title: 'President', isClubAdmin: true }]);
    president = pres.auth;
    coordinator = (await portal('coord@example.org', [{ scope: 'CLUB', scopeId: club.id, title: 'Coordinator', isCoordinator: true }])).auth;
    const dd = await portal('dd@example.org', [{ scope: 'DISTRICT', scopeId: d.id }]);
    director = dd.auth;
    directorId = dd.id;
    vol = await volunteer('a@example.org', club.id, '+94771111111');
    outsider = await volunteer('b@example.org', other.id, '+94772222222');
    const p = await prisma.project.create({
      data: { clubId: club.id, title: 'Webinar', status: 'APPROVED', startAt: new Date(Date.now() + 3 * DAY), durationMinutes: 90, format: 'ONLINE', createdById: pres.id },
    });
    projectId = p.id;
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('leaders set the organizing committee; it shows on the project and the Volunteer record', async () => {
    expect((await request(app).post(`/portal/projects/${projectId}/committee`).set(president).send({ userId: outsider.id, title: 'Project head' })).status).toBe(400);
    const head = await request(app).post(`/portal/projects/${projectId}/committee`).set(president).send({ userId: vol.id, title: 'Project head' }).expect(201);
    expect(head.body).toMatchObject({ title: 'Project head', contactPhone: '+94771111111' });
    const upd = await request(app).patch(`/portal/committee/${head.body.id}`).set(president).send({ contactPhone: '+94 77 333 3333' }).expect(200);
    expect(upd.body.contactPhone).toBe('+94 77 333 3333');

    const portalProject = await request(app).get(`/portal/projects/${projectId}`).set(president).expect(200);
    expect(portalProject.body.committee).toEqual([expect.objectContaining({ title: 'Project head', name: 'a@example.org' })]);
    const appProject = await request(app).get(`/projects/${projectId}`).set(vol.auth).expect(200);
    expect(appProject.body.committee).toHaveLength(1);

    const mine = await request(app).get('/users/me/positions').set(vol.auth).expect(200);
    expect(mine.body.projects).toEqual([expect.objectContaining({ title: 'Project head', projectTitle: 'Webinar' })]);

    await request(app).delete(`/portal/committee/${head.body.id}`).set(president).expect(204);
    expect((await request(app).get('/users/me/positions').set(vol.auth)).body.projects).toHaveLength(0);
  });

  it('manual points: coordinator+ only; over 100 waits for the District Director', async () => {
    const award = (who: Auth, points: number) =>
      request(app).post(`/portal/clubs/${club.id}/bonus-points`).set(who).send({ userId: vol.id, points, reason: 'Designed the webinar posters', projectId });
    expect((await award(president, 20)).status).toBe(403);
    expect((await request(app).post(`/portal/clubs/${club.id}/bonus-points`).set(coordinator).send({ userId: outsider.id, points: 5, reason: 'x x x', projectName: 'Beach cleanup', projectDate: '2026-12-01' })).status).toBe(400);

    const small = await award(coordinator, 40).expect(201);
    expect(small.body.status).toBe('ADDED');
    let pts = (await request(app).get('/users/me/points').set(vol.auth)).body;
    expect(pts).toMatchObject({ points: 40, pendingPoints: 0, projects: 0 });

    const big = await award(coordinator, 500).expect(201);
    expect(big.body.status).toBe('WAITING_APPROVAL');
    pts = (await request(app).get('/users/me/points').set(vol.auth)).body;
    expect(pts).toMatchObject({ points: 40, pendingPoints: 500 });
    const ddAlerts = await prisma.notification.findMany({ where: { portalUserId: directorId, type: 'BONUS_APPROVAL' } });
    expect(ddAlerts).toHaveLength(1);

    const list = await request(app).get('/portal/bonus-approvals').set(director).expect(200);
    expect(list.body.waiting).toEqual([expect.objectContaining({ id: big.body.id, points: 500 })]);
    expect((await request(app).get('/portal/bonus-approvals').set(coordinator)).status).toBe(403);
    expect((await request(app).post(`/portal/bonus-points/${big.body.id}/approve`).set(coordinator)).status).toBe(403);

    await request(app).post(`/portal/bonus-points/${big.body.id}/approve`).set(director).expect(204);
    pts = (await request(app).get('/users/me/points').set(vol.auth)).body;
    expect(pts.points).toBe(540);
    expect(pts.certificate.unlocked).toBe(true);
    expect((await request(app).post(`/portal/bonus-points/${big.body.id}/approve`).set(director)).status).toBe(409);

    // Reject path, and the District Director's own big award is added at once.
    const another = await award(coordinator, 150).expect(201);
    await request(app).post(`/portal/bonus-points/${another.body.id}/reject`).set(director).send({ reason: 'Too many' }).expect(204);
    expect((await award(director, 200).expect(201)).body.status).toBe('ADDED');
    pts = (await request(app).get('/users/me/points').set(vol.auth)).body;
    expect(pts).toMatchObject({ points: 740, pendingPoints: 0 });
  });

  it('only the super admin deletes manual points, and the totals and certificate follow', async () => {
    const root = await prisma.portalUser.create({ data: { email: 'root@example.org', name: 'Root', isSuperAdmin: true } });
    const superAdmin: Auth = { Authorization: `Bearer ${signPortalAccessToken({ sub: root.id, superAdmin: true })}` };
    await prisma.bonusPoints.deleteMany({ where: { userId: vol.id } });
    const award = async (who: Auth, points: number) =>
      (await request(app).post(`/portal/clubs/${club.id}/bonus-points`).set(who).send({ userId: vol.id, points, reason: 'Designed the posters', projectId }).expect(201)).body.id as string;
    const del = (who: Auth, id: string, reason: string | undefined = 'Added twice by mistake') =>
      request(app).post(`/portal/bonus-points/${id}/delete`).set(who).send({ reason });
    const points = async () => (await request(app).get('/users/me/points').set(vol.auth).expect(200)).body;

    const keep = await award(director, 450);
    const wrong = await award(director, 60);
    expect(await points()).toMatchObject({ points: 510, certificate: { unlocked: true } });

    for (const who of [president, coordinator, director]) expect((await del(who, wrong)).status).toBe(403);
    expect((await del(superAdmin, wrong, '')).status).toBe(400);
    expect((await points()).points).toBe(510);

    await del(superAdmin, wrong).expect(204);
    const after = await points();
    expect(after).toMatchObject({ points: 450, certificate: { unlocked: false, withdrawn: true } });
    expect(after.history.flatMap((m: { items: { id: string }[] }) => m.items.map((i) => i.id))).toEqual([keep]);
    expect((await del(superAdmin, wrong)).status).toBe(409);
    expect(await prisma.bonusPoints.findUnique({ where: { id: wrong } })).toMatchObject({ status: 'DELETED', deletedById: root.id, deleteReason: 'Added twice by mistake' });
    expect(await prisma.notification.count({ where: { userId: vol.id, title: '60 extra points removed' } })).toBe(1);

    // Points still waiting for the District Director can go too, and can't be approved afterwards.
    const waiting = await award(coordinator, 300);
    await del(superAdmin, waiting).expect(204);
    expect(await points()).toMatchObject({ points: 450, pendingPoints: 0 });
    expect((await request(app).post(`/portal/bonus-points/${waiting}/approve`).set(director)).status).toBe(409);

    // Deleted while its project is suspended: lifting the suspension doesn't bring it back.
    await request(app).post(`/portal/projects/${projectId}/suspend`).set(director).send({ reason: 'Checking the records' }).expect(200);
    await del(superAdmin, keep).expect(204);
    await request(app).post(`/portal/projects/${projectId}/lift-suspension`).set(director).send({ reason: 'Records are all fine' }).expect(200);
    expect((await points()).points).toBe(0);
  });
});
