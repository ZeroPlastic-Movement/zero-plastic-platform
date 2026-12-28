jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import { readFileSync } from 'fs';
import { join } from 'path';
import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';
import { currentTerm } from '../../services/positionService';
import { record } from '../../services/auditService';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

describeDb('Exco, board and blacklist (database)', () => {
  let club: { id: string; districtId: string };
  let president: Auth;
  let coordinator: Auth;
  let director: Auth;
  let otherDirector: Auth;
  let vol: { id: string; auth: Auth };
  let outsider: { id: string };
  let otherId: string;
  const term = currentTerm();

  const portal = async (email: string, roles: object[]) => {
    const u = await prisma.portalUser.create({ data: { email, name: email.split('@')[0], roles: { create: roles as never } } });
    return { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: false })}` } as Auth;
  };
  const volunteer = async (email: string, clubId: string) => {
    const u = await prisma.user.create({ data: { email, phone: `+9477${Math.floor(Math.random() * 1e7)}`, detailsCompletedAt: new Date(), profile: { create: { name: email } } } });
    await prisma.clubMembership.create({ data: { clubId, userId: u.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  };

  beforeEach(async () => {
    await resetDatabase();
    const d = await prisma.district.create({ data: { name: 'Colombo' } });
    const d2 = await prisma.district.create({ data: { name: 'Kandy' } });
    club = await prisma.club.create({ data: { districtId: d.id, type: 'UNIVERSITY', name: 'UoC Club', university: 'UoC' } });
    const other = await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Colombo South' } });
    president = await portal('pres@example.org', [{ scope: 'CLUB', scopeId: club.id, title: 'President', isClubAdmin: true }]);
    coordinator = await portal('coord@example.org', [{ scope: 'CLUB', scopeId: club.id, title: 'Coordinator', isCoordinator: true }]);
    director = await portal('dd@example.org', [{ scope: 'DISTRICT', scopeId: d.id }]);
    otherDirector = await portal('dd2@example.org', [{ scope: 'DISTRICT', scopeId: d2.id }]);
    otherId = other.id;
    vol = await volunteer('a@example.org', club.id);
    outsider = await volunteer('b@example.org', other.id);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('coordinator appoints officials for a term, suspends, reinstates and removes them', async () => {
    const body = { userId: vol.id, term, kind: 'EXCO', title: 'President' };
    expect((await request(app).post(`/portal/clubs/${club.id}/positions`).set(coordinator).send({ ...body, userId: outsider.id })).status).toBe(400);
    expect((await request(app).post(`/portal/clubs/${club.id}/positions`).set(coordinator).send({ ...body, term: term + 3 })).status).toBe(400);
    const p = await request(app).post(`/portal/clubs/${club.id}/positions`).set(coordinator).send(body).expect(201);
    expect((await request(app).post(`/portal/clubs/${club.id}/positions`).set(coordinator).send(body)).status).toBe(409);
    // Next year's board, appointed in advance by the District Director.
    await request(app).post(`/portal/clubs/${club.id}/positions`).set(director).send({ ...body, term: term + 1, kind: 'BOARD', title: 'Director of Events' }).expect(201);

    const list = await request(app).get(`/portal/clubs/${club.id}/positions`).set(president).expect(200);
    expect(list.body).toMatchObject({ term, canManage: false, canAppoint: true });
    expect(list.body.items[0].canRemove).toBe(false);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.terms).toContain(term + 1);

    const mine = await request(app).get('/users/me/positions').set(vol.auth).expect(200);
    expect(mine.body.current).toEqual([expect.objectContaining({ title: 'President', clubName: 'UoC Club', term })]);
    expect(mine.body.history).toHaveLength(1);
    const alerts = (await request(app).get('/notifications').set(vol.auth)).body.items;
    expect(alerts[0].type).toBe('POSITION_UPDATE');

    // Suspend (reason needed), reinstate, then remove: gone for good from the page and the profile, free to appoint again.
    expect((await request(app).post(`/portal/positions/${p.body.id}/status`).set(coordinator).send({ status: 'SUSPENDED' })).status).toBe(400);
    expect((await request(app).post(`/portal/positions/${p.body.id}/status`).set(president).send({ status: 'SUSPENDED', reason: 'x' })).status).toBe(403);
    await request(app).post(`/portal/positions/${p.body.id}/status`).set(coordinator).send({ status: 'SUSPENDED', reason: 'Missed meetings' }).expect(200);
    await request(app).post(`/portal/positions/${p.body.id}/status`).set(coordinator).send({ status: 'ACTIVE' }).expect(200);
    await request(app).post(`/portal/positions/${p.body.id}/status`).set(coordinator).send({ status: 'REMOVED', reason: 'Stepped down' }).expect(200);
    const after = await request(app).get('/users/me/positions').set(vol.auth).expect(200);
    expect(after.body.current).toHaveLength(0);
    expect(after.body.history).toHaveLength(1); // next year's board
    expect((await request(app).get(`/portal/clubs/${club.id}/positions`).set(coordinator)).body.items).toEqual([]);
    expect(await prisma.clubPosition.count({ where: { id: p.body.id } })).toBe(0);
    expect((await request(app).post(`/portal/positions/${p.body.id}/status`).set(coordinator).send({ status: 'REMOVED', reason: 'Again' })).status).toBe(404);
    await request(app).post(`/portal/clubs/${club.id}/positions`).set(coordinator).send(body).expect(201);
  });

  it("a university club's President appoints any title in that club, and only takes back their own appointments", async () => {
    const add = (auth: Auth, body: object, clubId = club.id) => request(app).post(`/portal/clubs/${clubId}/positions`).set(auth).send({ userId: vol.id, term, kind: 'EXCO', ...body });
    const setStatus = (auth: Auth, id: string, status: string) => request(app).post(`/portal/positions/${id}/status`).set(auth).send({ status, reason: 'Testing' });

    const own = await add(president, { title: 'Head of Sustainability' }).expect(201);
    await add(president, { title: 'Director of Research', kind: 'BOARD', term: term + 1 }).expect(201);
    const theirs = await add(coordinator, { title: 'Treasurer' }).expect(201);

    const list = (await request(app).get(`/portal/clubs/${club.id}/positions`).set(president).expect(200)).body;
    expect(list.items.map((i: { title: string; canRemove: boolean }) => [i.title, i.canRemove])).toEqual([['Head of Sustainability', true], ['Treasurer', false]]);

    // Not the coordinator's appointments, no suspending or renaming, and a suspension can't be cleared by removing.
    expect((await setStatus(president, theirs.body.id, 'REMOVED')).status).toBe(403);
    expect((await setStatus(president, own.body.id, 'SUSPENDED')).status).toBe(403);
    expect((await request(app).patch(`/portal/positions/${own.body.id}`).set(president).send({ title: 'X Y' })).status).toBe(403);
    await setStatus(coordinator, own.body.id, 'SUSPENDED').expect(200);
    expect((await setStatus(president, own.body.id, 'REMOVED')).status).toBe(403);
    await setStatus(coordinator, own.body.id, 'ACTIVE').expect(200);
    await setStatus(president, own.body.id, 'REMOVED').expect(200);

    // Co-leaders, other clubs' Presidents and a district club's President reaching over don't appoint here.
    const coLeader = await portal('co@example.org', [{ scope: 'CLUB', scopeId: club.id, title: 'Secretary' }]);
    const districtPresident = await portal('dpres@example.org', [{ scope: 'CLUB', scopeId: otherId, title: 'President', isClubAdmin: true }]);
    expect((await add(coLeader, { title: 'Editor' })).status).toBe(403);
    expect((await add(districtPresident, { title: 'Editor' })).status).toBe(403);
    expect((await add(districtPresident, { title: 'Editor', userId: outsider.id }, otherId)).status).toBe(403);
    expect((await add(president, { title: 'Editor', userId: outsider.id }, otherId)).status).toBe(403);
    // A position is only a title: no portal account is made for the Volunteer.
    expect(await prisma.portalUser.count({ where: { email: 'a@example.org' } })).toBe(0);
  });

  it('clears positions removed earlier only when the audit log has the removal', async () => {
    const make = (title: string) => prisma.clubPosition.create({ data: { clubId: club.id, userId: vol.id, term, kind: 'BOARD', title, status: 'REMOVED', reason: 'Old', appointedById: vol.id } });
    const logged = await make('Logged');
    const leftClub = await make('Left the club');
    await record({
      actor: { type: 'SYSTEM', name: 'Test' }, action: 'POST /portal/positions/:positionId/status', method: 'POST', url: '', statusCode: 200,
      targetType: 'position', targetId: logged.id, changes: { status: { from: 'ACTIVE', to: 'REMOVED' } },
    });
    const sql = readFileSync(join(__dirname, '../../../prisma/migrations/20261228190000_removed_positions_deleted/migration.sql'), 'utf8');
    await prisma.$executeRawUnsafe(sql);
    expect((await prisma.clubPosition.findMany({ select: { id: true } })).map((x) => x.id)).toEqual([leftClub.id]);
    // Still history on the profile, but not on the chapter's page.
    expect((await request(app).get(`/portal/clubs/${club.id}/positions`).set(coordinator)).body.items).toEqual([]);
    expect((await request(app).get('/users/me/positions').set(vol.auth)).body.history).toHaveLength(1);
  });

  it('District Director blacklists: leaves chapter and positions, RSVPs cancelled, signed out; only DD+ lifts', async () => {
    await request(app).post(`/portal/clubs/${club.id}/positions`).set(coordinator).send({ userId: vol.id, term, kind: 'EXCO', title: 'Treasurer' }).expect(201);
    const p = await prisma.project.create({
      data: { clubId: club.id, title: 'Beach', status: 'APPROVED', startAt: new Date(Date.now() + 3 * DAY), durationMinutes: 120, format: 'IN_PERSON', createdById: (await prisma.portalUser.findFirstOrThrow()).id },
    });
    await prisma.rsvp.create({ data: { projectId: p.id, userId: vol.id, status: 'GOING' } });
    await prisma.refreshToken.create({ data: { userId: vol.id, tokenHash: 'x', expiresAt: new Date(Date.now() + DAY) } as never });

    expect((await request(app).post(`/portal/volunteers/${vol.id}/blacklist`).set(coordinator).send({ reason: 'Misconduct' })).status).toBe(403);
    expect((await request(app).post(`/portal/volunteers/${vol.id}/blacklist`).set(otherDirector).send({ reason: 'Misconduct' })).status).toBe(403);
    await request(app).post(`/portal/volunteers/${vol.id}/blacklist`).set(director).send({ reason: 'Misconduct' }).expect(204);

    const u = await prisma.user.findUniqueOrThrow({ where: { id: vol.id } });
    expect(u.status).toBe('BANNED');
    expect(await prisma.clubMembership.count({ where: { userId: vol.id, status: 'ACTIVE' } })).toBe(0);
    expect(await prisma.clubPosition.count({ where: { userId: vol.id, status: 'ACTIVE' } })).toBe(0);
    expect(await prisma.rsvp.count({ where: { userId: vol.id } })).toBe(0);
    expect(await prisma.refreshToken.count({ where: { userId: vol.id } })).toBe(0);
    // Can't rejoin a club.
    expect((await request(app).post(`/clubs/${otherId}/join`).set(vol.auth).send({})).status).toBe(403);

    const list = await request(app).get('/portal/blacklist').set(director).expect(200);
    expect(list.body).toEqual([expect.objectContaining({ userId: vol.id, reason: 'Misconduct', districtName: 'Colombo' })]);
    expect((await request(app).get('/portal/blacklist').set(president)).status).toBe(403);
    expect((await request(app).get('/portal/blacklist').set(otherDirector)).body).toHaveLength(0);

    expect((await request(app).post(`/portal/volunteers/${vol.id}/unblacklist`).set(otherDirector)).status).toBe(403);
    await request(app).post(`/portal/volunteers/${vol.id}/unblacklist`).set(director).expect(204);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: vol.id } })).status).toBe('ACTIVE');
  });
});
