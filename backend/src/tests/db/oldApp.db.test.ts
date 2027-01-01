jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const TYPE = 'application/vnd.zp-old-app';

const oldUser = (id: number, first: string, last: string, email: string, mobile: string, createdAt = '2023-07-01 04:00:00') => ({ id, firstName: first, lastName: last, email, mobile, countryCode: '+94', organisation: 'University of Ruhuna', district: 'Galle', createdAt });
const oldProject = (id: number, name: string, day: string) => ({ id, name, marks: 100, startAt: `${day} 09:00:00`, endAt: `${day} 11:00:00`, place: 'Galle' });

const FILLERS = [101, 102, 103];
function dump() {
  return {
    users: [
      oldUser(1, 'Amaya', 'Perera', 'amaya@example.org', '771234567'),
      oldUser(2, 'Nimal', 'Silva', 'nimal@gamil.com', '772222222'),
      oldUser(3, 'Amaya', 'Perera', 'amaya.old@example.org', '771234567', '2023-06-01 04:00:00'),
      oldUser(4, 'Someone', 'Else', 'shared@example.org', '773333333'),
      // Fill the projects up to the 4 people they need.
      ...FILLERS.map((id) => oldUser(id, 'Filler', `Person${id}`, `filler${id}@example.org`, `77500000${id - 100}`)),
    ],
    projects: [oldProject(10, 'Beach clean-up', '2023-08-01'), oldProject(11, 'Pen bin', '2024-03-01'), oldProject(12, 'River day', '2024-05-01'), oldProject(13, 'Test event', '2022-01-01'), oldProject(14, 'Test walk', '2024-06-01')],
    attendance: [
      { projectId: 10, userId: 1, state: 2, marks: 100, inAt: '2023-08-01 09:00:00', outAt: '2023-08-01 11:00:00' },
      { projectId: 11, userId: 1, state: 1, marks: null, inAt: '2024-03-01 09:00:00', outAt: null },
      { projectId: 10, userId: 3, state: 2, marks: 50, inAt: '2023-08-01 09:00:00', outAt: '2023-08-01 10:00:00' },
      { projectId: 12, userId: 2, state: 2, marks: 100, inAt: '2024-05-01 09:00:00', outAt: '2024-05-01 11:00:00' },
    ],
    handMarks: [
      { projectId: 12, userId: 1, marks: 400, note: 'Total of projects' },
      { projectId: 13, userId: 1, marks: 1000, note: 'Lead' },
      { projectId: 14, userId: 1, marks: 50, note: null },
      ...[10, 11, 12].flatMap((projectId) => FILLERS.map((userId) => ({ projectId, userId, marks: 0, note: null }))),
    ] as Array<Record<string, unknown>>,
  };
}

