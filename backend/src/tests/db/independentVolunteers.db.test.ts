jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { settleWithoutClub } from '../../services/independentService';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

describeDb('Independent Volunteers in the portal (database)', () => {
  let colombo: string;
  let club: string;
  let adminId: string;
  let admin: Auth;
  let national: Auth;
  let director: Auth;

  const staff = async (name: string, roles: Array<{ scope: 'NATIONAL' | 'DISTRICT' | 'CLUB'; scopeId?: string }>, isSuperAdmin = false) => {
    const u = await prisma.portalUser.create({ data: { email: `${name}@example.org`, name, isSuperAdmin, roles: { create: roles } } });
    return { id: u.id, auth: { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: isSuperAdmin })}` } as Auth };
  };
  const volunteer = async (name: string, profile: object = {}) => {
    const u = await prisma.user.create({
      data: { email: `${name}@example.org`, detailsCompletedAt: new Date(), profile: { create: { name, volunteerType: 'PROFESSIONAL', birthday: new Date('1990-01-01'), ...profile } } },
    });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  };
  const independent = (name: string) => volunteer(name, { independentAt: new Date() });
  const state = async (auth: Auth) => (await request(app).get('/clubs/me/state').set(auth).expect(200)).body.state;
  const page = async (id: string, auth = national) => (await request(app).get(`/portal/volunteers/${id}`).set(auth).expect(200)).body;
  const act = (id: string, action: string, body: object = {}, auth = national) => request(app).post(`/portal/volunteers/${id}/${action}`).set(auth).send(body);
  const list = async (status: string) =>
    (await request(app).get(`/portal/volunteers?status=${status}`).set(national).expect(200)).body.items.map((v: { name: string }) => v.name).sort();
  const alerts = async (userId: string) => (await prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })).map((n) => n.title);
  const project = (title: string) =>
    prisma.project.create({ data: { clubId: club, title, status: 'APPROVED', startAt: new Date(Date.now() + 10 * DAY), durationMinutes: 120, format: 'IN_PERSON', createdById: adminId } });
  const going = (auth: Auth, projectId: string) =>
    request(app).put(`/projects/${projectId}/rsvp`).set(auth).send({ status: 'GOING', answers: { transport: 'OWN', agreeGuidelines: true } });

  beforeEach(async () => {
    await resetDatabase();
    colombo = (await prisma.district.create({ data: { name: 'Colombo' } })).id;
    club = (await prisma.club.create({ data: { districtId: colombo, type: 'DISTRICT', name: 'Colombo District Club' } })).id;
    const a = await staff('admin', [], true);
    adminId = a.id;
    admin = a.auth;
    national = (await staff('national', [{ scope: 'NATIONAL' }])).auth;
    director = (await staff('dd', [{ scope: 'DISTRICT', scopeId: colombo }])).auth;
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('shows a full profile to the head office only', async () => {
    const v = await independent('indy');
    await request(app).post(`/portal/volunteers/${v.id}/bonus-points`).set(national).send({ userId: v.id, points: 600, reason: 'Design work', projectName: 'Posters', projectDate: '2026-12-01' }).expect(201);
    expect(await page(v.id)).toMatchObject({ name: 'indy', status: 'ACTIVE', noClub: 'INDEPENDENT', lastClub: null, blacklisted: false });
    expect((await request(app).get(`/portal/volunteers/${v.id}/points`).set(national).expect(200)).body.history[0].items[0]).toMatchObject({ kind: 'BONUS', points: 600, addedBy: 'national' });
    expect((await request(app).get(`/portal/volunteers/${v.id}/gems`).set(national).expect(200)).body).toMatchObject({ waiting: 0, claims: [] });
    expect((await request(app).get(`/portal/volunteers/${v.id}/certificate`).set(national).expect(200)).headers['content-type']).toContain('pdf');
    expect((await request(app).put(`/portal/volunteers/${v.id}/feed`).set(national).send({ show: false, reason: 'Asked us to' }).expect(200)).body.shows).toBe(false);

    for (const path of ['', '/points', '/gems', '/certificate']) await request(app).get(`/portal/volunteers/${v.id}${path}`).set(director).expect(403);
    for (const action of ['suspend', 'activate', 'independent']) await act(v.id, action, {}, director).expect(403);
    await act(v.id, 'place', { toClubId: club }, director).expect(403);
    await request(app).get('/portal/volunteers/without-club/summary').set(director).expect(403);
  });

  it('never opens someone who is in a club', async () => {
    const v = await volunteer('member');
    await prisma.clubMembership.create({ data: { clubId: club, userId: v.id, status: 'ACTIVE' } });
    expect((await request(app).get(`/portal/volunteers/${v.id}`).set(national).expect(404)).body.error.message).toContain('Colombo District Club');
    await act(v.id, 'suspend').expect(404);
    await act(v.id, 'place', { toClubId: club }).expect(404);
  });

  it('suspends and activates: the app shows it, and nothing can be joined or claimed meanwhile', async () => {
    const v = await independent('indy');
    const p = await project('Beach');
    await act(v.id, 'suspend', { reason: 'Fake photos' }).expect(204);
    await act(v.id, 'suspend').expect(409);
    expect(await page(v.id)).toMatchObject({ status: 'SUSPENDED', reason: 'Fake photos' });
    expect(await list('NO_CLUB_SUSPENDED')).toEqual(['indy']);
    expect(await list('INDEPENDENT')).toEqual([]);
    expect(await state(v.auth)).toBe('SUSPENDED');
    await going(v.auth, p.id).expect(403);
    const claim = { title: 'Helped', description: 'Helped a neighbour', happenedOn: '2026-12-01', photoUrls: ['https://example.org/a.jpg'] };
    await request(app).post('/gems/claims').set(v.auth).send(claim).expect(403);
    // Can't get out of it by picking a club or independent again.
    await request(app).post(`/clubs/${club}/join`).set(v.auth).send({}).expect(403);
    await request(app).post('/clubs/me/independent').set(v.auth).expect(403);

    await act(v.id, 'activate').expect(204);
    await act(v.id, 'activate').expect(409);
    expect(await state(v.auth)).toBe('INDEPENDENT');
    await going(v.auth, p.id).expect(200);
    expect(await alerts(v.id)).toEqual(expect.arrayContaining(['Your account is suspended', 'Your account is active again']));
  });

  it('places someone in a club with their marks and RSVPs, and a suspension goes with them', async () => {
    const v = await independent('indy');
    const p = await project('Beach');
    await going(v.auth, p.id).expect(200);
    const placed = (await act(v.id, 'place', { toClubId: club }).expect(200)).body;
    expect((await request(app).get(`/portal/clubs/${club}/volunteers/${placed.membershipId}`).set(director).expect(200)).body).toMatchObject({ name: 'indy', status: 'ACTIVE' });
    expect(await state(v.auth)).toBe('ACTIVE');
    expect(await prisma.rsvp.count({ where: { userId: v.id, status: 'GOING' } })).toBe(1);
    expect(await list('NO_CLUB')).toEqual([]);

    const s = await independent('paused');
    await act(s.id, 'suspend', { reason: 'Fake photos' }).expect(204);
    await act(s.id, 'place', { toClubId: club }).expect(200);
    expect(await prisma.clubMembership.findFirstOrThrow({ where: { userId: s.id } })).toMatchObject({ status: 'SUSPENDED', reason: 'Fake photos' });
    expect(await prisma.profile.findUniqueOrThrow({ where: { userId: s.id } })).toMatchObject({ independentAt: null, noClubSuspendedAt: null });

    // Not an adult in a school club, and not in a closed one.
    const school = (await prisma.club.create({ data: { districtId: colombo, type: 'SCHOOL', name: 'Royal College' } })).id;
    const adult = await independent('adult');
    await act(adult.id, 'place', { toClubId: school }).expect(400);
    await prisma.club.update({ where: { id: club }, data: { status: 'DEACTIVATED' } });
    await act(adult.id, 'place', { toClubId: club }).expect(400);
  });

  it('a blacklisted Volunteer keeps a page, so the blacklist can be lifted', async () => {
    const v = await independent('indy');
    await act(v.id, 'blacklist', { reason: 'Fake account' }).expect(204);
    expect(await page(v.id)).toMatchObject({ blacklisted: true, blacklistReason: 'Fake account' });
    expect(await list('NO_CLUB')).toEqual([]);
    await act(v.id, 'suspend').expect(409);
    await act(v.id, 'place', { toClubId: club }).expect(409);
    await act(v.id, 'unblacklist').expect(204);
    expect(await page(v.id)).toMatchObject({ blacklisted: false, status: 'ACTIVE' });
  });

  it('after a day without choosing, someone becomes independent; those a club turned down wait for the head office', async () => {
    const choosing = await volunteer('choosing');
    const removed = await volunteer('removed');
    const asked = await volunteer('asked');
    const member = await volunteer('member');
    const unfinished = await volunteer('unfinished');
    await prisma.user.update({ where: { id: unfinished.id }, data: { detailsCompletedAt: null } });
    const membership = (userId: string, status: 'REMOVED' | 'PENDING' | 'ACTIVE') => prisma.clubMembership.create({ data: { clubId: club, userId, status, reason: status === 'REMOVED' ? 'Rude' : null } });
    await membership(removed.id, 'REMOVED');
    await membership(asked.id, 'PENDING');
    await membership(member.id, 'ACTIVE');

    expect(await settleWithoutClub(new Date(Date.now() + DAY / 2))).toBe(0);
    expect(await state(choosing.auth)).toBe('NONE');
    const later = new Date(Date.now() + DAY + 60_000);
    expect(await settleWithoutClub(later)).toBe(1);
    expect(await settleWithoutClub(new Date(later.getTime() + 60_000))).toBe(0);
    expect(await state(choosing.auth)).toBe('INDEPENDENT');
    expect(await alerts(choosing.id)).toEqual(['You’re an independent Volunteer']);
    expect(await state(removed.auth)).toBe('REMOVED');
    expect(await state(asked.auth)).toBe('PENDING');

    expect(await list('STILL_CHOOSING')).toEqual(['asked', 'removed']);
    expect(await page(removed.id)).toMatchObject({ status: null, noClub: null, lastClub: { name: 'Colombo District Club', status: 'REMOVED', reason: 'Rude' } });
    await act(removed.id, 'suspend').expect(409);
    await act(removed.id, 'independent').expect(204);
    await act(removed.id, 'independent').expect(409);
    expect(await state(removed.auth)).toBe('INDEPENDENT');
    await act(asked.id, 'independent').expect(204);
    expect(await state(asked.auth)).toBe('INDEPENDENT');
  });

  it('keeps club and pending club lists free of them, and counts them on their own', async () => {
    await independent('indy');
    await volunteer('member').then((m) => prisma.clubMembership.create({ data: { clubId: club, userId: m.id, status: 'ACTIVE' } }));
    for (const qs of ['', '?clubs=pending']) {
      expect((await request(app).get(`/portal/volunteers${qs}`).set(national).expect(200)).body.items.map((v: { name: string }) => v.name)).toEqual(['member']);
    }
    expect((await request(app).get('/portal/volunteers/without-club/summary').set(national).expect(200)).body).toEqual({ total: 1, waitingForSchool: 0, suspended: 0, gemClaims: 0 });
  });

  describe('messages', () => {
    const base = '/portal/volunteers/without-club/messages';
    const send = (body: object, auth = national) => request(app).post(base).set(auth).send({ title: 'Hello', body: 'News', audience: 'ALL', push: true, ...body });

    it('go to everyone without a club who takes part, and to nobody else', async () => {
      const indy = await independent('indy');
      const other = await independent('other');
      const paused = await independent('paused');
      await act(paused.id, 'suspend').expect(204);
      const member = await volunteer('member');
      await prisma.clubMembership.create({ data: { clubId: club, userId: member.id, status: 'ACTIVE' } });
      const p = await project('Beach');
      await going(indy.auth, p.id).expect(200);
      await going(member.auth, p.id).expect(200);

      const reach = async (qs: string) => (await request(app).get(`${base}/audience?${qs}`).set(national).expect(200)).body.recipients;
      expect(await reach('audience=ALL')).toBe(2);
      expect(await reach(`audience=GOING&projectId=${p.id}`)).toBe(1);

      const all = (await send({}).expect(201)).body;
      expect(all).toMatchObject({ club: null, status: 'SENT', recipients: 2 });
      expect((await send({ title: 'Bring gloves', audience: 'GOING', projectId: p.id }).expect(201)).body.recipients).toBe(1);
      expect(await alerts(indy.id)).toEqual(expect.arrayContaining(['Hello', 'Bring gloves']));
      expect(await alerts(other.id)).toEqual(['Hello']);
      expect(await alerts(paused.id)).not.toContain('Hello');
      expect(await alerts(member.id)).not.toContain('Hello');
      // Opens in the app, also in the versions already in the stores.
      expect((await request(app).get(`/notifications/messages/${all.id}`).set(indy.auth).expect(200)).body).toMatchObject({ title: 'Hello', club: { id: null, name: expect.any(String) } });
      await request(app).get(`/notifications/messages/${all.id}`).set(member.auth).expect(404);

      // In their own list, not among the messages to every Volunteer.
      expect((await request(app).get(base).set(admin).expect(200)).body.items).toHaveLength(2);
      expect((await request(app).get('/portal/admin/messages').set(admin).expect(200)).body.items).toEqual([]);
    });

    it('are for the head office only', async () => {
      await send({}, director).expect(403);
      await request(app).get(base).set(director).expect(403);
      await request(app).get(`${base}/audience?audience=ALL`).set(director).expect(403);
    });
  });
});
