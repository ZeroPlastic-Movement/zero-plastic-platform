jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { hashPassword } from '../../utils/password';
import { describeDb, resetDatabase } from './helpers';
import { currentTerm } from '../../services/positionService';
import * as audit from '../../services/auditService';

type Auth = Record<string, string>;

describeDb('Audit log (database)', () => {
  let club: { id: string };
  let coordinator: { id: string; auth: Auth };
  let president: { id: string; auth: Auth };
  let admin: { id: string; auth: Auth };
  let vol: { id: string; auth: Auth };

  const portal = async (email: string, roles: object[], isSuperAdmin = false) => {
    const u = await prisma.portalUser.create({
      data: { email, name: email.split('@')[0], isSuperAdmin, passwordHash: await hashPassword('Correct-horse-1'), roles: { create: roles as never } },
    });
    return { id: u.id, auth: { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: isSuperAdmin })}` } as Auth };
  };
  const entriesBy = (actorId: string) => prisma.auditLog.findMany({ where: { actorId }, orderBy: { id: 'asc' } });

  beforeEach(async () => {
    await resetDatabase();
    const d = await prisma.district.create({ data: { name: 'Colombo' } });
    club = await prisma.club.create({ data: { districtId: d.id, type: 'UNIVERSITY', name: 'UoC Club', university: 'UoC' } });
    coordinator = await portal('coord@example.org', [{ scope: 'CLUB', scopeId: club.id, title: 'Coordinator', isCoordinator: true }]);
    president = await portal('pres@example.org', [{ scope: 'CLUB', scopeId: club.id, title: 'President', isClubAdmin: true }]);
    admin = await portal('founder@example.org', [], true);
    const u = await prisma.user.create({ data: { email: 'v@example.org', detailsCompletedAt: new Date(), profile: { create: { name: 'Amali Perera' } } } });
    await prisma.clubMembership.create({ data: { clubId: club.id, userId: u.id, status: 'ACTIVE', joinedAt: new Date() } });
    vol = { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('records who appointed and changed a position, with the chapter and what changed', async () => {
    const term = currentTerm();
    const p = await request(app)
      .post(`/portal/clubs/${club.id}/positions`)
      .set(coordinator.auth)
      .send({ userId: vol.id, term, kind: 'EXCO', title: 'Secretary' })
      .expect(201);
    await request(app).post(`/portal/positions/${p.body.id}/status`).set(coordinator.auth).send({ status: 'SUSPENDED', reason: 'Missed meetings' }).expect(200);

    const [appointed, suspended] = await entriesBy(coordinator.id);
    expect(appointed).toMatchObject({
      actorType: 'PORTAL',
      actorName: 'coord',
      actorEmail: 'coord@example.org',
      actorRoles: 'Coordinator (UoC Club)',
      action: 'POST /portal/clubs/:clubId/positions',
      label: 'Appointed an Exco or board position',
      targetType: 'position',
      targetId: p.body.id,
      targetLabel: 'Amali Perera · Secretary',
      clubId: club.id,
      clubName: 'UoC Club',
      statusCode: 201,
    });
    expect(appointed.changes).toMatchObject({ title: { from: null, to: 'Secretary' } });
    expect(suspended.label).toBe('Suspended or removed an Exco or board position');
    expect(suspended.changes).toMatchObject({ status: { from: 'ACTIVE', to: 'SUSPENDED' } });
    expect(suspended.details).toEqual({ status: 'SUSPENDED', reason: 'Missed meetings' });
    expect(suspended.prevHash).toBe(appointed.hash);
  });

  it('records manual points and the Volunteer app, but not refused requests', async () => {
    await request(app).post(`/portal/clubs/${club.id}/bonus-points`).set(coordinator.auth).send({ userId: vol.id, points: 40, reason: 'Beach cleanup lead', projectName: 'Beach cleanup', projectDate: '2026-12-01' }).expect(201);
    // A President can't add manual points: refused, so not recorded as an action.
    expect((await request(app).post(`/portal/clubs/${club.id}/bonus-points`).set(president.auth).send({ userId: vol.id, points: 40, reason: 'x y z', projectName: 'Beach cleanup', projectDate: '2026-12-01' })).status).toBe(403);

    const [bonus] = await entriesBy(coordinator.id);
    expect(bonus).toMatchObject({ label: 'Added manual points', targetType: 'bonusPoints', targetLabel: 'Amali Perera', clubName: 'UoC Club' });
    expect(bonus.details).toMatchObject({ points: 40, reason: 'Beach cleanup lead', projectName: 'Beach cleanup', projectDate: '2026-12-01T00:00:00.000Z' });
    expect(await entriesBy(president.id)).toHaveLength(0);

    await request(app).patch('/users/me').set(vol.auth).send({ bio: 'Hello' });
    const mine = await entriesBy(vol.id);
    expect(mine.every((e) => e.actorType === 'VOLUNTEER' && e.actorName === 'Amali Perera')).toBe(true);
  });

  it('records portal sign-ins, failed ones too, without the password', async () => {
    await request(app).post('/portal/auth/login').send({ email: 'pres@example.org', password: 'wrong-password-1' }).expect(401);
    await request(app).post('/portal/auth/login').send({ email: 'pres@example.org', password: 'Correct-horse-1' }).expect(200);
    const failed = await prisma.auditLog.findFirst({ where: { action: 'POST /portal/auth/login#failed', actorEmail: 'pres@example.org' }, orderBy: { id: 'desc' } });
    expect(failed).toMatchObject({ actorType: 'PUBLIC', label: 'Failed portal sign-in', statusCode: 401 });
    expect(failed!.details).toEqual({ email: 'pres@example.org', password: '[hidden]' });
    const ok = await entriesBy(president.id);
    expect(ok[ok.length - 1]).toMatchObject({ label: 'Signed in to the portal', actorRoles: 'President (UoC Club)' });
  });

  it('cannot be changed or deleted', async () => {
    await request(app).post(`/portal/clubs/${club.id}/bonus-points`).set(coordinator.auth).send({ userId: vol.id, points: 5, reason: 'Helped', projectName: 'Beach cleanup', projectDate: '2026-12-01' }).expect(201);
    const [row] = await entriesBy(coordinator.id);
    await expect(prisma.auditLog.update({ where: { id: row.id }, data: { actorName: 'someone else' } })).rejects.toThrow(/permanent/);
    await expect(prisma.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/permanent/);
    await expect(prisma.$executeRawUnsafe('TRUNCATE TABLE "audit_logs"')).rejects.toThrow(/permanent/);
    // An edit made some other way would not match its hash.
    expect(audit.hashOf({ ...row, actorName: 'someone else' })).not.toBe(row.hash);
    expect(audit.hashOf(row)).toBe(row.hash);
  });

  it('super admin only: lists, filters, exports and checks the chain', async () => {
    await request(app).post(`/portal/clubs/${club.id}/bonus-points`).set(coordinator.auth).send({ userId: vol.id, points: 5, reason: 'Helped', projectName: 'Beach cleanup', projectDate: '2026-12-01' }).expect(201);
    expect((await request(app).get('/portal/admin/audit').set(coordinator.auth)).status).toBe(403);

    const list = await request(app).get(`/portal/admin/audit?actorId=${coordinator.id}`).set(admin.auth).expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ label: 'Added manual points', actorName: 'coord' });
    expect(typeof list.body.items[0].id).toBe('string');

    const search = await request(app).get('/portal/admin/audit?q=amali&limit=1').set(admin.auth).expect(200);
    expect(search.body.items[0].targetLabel).toContain('Amali');

    const filters = await request(app).get('/portal/admin/audit/filters').set(admin.auth).expect(200);
    expect(filters.body.actions).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'Added manual points' })]));
    expect(filters.body.actors).toEqual(expect.arrayContaining([expect.objectContaining({ actorId: coordinator.id })]));

    const csv = await request(app).get(`/portal/admin/audit/export?clubId=${club.id}`).set(admin.auth).expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.text).toContain('Added manual points');
    const downloaded = await entriesBy(admin.id);
    expect(downloaded[downloaded.length - 1].label).toBe('Downloaded the audit log');

    const check = await request(app).get('/portal/admin/audit/verify').set(admin.auth).expect(200);
    expect(check.body).toMatchObject({ ok: true, brokenAt: null });
    expect(check.body.checked).toBeGreaterThan(0);
  });
});