describeDb('Old app history (database)', () => {
  let club: { id: string };
  let other: { id: string };
  let admin: Auth, coordinator: Auth, president: Auth, otherCoordinator: Auth, director: Auth;

  async function portal(email: string, data: object) {
    const u = await prisma.portalUser.create({ data: { email, name: email.split('@')[0], ...data } });
    return { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: false })}` } as Auth;
  }
  async function volunteer(email: string, name: string, phone: string, clubId = club.id) {
    const user = await prisma.user.create({ data: { email, phone, detailsCompletedAt: new Date(), profile: { create: { name } } } });
    const m = await prisma.clubMembership.create({ data: { clubId, userId: user.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: user.id, membershipId: m.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, roles: [] })}` } as Auth };
  }
  const load = (auth: Auth, save: boolean, body: unknown = dump()) =>
    request(app).post(`/portal/admin/old-app/import?save=${save}`).set(auth).set('Content-Type', TYPE).send(JSON.stringify(body));
  const goLive = () => request(app).put('/portal/admin/old-app/live').set(admin).send({ live: true });
  const points = async (auth: Auth, q = '?oldApp=apart') => (await request(app).get(`/users/me/points${q}`).set(auth).expect(200)).body;

  beforeEach(async () => {
    await resetDatabase();
    const district = await prisma.district.create({ data: { name: 'Galle' } });
    // The first district club runs the whole district, so the test clubs are university ones.
    club = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Galle North' } });
    other = await prisma.club.create({ data: { districtId: district.id, type: 'UNIVERSITY', name: 'Other' } });
    admin = await portal('admin@example.org', { isSuperAdmin: true });
    coordinator = await portal('coord@example.org', { roles: { create: [{ scope: 'CLUB', scopeId: club.id, isCoordinator: true }] } });
    president = await portal('pres@example.org', { roles: { create: [{ scope: 'CLUB', scopeId: club.id, isClubAdmin: true }] } });
    otherCoordinator = await portal('coord2@example.org', { roles: { create: [{ scope: 'CLUB', scopeId: other.id, isCoordinator: true }] } });
    director = await portal('dd@example.org', { roles: { create: [{ scope: 'DISTRICT', scopeId: district.id }] } });
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('checks a file without saving; only the super admin; refuses extra fields such as passwords', async () => {
    expect((await load(coordinator, false)).status).toBe(403);
    const res = await load(admin, false).expect(200);
    expect(res.body).toMatchObject({ saved: false, summary: { volunteers: 7, projects: 5, withHistory: 6, marks: 750, noCheckOut: { entries: 1, marksAdded: 100 }, notCounted: { projects: 2, volunteers: 1, marks: 1050 }, needsCheck: 1 } });
    expect(await prisma.oldAppVolunteer.count()).toBe(0);
    const bad = dump();
    Object.assign(bad.users[0], { password: 'hash' });
    expect((await load(admin, true, bad)).status).toBe(400);
    expect((await goLive()).status).toBe(400);
  });

  it('nothing changes for Volunteers until it is switched on; then sure matches get everything', async () => {
    const v = await volunteer('amaya@example.org', 'Amaya Perera', '+94771234567');
    // Same email, but neither the number nor the name: never by itself.
    const wrong = await volunteer('shared@example.org', 'Kasun Fernando', '+94779999999');
    await load(admin, true).expect(200);
    expect(await points(v.auth)).toMatchObject({ points: 0, oldApp: { linked: false, canAsk: false } });
    expect((await request(app).get('/portal/old-app').set(coordinator)).status).toBe(403);
    const preview = await request(app).get('/portal/old-app/matches').set(admin).expect(200);
    expect(preview.body).toMatchObject({ accounts: 2, automatic: 1 });

    expect((await goLive().expect(200)).body).toEqual({ live: true, linked: 1 });
    const p = await points(v.auth);
    expect(p).toMatchObject({
      points: 600,
      hours: 6,
      projects: 3,
      level: { key: 'CERTIFIED' },
      volunteerSince: '2023-07-01T04:00:00.000Z',
      certificate: { unlocked: true },
      history: [],
      oldApp: { linked: true, points: 600, projects: 3 },
    });
    expect(p.oldApp.items.map((i: { title: string; points: number; noCheckOut: boolean }) => [i.title, i.points, i.noCheckOut])).toEqual([
      ['River day', 400, false],
      ['Pen bin', 100, true],
      ['Beach clean-up', 100, false],
    ]);
    // Older app versions have no separate section: the projects are in the monthly history.
    expect((await points(v.auth, '')).history.map((m: { month: string }) => m.month)).toEqual(['2024-05', '2024-03', '2023-08']);
    expect(await points(wrong.auth)).toMatchObject({ points: 0, oldApp: { linked: false } });
    expect(await prisma.notification.count({ where: { userId: v.id, title: 'Your old app history is here' } })).toBe(1);

    // Letters count it, this year's leaderboard doesn't.
    const letters = await request(app).get('/users/me/letters').set(v.auth).expect(200);
    expect(letters.body.missing.filter((m: string) => !m.startsWith('Gem'))).toEqual([]);
    const boards = await request(app).get('/users/me/leaderboards').set(v.auth).expect(200);
    expect(boards.body.network.top).toEqual([]);

    // Public profile and the portal list.
    const code = (await request(app).get('/users/me/public-profile').set(v.auth)).body.code;
    const pub = await request(app).get(`/public/volunteers/${code}`).expect(200);
    expect(pub.body).toMatchObject({ volunteerSince: '2023-07-01T04:00:00.000Z', stats: { points: 600, projects: 3 }, club: { joinedAt: null } });
    const list = await request(app).get(`/portal/clubs/${club.id}/volunteers`).set(president).expect(200);
    expect(list.body.items.find((i: { userId: string }) => i.userId === v.id)).toMatchObject({ points: 600 });
  });

  it('a new sign-up is linked as soon as their details are filled in', async () => {
    await load(admin, true).expect(200);
    await goLive().expect(200);
    const user = await prisma.user.create({ data: { email: 'amaya@example.org', profile: { create: {} } } });
    const auth = { Authorization: `Bearer ${signAccessToken({ sub: user.id, roles: [] })}` };
    await request(app).post('/users/me/details').set(auth).send({ name: 'Amaya Perera', phone: '0771234567', birthday: '2000-01-01' }).expect(200);
    expect((await points(auth)).points).toBe(600);
  });

  it('Volunteer asks, the Coordinator links; others and Presidents can’t; the District Director can undo', async () => {
    await load(admin, true).expect(200);
    await goLive().expect(200);
    const v = await volunteer('nimal@gmail.com', 'Nimal Silva', '+94770000001');
    expect((await request(app).post('/users/me/old-app').set(v.auth).send({ note: 'hi' })).status).toBe(400);
    await request(app).post('/users/me/old-app').set(v.auth).send({ mobile: '0772222222' }).expect(201);
    expect((await request(app).post('/users/me/old-app').set(v.auth).send({ mobile: '0772222222' })).status).toBe(409);
    expect((await points(v.auth)).oldApp).toMatchObject({ canAsk: false, request: { status: 'WAITING' } });

    const list = await request(app).get('/portal/old-app/matches').set(coordinator).expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ userId: v.id, request: { mobile: '0772222222' }, candidates: [{ id: 2, email: 'ni•••@gamil.com', mobile: '••• 222', points: 100, why: { similarEmail: true, name: true, automatic: false } }] });
    expect((await request(app).get('/portal/old-app/matches').set(otherCoordinator).expect(200)).body.items).toEqual([]);
    expect((await request(app).get('/portal/old-app/matches').set(president)).status).toBe(403);
    const found = await request(app).get('/portal/old-app/volunteers?q=nimal silva').set(coordinator).expect(200);
    expect(found.body.items.map((i: { id: number }) => i.id)).toEqual([2]);
    const rec = await request(app).get('/portal/old-app/volunteers/2').set(coordinator).expect(200);
    expect(rec.body).toMatchObject({ oldAppTotal: 100, entries: [{ project: 'River day', points: 100 }] });

    const url = `/portal/volunteers/${v.id}/old-app`;
    expect((await request(app).post(`${url}/link`).set(president).send({ oldId: 2, note: 'Met them' })).status).toBe(403);
    expect((await request(app).post(`${url}/link`).set(otherCoordinator).send({ oldId: 2, note: 'Met them' })).status).toBe(403);
    const linked = await request(app).post(`${url}/link`).set(coordinator).send({ oldId: 2, note: 'Met them' }).expect(200);
    expect(linked.body).toMatchObject({ canUnlink: false, records: [{ id: 2, linkMethod: 'MANUAL', linkedBy: 'coord' }] });
    expect(await points(v.auth)).toMatchObject({ points: 100, oldApp: { linked: true, request: { status: 'APPROVED' } } });
    // Presidents can look at it.
    expect((await request(app).get(url).set(president).expect(200)).body).toMatchObject({ canLink: false, records: [{ id: 2 }] });

    // One old record, one account.
    const second = await volunteer('second@example.org', 'Nimal Silva', '+94772222222');
    expect((await request(app).post(`/portal/volunteers/${second.id}/old-app/link`).set(coordinator).send({ oldId: 2, note: 'Met them' })).status).toBe(409);

    expect((await request(app).post(`${url}/unlink`).set(coordinator).send({ oldId: 2, reason: 'Wrong person' })).status).toBe(403);
    await request(app).post(`${url}/unlink`).set(director).send({ oldId: 2, reason: 'Wrong person' }).expect(200);
    const after = await points(v.auth);
    expect(after).toMatchObject({ points: 0, oldApp: { linked: false } });
    expect(new Date(after.volunteerSince).getFullYear()).toBeGreaterThan(2025);
    // Not suggested for the same account again.
    expect((await request(app).get(url).set(coordinator)).body.candidates).toEqual([]);
  });

  it('suggests by full name, club, district and what they typed, when the email and number are both new', async () => {
    await load(admin, true).expect(200);
    await goLive().expect(200);
    // Signed in with Apple, one letter different, words the other way round.
    const v = await volunteer('x1@privaterelay.appleid.com', 'Silvaa Nimal K.', '+94770000009');
    const half = await volunteer('half@example.org', 'Nimal', '+94770000010');
    const list = await request(app).get('/portal/old-app/matches').set(coordinator).expect(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ userId: v.id, candidates: [{ id: 2, why: { fullName: true, sameDistrict: true, sameClub: false, email: false, mobile: false, automatic: false } }] });
    // One word is not enough, but the number they typed is.
    await request(app).post('/users/me/old-app').set(half.auth).send({ mobile: '077 222 2222' }).expect(201);
    const tab = await request(app).get(`/portal/volunteers/${half.id}/old-app`).set(coordinator).expect(200);
    expect(tab.body.candidates).toEqual([expect.objectContaining({ id: 2, why: expect.objectContaining({ givenMobile: true, fullName: false, automatic: false }) })]);
    expect(tab.body.account).toMatchObject({ name: 'Nimal', club: 'Galle North', district: 'Galle', points: 0, projects: [] });
    // How they checked is asked, and kept with the link.
    const link = (body: object) => request(app).post(`/portal/volunteers/${half.id}/old-app/link`).set(coordinator).send(body);
    expect((await link({ oldId: 2 })).status).toBe(400);
    const linked = await link({ oldId: 2, note: 'Knows the River day team' }).expect(200);
    expect(linked.body.records[0]).toMatchObject({ id: 2, linkNote: 'Knows the River day team' });
  });

  it('a likely match can be refused and a request answered', async () => {
    await load(admin, true).expect(200);
    await goLive().expect(200);
    const v = await volunteer('x@example.org', 'Nimal Silva', '+94772222222');
    expect((await request(app).get('/portal/old-app/matches').set(coordinator)).body.items).toHaveLength(1);
    await request(app).post(`/portal/volunteers/${v.id}/old-app/not-same`).set(coordinator).send({ oldId: 2 }).expect(204);
    expect((await request(app).get('/portal/old-app/matches').set(coordinator)).body.items).toHaveLength(0);
    await request(app).post('/users/me/old-app').set(v.auth).send({ email: 'x@y.lk' }).expect(201);
    const { id } = await prisma.oldAppRequest.findFirstOrThrow({ where: { status: 'WAITING' } });
    expect((await request(app).post(`/portal/old-app/requests/${id}/reject`).set(otherCoordinator).send({ reason: 'No record' })).status).toBe(403);
    await request(app).post(`/portal/old-app/requests/${id}/reject`).set(coordinator).send({ reason: 'No record found' }).expect(204);
    expect((await points(v.auth)).oldApp).toMatchObject({ canAsk: true, request: { status: 'REJECTED', reason: 'No record found' } });
  });

  it('two old accounts of one person: a shared project counts once; corrections and links survive a new import', async () => {
    const v = await volunteer('amaya@example.org', 'Amaya Perera', '+94771234567');
    await load(admin, true).expect(200);
    await goLive().expect(200);
    await request(app).post(`/portal/volunteers/${v.id}/old-app/link`).set(admin).send({ oldId: 3, note: 'Met them' }).expect(200);
    expect(await points(v.auth)).toMatchObject({ points: 600, projects: 3, volunteerSince: '2023-06-01T04:00:00.000Z' });

    const check = (await request(app).get('/portal/old-app').set(admin).expect(200)).body.check;
    expect(check).toEqual([expect.objectContaining({ project: 'River day', points: 400, note: 'Total of projects' })]);
    const fix = (who: Auth) => request(app).put(`/portal/old-app/entries/${check[0].id}`).set(who).send({ points: 100, reason: 'It was a total' });
    expect((await fix(coordinator)).status).toBe(403);
    await fix(admin).expect(204);
    expect((await points(v.auth)).points).toBe(300);

    const again = dump();
    again.handMarks.push({ projectId: 12, userId: 3, marks: 20, note: null });
    again.attendance[3].userId = 1;
    await load(admin, true, again).expect(200);
    expect((await points(v.auth)).points).toBe(300);
    expect((await request(app).get('/portal/old-app').set(admin)).body).toMatchObject({ linked: 2, check: [] });
    // The audit log keeps who linked and corrected, not the imported records.
    const log = await prisma.auditLog.findMany();
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['PUT /portal/old-app/entries/:entryId', 'POST /portal/volunteers/:userId/old-app/link']));
    expect(JSON.stringify(log.filter((l) => l.action.includes('import')).map((l) => ({ ...l, seq: null })), (_k, v) => (typeof v === 'bigint' ? String(v) : v))).not.toContain('amaya');
  });

  it('a left-out project can be put back, or a counted one left out, and a new import keeps that', async () => {
    const v = await volunteer('amaya@example.org', 'Amaya Perera', '+94771234567');
    await load(admin, true).expect(200);
    await goLive().expect(200);
    const tab = await request(app).get(`/portal/volunteers/${v.id}/old-app`).set(president).expect(200);
    const why = Object.fromEntries(tab.body.records[0].entries.map((e: { project: string; notCounted: string | null }) => [e.project, e.notCounted]));
    expect(why).toEqual({ 'Beach clean-up': null, 'Pen bin': null, 'River day': null, 'Test walk': 'TEST', 'Test event': 'TEST' });
    expect((await request(app).get('/portal/old-app/projects').set(coordinator)).status).toBe(403);
    const list = await request(app).get('/portal/old-app/projects').set(admin).expect(200);
    expect(list.body.items.find((p: { id: number }) => p.id === 14)).toMatchObject({ people: 1, marks: 50, counted: false, leftOut: 'TEST' });
    const decide = (id: number, counted: boolean, who = admin) => request(app).put(`/portal/old-app/projects/${id}`).set(who).send({ counted, reason: 'Checked with the club' });
    expect((await decide(14, true, director)).status).toBe(403);
    expect((await decide(999, true)).status).toBe(404);
    await decide(14, true).expect(204);
    expect(await points(v.auth)).toMatchObject({ points: 650, projects: 4 });
    await decide(12, false).expect(204);
    expect((await points(v.auth)).points).toBe(250);
    await load(admin, true).expect(200);
    expect((await points(v.auth)).points).toBe(250);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { targetType: 'oldAppProject', targetId: '12' } });
    expect(log.targetLabel).toBe('River day');
  });

  it('lists old Volunteers who haven’t joined, by role', async () => {
    await volunteer('amaya@example.org', 'Amaya Perera', '+94771234567');
    await load(admin, true).expect(200);
    const list = (who: Auth, q = '') => request(app).get(`/portal/old-app/not-joined${q}`).set(who);
    expect((await list(director)).status).toBe(403);
    await goLive().expect(200);
    const all = await list(admin).expect(200);
    // Most marks first; people without a counted project only when asked for.
    expect(all.body.total).toBe(5);
    expect(all.body.items.slice(0, 2).map((i: { id: number; points: number }) => [i.id, i.points])).toEqual([[2, 100], [3, 50]]);
    expect(all.body.items[0].email).toBe('nimal@gamil.com');
    expect((await list(admin, '?projects=any')).body.total).toBe(6);
    expect((await list(admin, '?q=nimal silva')).body.items).toHaveLength(1);
    expect((await list(admin, '?q=100%25')).body.items).toEqual([]);
    expect((await list(admin, '?pageSize=2&page=3')).body.items).toHaveLength(1);
    expect((await list(director).expect(200)).body.items[0].email).toBe('ni•••@gamil.com');
    expect((await list(coordinator)).status).toBe(403);
    const elsewhere = await prisma.district.create({ data: { name: 'Matara' } });
    await prisma.club.create({ data: { districtId: elsewhere.id, type: 'DISTRICT', name: 'Matara District Club' } });
    expect((await list(await portal('dd2@example.org', { roles: { create: [{ scope: 'DISTRICT', scopeId: elsewhere.id }] } }))).body.total).toBe(0);
  });

  it('deleting the account wipes the old record, also after a new import', async () => {
    const v = await volunteer('amaya@example.org', 'Amaya Perera', '+94771234567');
    await load(admin, true).expect(200);
    await goLive().expect(200);
    await request(app).delete('/users/me').set(v.auth).expect(204);
    await load(admin, true).expect(200);
    expect(await prisma.oldAppVolunteer.findUniqueOrThrow({ where: { id: 1 } })).toMatchObject({ firstName: 'Deleted', email: null, mobile: null });
    expect((await request(app).get('/portal/old-app/volunteers?q=amaya@example.org').set(admin)).body.items).toEqual([]);
  });

  it('a deleted person’s old record can be given back from the old file, and linked to their new account', async () => {
    const v = await volunteer('amaya@example.org', 'Amaya Perera', '+94771234567');
    await load(admin, true).expect(200);
    await goLive().expect(200);
    await request(app).delete('/users/me').set(v.auth).expect(204);

    const deleted = () => request(app).get('/portal/admin/old-app/deleted');
    expect((await deleted().set(director)).status).toBe(403);
    const list = (await deleted().set(admin).expect(200)).body.items;
    expect(list).toEqual([expect.objectContaining({ id: 1, points: 600, projects: 3 })]);
    expect(JSON.stringify(list)).not.toMatch(/amaya|perera|7712/i);

    const [person, stranger] = dump().users;
    const restore = (body: object, auth = admin, id = 1) => request(app).post(`/portal/admin/old-app/deleted/${id}/restore`).set(auth).send({ person, reason: 'They asked for it', ...body });
    expect((await restore({}, director)).status).toBe(403);
    expect((await restore({ reason: '' })).status).toBe(400);
    expect((await restore({ person: stranger })).status).toBe(400);
    expect((await restore({ person: { ...person, createdAt: '2020-01-01 00:00:00' } })).status).toBe(400);
    expect((await restore({ person: stranger }, admin, 2)).status).toBe(404);
    await restore({}).expect(204);
    expect((await restore({})).status).toBe(404);
    expect((await deleted().set(admin)).body.items).toEqual([]);
    expect(await prisma.oldAppVolunteer.findUniqueOrThrow({ where: { id: 1 } })).toMatchObject({ firstName: 'Amaya', email: 'amaya@example.org', mobile: '+94771234567', userId: null, erasedAt: null });
    expect(await prisma.oldAppEntry.count({ where: { userId: v.id } })).toBe(0);
    // The permanent log says what was done, without the personal details.
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: { contains: 'restore' } } });
    expect(JSON.stringify(log.details)).toContain('They asked for it');
    expect(JSON.stringify(log.details)).not.toMatch(/amaya|7712/i);

    // Their new account has another email: a leader links it by hand, as for anyone else.
    const now = await volunteer('new@example.org', 'Amaya Perera', '+94770000000');
    await request(app).post(`/portal/volunteers/${now.id}/old-app/link`).set(admin).send({ oldId: 1, note: 'It is me' }).expect(200);
    expect(await points(now.auth)).toMatchObject({ points: 600, oldApp: { linked: true } });
  });

  it('points by hand keep the project name, date and who gave them, without lifting this year’s leaderboard', async () => {
    const v = await volunteer('p@example.org', 'Pasan', '+94774444444');
    const give = (body: object) => request(app).post(`/portal/clubs/${club.id}/bonus-points`).set(coordinator).send({ userId: v.id, points: 50, reason: 'Missing from the old app', ...body });
    expect((await give({})).status).toBe(400);
    expect((await give({ projectName: 'Lagoon day' })).status).toBe(400);
    expect((await give({ projectName: 'Lagoon day', projectDate: '2999-01-01' })).status).toBe(400);
    await give({ projectName: 'Lagoon day', projectDate: '2024-04-20' }).expect(201);
    const mine = await points(v.auth);
    expect(mine.history).toEqual([expect.objectContaining({ month: '2024-04', items: [expect.objectContaining({ title: 'Extra points: Lagoon day', points: 50, reason: 'Missing from the old app' })] })]);
    expect(mine.history[0].items[0].addedBy).toBeUndefined();
    const theirs = await request(app).get(`/portal/clubs/${club.id}/volunteers/${v.membershipId}/points`).set(president).expect(200);
    expect(theirs.body.history[0].items[0].addedBy).toBe('coord');
    expect((await request(app).get('/users/me/leaderboards').set(v.auth)).body.network.top).toEqual([]);
  });
});
