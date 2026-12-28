jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Role = { scope: 'NATIONAL' | 'DISTRICT' | 'CLUB'; scopeId?: string; title?: string; isClubAdmin?: boolean };

async function portalUser(email: string, opts: { superAdmin?: boolean; roles?: Role[]; phone?: string } = {}) {
  const user = await prisma.portalUser.create({
    data: {
      email,
      name: email.split('@')[0],
      phone: opts.phone,
      isSuperAdmin: opts.superAdmin ?? false,
      roles: { create: (opts.roles ?? []).map((r) => ({ scope: r.scope, scopeId: r.scopeId, title: r.title, isClubAdmin: r.isClubAdmin ?? false })) },
    },
  });
  return { id: user.id, auth: { Authorization: `Bearer ${signPortalAccessToken({ sub: user.id, superAdmin: user.isSuperAdmin })}` } };
}

async function volunteer(email: string, opts: { details?: boolean } = {}) {
  const user = await prisma.user.create({
    data: {
      email,
      phone: `+9477${Math.floor(1_000_000 + Math.random() * 8_999_999)}`,
      detailsCompletedAt: opts.details === false ? null : new Date(),
      profile: { create: { name: email.split('@')[0] } },
    },
  });
  return { id: user.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, roles: [] })}` } };
}

describeDb('Districts, chapters and membership (database)', () => {
  let admin: Awaited<ReturnType<typeof portalUser>>;
  let colombo: { id: string };
  let gampaha: { id: string };

  beforeEach(async () => {
    await resetDatabase();
    admin = await portalUser('admin@example.org', { superAdmin: true });
    colombo = (await request(app).post('/portal/districts').set(admin.auth).send({ name: 'Colombo' }).expect(201)).body;
    gampaha = (await request(app).post('/portal/districts').set(admin.auth).send({ name: 'Gampaha' }).expect(201)).body;
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function createClub(auth: Record<string, string>, body: object) {
    const res = await request(app).post('/portal/clubs').set(auth).send(body);
    expect(res.status).toBe(201);
    return res.body as { id: string; name: string };
  }

  it('super admin manages districts; duplicates and non-national callers are refused', async () => {
    expect((await request(app).post('/portal/districts').set(admin.auth).send({ name: 'Colombo' })).status).toBe(409);
    const dd = await portalUser('dd@example.org', { roles: [{ scope: 'DISTRICT', scopeId: colombo.id }] });
    expect((await request(app).post('/portal/districts').set(dd.auth).send({ name: 'Kandy' })).status).toBe(403);

    const mine = await request(app).get('/portal/districts').set(dd.auth);
    expect(mine.body.map((d: { name: string }) => d.name)).toEqual(['Colombo']);

    // DD edits the profile but not the name (set by the national team).
    expect((await request(app).patch(`/portal/districts/${colombo.id}`).set(dd.auth).send({ about: 'Western' })).status).toBe(200);
    expect((await request(app).patch(`/portal/districts/${colombo.id}`).set(dd.auth).send({ name: 'Xyz' })).status).toBe(403);
    expect((await request(app).patch(`/portal/districts/${gampaha.id}`).set(dd.auth).send({ about: 'x' })).status).toBe(403);
    expect((await request(app).patch(`/portal/districts/${colombo.id}`).set(admin.auth).send({ name: 'Colombo District' })).status).toBe(200);
  });

  it('District Director creates chapters only in their own district', async () => {
    const dd = await portalUser('dd@example.org', { roles: [{ scope: 'DISTRICT', scopeId: colombo.id }] });
    await createClub(dd.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'Colombo North' });
    const other = await request(app).post('/portal/clubs').set(dd.auth).send({ districtId: gampaha.id, type: 'DISTRICT', name: 'Nope' });
    expect(other.status).toBe(403);
    const noUni = await request(app).post('/portal/clubs').set(dd.auth).send({ districtId: colombo.id, type: 'UNIVERSITY', name: 'Uni' });
    expect(noUni.status).toBe(400);

    const leader = await portalUser('lead@example.org');
    expect((await request(app).post('/portal/clubs').set(leader.auth).send({ districtId: colombo.id, type: 'DISTRICT', name: 'X' })).status).toBe(403);

    const list = await request(app).get('/portal/clubs').set(dd.auth);
    // The district's own club (made with the district) and the new one.
    expect(list.body.map((c: { name: string }) => c.name)).toEqual(['Colombo District Club', 'Colombo North']);
    expect(list.body[1].needsLeader).toBe(true);
  });

  it('volunteer joins a district club instantly and sees My Club with leaders', async () => {
    const club = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'Colombo North', contactEmail: 'cn@example.org' });
    await portalUser('pres@example.org', { phone: '+94770000000', roles: [{ scope: 'CLUB', scopeId: club.id, title: 'President', isClubAdmin: true }] });
    const v = await volunteer('v1@example.org');

    const picks = await request(app).get('/clubs').query({ type: 'DISTRICT', districtId: colombo.id }).set(v.auth);
    expect(picks.body.map((c: { name: string }) => c.name)).toEqual(['Colombo District Club', 'Colombo North']);

    const joined = await request(app).post(`/clubs/${club.id}/join`).set(v.auth).send({});
    expect(joined.status).toBe(201);
    expect(joined.body.status).toBe('ACTIVE');

    const state = await request(app).get('/clubs/me/state').set(v.auth);
    expect(state.body.state).toBe('ACTIVE');

    const mine = await request(app).get('/clubs/me').set(v.auth);
    expect(mine.body.name).toBe('Colombo North');
    expect(mine.body.stats.volunteers).toBe(1);
    expect(mine.body.stats.projects).toBe(0);

    // Approved projects count; drafts don't.
    const pres = await prisma.portalUser.findUniqueOrThrow({ where: { email: 'pres@example.org' } });
    for (const status of ['APPROVED', 'DRAFT'] as const) {
      await prisma.project.create({ data: { clubId: club.id, status, title: `P ${status}`, createdById: pres.id } });
    }
    expect((await request(app).get('/clubs/me').set(v.auth)).body.stats.projects).toBe(1);
    expect(mine.body.leaders).toEqual([{ name: 'pres', title: 'President', email: 'pres@example.org', phone: '+94770000000' }]);

    expect((await request(app).post(`/clubs/${club.id}/join`).set(v.auth).send({})).status).toBe(409);
    expect((await request(app).get('/clubs/not-a-uuid').set(v.auth)).status).toBe(404);
  });

  it('volunteers must finish their details before joining', async () => {
    const club = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'C' });
    const v = await volunteer('v@example.org', { details: false });
    expect((await request(app).post(`/clubs/${club.id}/join`).set(v.auth).send({})).status).toBe(400);
    const none = await request(app).get('/clubs/me/state').set(v.auth);
    expect(none.body.state).toBe('NONE');
    expect((await request(app).get('/clubs/me').set(v.auth)).status).toBe(404);
  });

  it('university club: students join straight away (no approval), details kept for leaders', async () => {
    const uni = await createClub(admin.auth, { districtId: colombo.id, type: 'UNIVERSITY', name: 'UoC Club', university: 'University of Colombo' });
    const leader = await portalUser('lead@example.org', { roles: [{ scope: 'CLUB', scopeId: uni.id, title: 'President' }] });
    const v1 = await volunteer('v1@example.org');

    expect((await request(app).post(`/clubs/${uni.id}/join`).set(v1.auth).send({})).status).toBe(400);
    const res = await request(app).post(`/clubs/${uni.id}/join`).set(v1.auth).send({ faculty: 'Science', studyYear: 2, universityEmail: 'v1@cmb.ac.lk' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ status: 'ACTIVE', verifyStudent: true });
    expect((await request(app).get('/clubs/me/state').set(v1.auth)).body.state).toBe('ACTIVE');

    const list = await request(app).get(`/portal/clubs/${uni.id}/volunteers`).set(leader.auth).expect(200);
    expect(list.body.approvalsWaiting).toBe(0);
    expect(list.body.items[0]).toEqual(
      expect.objectContaining({ faculty: 'Science', studyYear: 2, universityEmail: 'v1@cmb.ac.lk', verifyStatus: 'NOT_VERIFIED' }),
    );
  });

  it('super admin hides university clubs from the app; Volunteers already in them keep everything', async () => {
    const kept = await createClub(admin.auth, { districtId: colombo.id, type: 'UNIVERSITY', name: 'Kept Uni', university: 'Kept' });
    const hidden = await createClub(admin.auth, { districtId: colombo.id, type: 'UNIVERSITY', name: 'Hidden Uni', university: 'Hidden' });
    const old = await volunteer('old@example.org');
    const study = { faculty: 'Science', studyYear: 2 };
    await request(app).post(`/clubs/${hidden.id}/join`).set(old.auth).send(study).expect(201);

    const put = (auth: Record<string, string>, body: object) => request(app).put('/portal/clubs/shown-in-app').set(auth).send(body);
    const national = await portalUser('nat@example.org', { roles: [{ scope: 'NATIONAL' }] });
    const dd = await portalUser('dd@example.org', { roles: [{ scope: 'DISTRICT', scopeId: colombo.id }] });
    for (const u of [national, dd]) expect((await put(u.auth, { clubIds: [hidden.id], shown: false })).status).toBe(403);
    const districtClub = await prisma.club.findFirstOrThrow({ where: { type: 'DISTRICT', districtId: colombo.id } });
    expect((await put(admin.auth, { clubIds: [hidden.id, districtClub.id], shown: false })).status).toBe(400);
    expect((await put(admin.auth, { clubIds: [], shown: false })).status).toBe(400);
    expect((await put(admin.auth, { clubIds: [hidden.id], shown: false })).status).toBe(200);

    const names = async (qs = '') => (await request(app).get(`/clubs${qs}`).set(old.auth)).body.map((c: { name: string }) => c.name);
    expect(await names()).toEqual(['Colombo District Club', 'Gampaha District Club', 'Kept Uni']);
    expect(await names('?type=UNIVERSITY')).toEqual(['Kept Uni']);
    expect(await names('?q=uni')).toEqual(['Kept Uni']);

    const fresh = await volunteer('fresh@example.org');
    expect((await request(app).post(`/clubs/${hidden.id}/join`).set(fresh.auth).send(study)).status).toBe(404);
    expect((await request(app).get('/clubs/me').set(old.auth)).body.name).toBe('Hidden Uni');
    expect((await request(app).get('/clubs/me/state').set(old.auth)).body.state).toBe('ACTIVE');

    // Still in the portal, marked as hidden.
    const portal = (await request(app).get('/portal/clubs?type=UNIVERSITY').set(dd.auth)).body;
    expect(portal.map((c: { id: string; shownInApp: boolean }) => [c.id, c.shownInApp])).toEqual([[hidden.id, false], [kept.id, true]]);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'PUT /portal/clubs/shown-in-app' }, orderBy: { id: 'desc' } });
    expect(log.details).toMatchObject({ shown: false, clubNames: ['Hidden Uni'] });

    await put(admin.auth, { clubIds: [hidden.id], shown: true }).expect(200);
    await request(app).post(`/clubs/${hidden.id}/join`).set(fresh.auth).send(study).expect(201);
  });

  it('super admin marks clubs active or pending; District Directors and above see both sides, club leaders don’t', async () => {
    const uni = await createClub(admin.auth, { districtId: colombo.id, type: 'UNIVERSITY', name: 'Zeta Uni', university: 'Zeta' });
    const pending = await createClub(admin.auth, { districtId: colombo.id, type: 'UNIVERSITY', name: 'Alpha Uni', university: 'Alpha' });
    const put = (auth: Record<string, string>, body: object) => request(app).put('/portal/clubs/performing').set(auth).send(body);
    const national = await portalUser('nat@example.org', { roles: [{ scope: 'NATIONAL' }] });
    const dd = await portalUser('dd@example.org', { roles: [{ scope: 'DISTRICT', scopeId: colombo.id }] });
    for (const u of [national, dd]) expect((await put(u.auth, { clubIds: [uni.id], performing: true })).status).toBe(403);
    expect((await put(admin.auth, { clubIds: [uni.id, national.id], performing: true })).status).toBe(404);

    type Row = { id: string; name: string; performing?: boolean };
    const list = async (auth: Record<string, string>) => (await request(app).get('/portal/clubs').set(auth)).body as Row[];
    expect((await list(admin.auth)).every((c) => c.performing === false)).toBe(true);
    await put(admin.auth, { clubIds: [uni.id], performing: true }).expect(200);

    // Active clubs come first for District Directors and above. Club leaders don't get the mark.
    const lead = await portalUser('lead@example.org', { roles: [{ scope: 'CLUB', scopeId: uni.id, title: 'President' }] });
    expect((await list(admin.auth)).map((c) => c.name)).toEqual(['Zeta Uni', 'Alpha Uni', 'Colombo District Club', 'Gampaha District Club']);
    expect((await list(admin.auth))[0].performing).toBe(true);
    for (const u of [national, dd]) {
      expect((await list(u.auth))[0]).toMatchObject({ name: 'Zeta Uni', performing: true });
      expect((await request(app).get(`/portal/clubs/${uni.id}`).set(u.auth)).body.performing).toBe(true);
    }
    expect((await list(lead.auth)).some((c) => 'performing' in c)).toBe(false);
    expect((await request(app).get(`/portal/clubs/${uni.id}`).set(lead.auth)).body).not.toHaveProperty('performing');
    const sides = async (auth: Record<string, string>) => (await request(app).get('/portal/clubs/sides').set(auth)).body;
    expect(await sides(dd.auth)).toEqual({ active: { clubs: 1, districtIds: [colombo.id], waiting: 0 }, pending: { clubs: 2, districtIds: [colombo.id], waiting: 0 } });
    expect((await sides(national.auth)).pending.clubs).toBe(3);
    expect((await request(app).get('/portal/clubs/sides').set(lead.auth)).status).toBe(403);
    expect((await request(app).get(`/portal/clubs/${uni.id}`).set(admin.auth)).body.performing).toBe(true);

    // Volunteers still find and join both.
    const a = await volunteer('a@example.org');
    const b = await volunteer('b@example.org');
    const c = await volunteer('noclub@example.org');
    await request(app).post(`/clubs/${uni.id}/join`).set(a.auth).send({ faculty: 'Science', studyYear: 2 }).expect(201);
    await request(app).post(`/clubs/${pending.id}/join`).set(b.auth).send({ faculty: 'Science', studyYear: 2 }).expect(201);

    // Volunteers of one side. Someone without a club is in neither, but in a group of their own.
    const people = async (auth: Record<string, string>, qs: string) =>
      (await request(app).get(`/portal/volunteers${qs}`).set(auth).expect(200)).body.items.map((v: { userId: string }) => v.userId).sort();
    const otherDd = await portalUser('dd2@example.org', { roles: [{ scope: 'DISTRICT', scopeId: gampaha.id }] });
    for (const u of [admin, national, dd]) expect(await people(u.auth, '?clubs=active')).toEqual([a.id]);
    expect(await people(admin.auth, '?clubs=pending')).toEqual([b.id]);
    expect(await people(admin.auth, '?status=NO_CLUB')).toEqual([c.id]);
    expect(await people(dd.auth, '?clubs=pending')).toEqual([b.id]);
    expect(await people(otherDd.auth, '?clubs=active')).toEqual([]);
    expect((await request(app).get('/portal/volunteers/summary?clubs=active').set(admin.auth)).body).toMatchObject({ total: 1, active: 1 });
    expect((await request(app).get('/portal/volunteers/summary').set(admin.auth)).body).toMatchObject({ total: 2, active: 2, noClub: 1 });
    expect((await request(app).get('/portal/volunteers?clubs=other').set(admin.auth)).status).toBe(400);

    // The two sides on projects, reports, the dashboard and retention.
    const day = 24 * 60 * 60 * 1000;
    const project = (title: string, clubId: string | null, status: 'APPROVED' | 'PENDING_REVIEW', days: number) =>
      prisma.project.create({ data: { title, clubId, isNational: !clubId, status, startAt: new Date(Date.now() + days * day), durationMinutes: 60, createdById: admin.id } });
    await project('Active past', uni.id, 'APPROVED', -3);
    const past = await project('Pending past', pending.id, 'APPROVED', -3);
    await prisma.projectReport.create({ data: { projectId: past.id, createdById: admin.id, status: 'WAITING_FOR_REVIEW', submittedAt: new Date() } });
    await project('Pending plan', pending.id, 'PENDING_REVIEW', 5);
    await project('National plan', null, 'APPROVED', 5);
    const titles = async (auth: Record<string, string>, path: string) =>
      (await request(app).get(path).set(auth).expect(200)).body.items.map((x: { title: string }) => x.title).sort();
    expect(await titles(admin.auth, '/portal/projects?clubs=active')).toEqual(['Active past', 'National plan']);
    expect(await titles(admin.auth, '/portal/projects?clubs=pending')).toEqual(['Pending past', 'Pending plan']);
    expect(await titles(admin.auth, `/portal/projects?clubs=active&clubId=${pending.id}`)).toEqual(['Pending past', 'Pending plan']);
    expect(await titles(otherDd.auth, '/portal/projects?clubs=active')).toEqual([]);
    expect(await titles(dd.auth, '/portal/reports?clubs=active')).toEqual(['Active past']);
    expect(await titles(dd.auth, '/portal/reports?clubs=pending')).toEqual(['Pending past']);
    expect((await sides(dd.auth)).active.waiting).toBe(0);
    expect((await sides(dd.auth)).pending.waiting).toBe(2);
    const dash = async (auth: Record<string, string>, side: string) => (await request(app).get(`/portal/dashboard/district?clubs=${side}`).set(auth).expect(200)).body;
    expect((await dash(dd.auth, 'active')).chapterActivity.rows.map((r: { name: string }) => r.name)).toEqual(['Zeta Uni']);
    expect((await dash(dd.auth, 'active')).waitingTotal).toBe(0);
    expect((await dash(dd.auth, 'pending')).waitingTotal).toBe(2);
    expect((await request(app).get('/portal/retention?clubs=active').set(dd.auth).expect(200)).body.total).toBe(1);

    // Pending clubs don't raise "no leader" for the super admin, nor on either side of the switch.
    const noLeader = async (auth: Record<string, string>, qs = '') =>
      (await request(app).get(`/portal/dashboard/district${qs}`).set(auth)).body.waiting.find((w: { kind: string }) => w.kind === 'CHAPTERS_NO_LEADER')?.count;
    await prisma.portalRole.deleteMany({ where: { scope: 'CLUB', scopeId: uni.id } });
    expect(await noLeader(admin.auth)).toBe(1);
    expect(await noLeader(dd.auth, '?clubs=active')).toBe(1);
    expect(await noLeader(dd.auth, '?clubs=pending')).toBeUndefined();

    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'PUT /portal/clubs/performing' }, orderBy: { id: 'desc' } });
    expect(log.details).toMatchObject({ performing: true, clubNames: ['Zeta Uni'] });
    await put(admin.auth, { clubIds: [uni.id], performing: false }).expect(200);
    await prisma.club.update({ where: { id: uni.id }, data: { status: 'DEACTIVATED' } });
    expect((await put(admin.auth, { clubIds: [uni.id], performing: true })).status).toBe(400);
  });

  it('older waiting requests can still be approved or rejected with a reason', async () => {
    const uni = await createClub(admin.auth, { districtId: colombo.id, type: 'UNIVERSITY', name: 'UoC Club', university: 'University of Colombo' });
    const leader = await portalUser('lead@example.org', { roles: [{ scope: 'CLUB', scopeId: uni.id, title: 'President' }] });
    const v1 = await volunteer('v1@example.org');
    const v2 = await volunteer('v2@example.org');
    const r1 = await prisma.clubMembership.create({ data: { clubId: uni.id, userId: v1.id, status: 'PENDING' } });
    const r2 = await prisma.clubMembership.create({ data: { clubId: uni.id, userId: v2.id, status: 'PENDING' } });

    await request(app).post(`/portal/clubs/${uni.id}/volunteers/${r1.id}/approve`).set(leader.auth).expect(204);
    expect((await request(app).post(`/portal/clubs/${uni.id}/volunteers/${r1.id}/approve`).set(leader.auth)).status).toBe(409);
    expect((await request(app).get('/clubs/me/state').set(v1.auth)).body.state).toBe('ACTIVE');
    expect((await request(app).post(`/portal/clubs/${uni.id}/volunteers/${r2.id}/reject`).set(leader.auth).send({})).status).toBe(400);
    await request(app).post(`/portal/clubs/${uni.id}/volunteers/${r2.id}/reject`).set(leader.auth).send({ reason: 'Not a student here' }).expect(204);
    const rejected = await request(app).get('/clubs/me/state').set(v2.auth);
    expect(rejected.body.state).toBe('REJECTED');
    expect(rejected.body.lastDecision.reason).toBe('Not a student here');
  });

  it('a volunteer can cancel a waiting request and then pick another club', async () => {
    const uni = await createClub(admin.auth, { districtId: colombo.id, type: 'UNIVERSITY', name: 'U', university: 'U' });
    const club = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'D' });
    const v = await volunteer('v@example.org');
    await prisma.clubMembership.create({ data: { clubId: uni.id, userId: v.id, status: 'PENDING' } });
    expect((await request(app).post(`/clubs/${club.id}/join`).set(v.auth).send({})).status).toBe(409);
    await request(app).delete('/clubs/me/request').set(v.auth).expect(204);
    expect((await request(app).delete('/clubs/me/request').set(v.auth)).status).toBe(404);
    await request(app).post(`/clubs/${club.id}/join`).set(v.auth).send({}).expect(201);
  });

  it('Volunteers change club themselves in the app, also to another district', async () => {
    const a = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'A' });
    const b = await createClub(admin.auth, { districtId: gampaha.id, type: 'DISTRICT', name: 'B' });
    const uni = await createClub(admin.auth, { districtId: colombo.id, type: 'UNIVERSITY', name: 'U', university: 'U' });
    const v = await volunteer('v@example.org');

    await request(app).post(`/clubs/${a.id}/join`).set(v.auth).send({}).expect(201);
    await request(app).post(`/clubs/${b.id}/join`).set(v.auth).send({}).expect(201);
    await request(app).post(`/clubs/${uni.id}/join`).set(v.auth).send({ faculty: 'Law', studyYear: 3 }).expect(201);
    const state = (await request(app).get('/clubs/me/state').set(v.auth)).body;
    expect(state.state).toBe('ACTIVE');
    expect(state.current.clubName).toBe('U');
    expect(state.pendingRequest).toBeFalsy();
  });

  it('leaders only manage their own chapter: suspend, activate, remove', async () => {
    const a = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'A' });
    const b = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'B' });
    const leaderA = await portalUser('la@example.org', { roles: [{ scope: 'CLUB', scopeId: a.id }] });
    const v = await volunteer('v@example.org');
    const joined = (await request(app).post(`/clubs/${a.id}/join`).set(v.auth).send({})).body;
    const path = `/portal/clubs/${a.id}/volunteers/${joined.membershipId}`;

    expect((await request(app).get(`/portal/clubs/${b.id}/volunteers`).set(leaderA.auth)).status).toBe(403);
    expect((await request(app).get(`/portal/clubs/${b.id}`).set(leaderA.auth)).status).toBe(403);
    const list = await request(app).get(`/portal/clubs/${a.id}/volunteers`).query({ q: 'v@exam' }).set(leaderA.auth);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0].email).toBe('v@example.org');

    // One volunteer's profile; other chapters' leaders and unknown ids are refused.
    const one = await request(app).get(path).set(leaderA.auth);
    expect(one.status).toBe(200);
    expect(one.body).toEqual(expect.objectContaining({ membershipId: joined.membershipId, status: 'ACTIVE', email: 'v@example.org' }));
    expect(one.body.club).toEqual(expect.objectContaining({ id: a.id, name: 'A', type: 'DISTRICT' }));
    expect((await request(app).get(`/portal/clubs/${b.id}/volunteers/${joined.membershipId}`).set(leaderA.auth)).status).toBe(403);
    expect((await request(app).get(`/portal/clubs/${b.id}/volunteers/${joined.membershipId}`).set(admin.auth)).status).toBe(404);

    await request(app).post(`${path}/suspend`).set(leaderA.auth).send({ reason: 'Conduct' }).expect(204);
    expect((await request(app).get('/clubs/me/state').set(v.auth)).body.state).toBe('SUSPENDED');
    // Suspended volunteers can't switch.
    expect((await request(app).post(`/clubs/${b.id}/join`).set(v.auth).send({})).status).toBe(403);
    expect((await request(app).post(`${path}/suspend`).set(leaderA.auth).send({})).status).toBe(409);
    await request(app).post(`${path}/activate`).set(leaderA.auth).expect(204);
    expect((await request(app).post(`${path}/activate`).set(leaderA.auth)).status).toBe(409);

    await request(app).post(`${path}/remove`).set(leaderA.auth).send({ reason: 'Left the area' }).expect(204);
    const removed = (await request(app).get('/clubs/me/state').set(v.auth)).body;
    expect(removed.state).toBe('REMOVED');
    expect(removed.lastDecision.reason).toBe('Left the area');
    expect((await request(app).post(`${path}/remove`).set(leaderA.auth).send({})).status).toBe(409);

    // Removed volunteers pick a new club straight away.
    await request(app).post(`/clubs/${b.id}/join`).set(v.auth).send({}).expect(201);

    // Only the District Director can move volunteers.
    expect((await request(app).post(`${path}/move`).set(leaderA.auth).send({ toClubId: b.id })).status).toBe(403);
  });

  it('club admin manages co-leaders from existing portal accounts; co-leaders only see the list', async () => {
    const a = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'A' });
    const b = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'B' });
    const owner = await portalUser('owner@example.org', { roles: [{ scope: 'CLUB', scopeId: a.id, title: 'President', isClubAdmin: true }] });
    const helper = await portalUser('helper@example.org');
    const leaderB = await portalUser('lb@example.org', { roles: [{ scope: 'CLUB', scopeId: b.id, isClubAdmin: true }] });
    const base = `/portal/clubs/${a.id}/leaders`;

    const empty = await request(app).get(base).set(owner.auth).expect(200);
    expect(empty.body.canManage).toBe(true);
    expect(empty.body.leaders).toHaveLength(1);

    expect((await request(app).post(base).set(owner.auth).send({ email: 'nobody@example.org', title: 'Vice president' })).status).toBe(404);
    expect((await request(app).post(base).set(owner.auth).send({ email: 'helper@example.org' })).status).toBe(400);
    const added = await request(app).post(base).set(owner.auth).send({ email: 'HELPER@example.org', title: 'Vice president' });
    expect(added.status).toBe(201);
    expect(added.body.leaders.map((l: { email: string }) => l.email)).toEqual(['owner@example.org', 'helper@example.org']);
    expect((await request(app).post(base).set(owner.auth).send({ email: 'helper@example.org', title: 'Again' })).status).toBe(409);

    // The new co-leader sees the list but can't change it.
    const asHelper = await request(app).get(base).set(helper.auth).expect(200);
    expect(asHelper.body.canManage).toBe(false);
    const coRole = added.body.leaders[1].roleId;
    expect((await request(app).patch(`${base}/${coRole}`).set(helper.auth).send({ title: 'Boss' })).status).toBe(403);
    expect((await request(app).get(base).set(leaderB.auth)).status).toBe(403);

    const renamed = await request(app).patch(`${base}/${coRole}`).set(owner.auth).send({ title: 'Treasurer' }).expect(200);
    expect(renamed.body.leaders[1].title).toBe('Treasurer');
    // The club admin row has no actions here.
    const adminRole = added.body.leaders[0].roleId;
    expect((await request(app).delete(`${base}/${adminRole}`).set(owner.auth)).status).toBe(403);

    await request(app).delete(`${base}/${coRole}`).set(owner.auth).expect(204);
    expect((await request(app).get(base).set(helper.auth)).status).toBe(403);
    // District Director can manage co-leaders too.
    const dd = await portalUser('dd@example.org', { roles: [{ scope: 'DISTRICT', scopeId: colombo.id }] });
    expect((await request(app).post(base).set(dd.auth).send({ email: 'helper@example.org', title: 'Secretary' })).status).toBe(201);
  });

  it('leaders edit the club profile but not its type or district', async () => {
    const a = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'A' });
    const leader = await portalUser('l@example.org', { roles: [{ scope: 'CLUB', scopeId: a.id }] });
    const ok = await request(app).patch(`/portal/clubs/${a.id}`).set(leader.auth).send({ about: 'We clean beaches', contactEmail: 'a@example.org' });
    expect(ok.status).toBe(200);
    expect(ok.body.about).toBe('We clean beaches');
    expect((await request(app).patch(`/portal/clubs/${a.id}`).set(leader.auth).send({ type: 'UNIVERSITY' })).status).toBe(403);

    const dd = await portalUser('dd@example.org', { roles: [{ scope: 'DISTRICT', scopeId: colombo.id }] });
    expect((await request(app).patch(`/portal/clubs/${a.id}`).set(dd.auth).send({ type: 'UNIVERSITY', university: 'X' })).status).toBe(200);
    expect((await request(app).patch(`/portal/clubs/${a.id}`).set(dd.auth).send({ districtId: gampaha.id })).status).toBe(403);
    expect((await request(app).patch(`/portal/clubs/${a.id}`).set(admin.auth).send({ districtId: gampaha.id })).status).toBe(200);
  });

  it('District Director moves a volunteer within the district', async () => {
    const a = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'A' });
    const b = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'B' });
    const far = await createClub(admin.auth, { districtId: gampaha.id, type: 'DISTRICT', name: 'Far' });
    const dd = await portalUser('dd@example.org', { roles: [{ scope: 'DISTRICT', scopeId: colombo.id }] });
    const v = await volunteer('v@example.org');
    const joined = (await request(app).post(`/clubs/${a.id}/join`).set(v.auth).send({})).body;
    const path = `/portal/clubs/${a.id}/volunteers/${joined.membershipId}/move`;

    expect((await request(app).post(path).set(dd.auth).send({ toClubId: far.id })).status).toBe(400);
    await request(app).post(path).set(dd.auth).send({ toClubId: b.id }).expect(204);
    expect((await request(app).get('/clubs/me').set(v.auth)).body.name).toBe('B');
  });

  describe('deactivate, activate and delete', () => {
    async function setup() {
      const a = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'A' });
      const b = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'B' });
      const dd = await portalUser('dd@example.org', { roles: [{ scope: 'DISTRICT', scopeId: colombo.id }] });
      const v = await volunteer('v@example.org');
      await request(app).post(`/clubs/${a.id}/join`).set(v.auth).send({}).expect(201);
      return { a, b, dd, v };
    }

    it('KEEP: chapter paused, hidden from sign-up, volunteers stay; then reactivated', async () => {
      const { a, dd, v } = await setup();
      const leader = await portalUser('l@example.org', { roles: [{ scope: 'CLUB', scopeId: a.id }] });
      expect((await request(app).post(`/portal/clubs/${a.id}/deactivate`).set(leader.auth).send({})).status).toBe(403);

      const res = await request(app).post(`/portal/clubs/${a.id}/deactivate`).set(dd.auth).send({ volunteers: 'KEEP' });
      expect(res.body.status).toBe('DEACTIVATED');
      expect((await request(app).post(`/portal/clubs/${a.id}/deactivate`).set(dd.auth).send({})).status).toBe(409);
      expect((await request(app).get('/clubs/me').set(v.auth)).body.name).toBe('A');
      const listed = await request(app).get('/clubs').set(v.auth);
      expect(listed.body.map((c: { name: string }) => c.name)).toEqual(['B', 'Colombo District Club', 'Gampaha District Club']);

      const other = await volunteer('o@example.org');
      expect((await request(app).post(`/clubs/${a.id}/join`).set(other.auth).send({})).status).toBe(404);

      await request(app).post(`/portal/clubs/${a.id}/activate`).set(dd.auth).expect(200);
      expect((await request(app).post(`/portal/clubs/${a.id}/activate`).set(dd.auth)).status).toBe(409);
    });

    it('MOVE: volunteers move to another chapter', async () => {
      const { a, b, dd, v } = await setup();
      expect((await request(app).post(`/portal/clubs/${a.id}/deactivate`).set(dd.auth).send({ volunteers: 'MOVE' })).status).toBe(400);
      expect((await request(app).post(`/portal/clubs/${a.id}/deactivate`).set(dd.auth).send({ volunteers: 'MOVE', moveToClubId: a.id })).status).toBe(400);
      await request(app).post(`/portal/clubs/${a.id}/deactivate`).set(dd.auth).send({ volunteers: 'MOVE', moveToClubId: b.id }).expect(200);
      expect((await request(app).get('/clubs/me').set(v.auth)).body.name).toBe('B');
    });

    it('LET_PICK: volunteers are released and see the pick-a-club screen; pending requests closed', async () => {
      const uni = await createClub(admin.auth, { districtId: colombo.id, type: 'UNIVERSITY', name: 'U', university: 'U' });
      const dd = await portalUser('dd@example.org', { roles: [{ scope: 'DISTRICT', scopeId: colombo.id }] });
      const member = await volunteer('m@example.org');
      const applicant = await volunteer('p@example.org');
      await request(app).post(`/clubs/${uni.id}/join`).set(member.auth).send({ faculty: 'A', studyYear: 1 }).expect(201);
      // A request left from before joining became instant.
      await prisma.clubMembership.create({ data: { clubId: uni.id, userId: applicant.id, status: 'PENDING' } });

      await request(app).post(`/portal/clubs/${uni.id}/deactivate`).set(dd.auth).send({ volunteers: 'LET_PICK' }).expect(200);
      expect((await request(app).get('/clubs/me/state').set(member.auth)).body.state).toBe('REMOVED');
      const rejected = (await request(app).get('/clubs/me/state').set(applicant.auth)).body;
      expect(rejected.state).toBe('REJECTED');
      expect(rejected.lastDecision.reason).toMatch(/deactivated/);
    });

    it('delete needs the exact name and only works for a chapter with no history', async () => {
      const { a, dd } = await setup();
      const empty = await createClub(dd.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'Mistake' });
      expect((await request(app).delete(`/portal/clubs/${a.id}`).set(dd.auth).send({ confirmName: 'A' })).status).toBe(409);
      expect((await request(app).delete(`/portal/clubs/${empty.id}`).set(dd.auth).send({ confirmName: 'mistake' })).status).toBe(400);
      await request(app).delete(`/portal/clubs/${empty.id}`).set(dd.auth).send({ confirmName: 'Mistake' }).expect(204);
      expect((await request(app).get(`/portal/clubs/${empty.id}`).set(dd.auth)).status).toBe(404);
    });
  });

  describe('Volunteers of all clubs', () => {
    const at = (day: number) => new Date(Date.UTC(2026, 0, day));

    async function setup() {
      const a = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'A' });
      const b = await createClub(admin.auth, { districtId: gampaha.id, type: 'DISTRICT', name: 'B' });
      const people: Record<string, string> = {};
      // [name, registered, club, status]
      for (const [name, day, clubId, status] of [
        ['old', 1, a.id, 'ACTIVE'],
        ['mid', 2, b.id, 'ACTIVE'],
        ['paused', 3, a.id, 'SUSPENDED'],
        ['gone', 4, a.id, 'REMOVED'],
        ['clubless', 5, null, null],
      ] as const) {
        const v = await volunteer(`${name}@example.org`);
        people[name] = v.id;
        await prisma.user.update({ where: { id: v.id }, data: { createdAt: at(day) } });
        // Joined in the opposite order, so sorting by join date would show.
        if (clubId) await prisma.clubMembership.create({ data: { clubId, userId: v.id, status, joinedAt: at(20 - day) } });
      }
      return { a, b, people };
    }
    const list = async (auth: Record<string, string>, qs = '') =>
      (await request(app).get(`/portal/volunteers${qs}`).set(auth).expect(200)).body as {
        items: Array<{ name: string; status: string | null; club: { name: string } | null; membershipId: string | null }>;
        total: number;
      };
    const names = (r: { items: Array<{ name: string }> }) => r.items.map((i) => i.name);

    it('super admin sees every club, newest registration first, one page at a time', async () => {
      await setup();
      const all = await list(admin.auth);
      expect(names(all)).toEqual(['paused', 'mid', 'old']);
      expect(all.items.map((i) => i.club?.name ?? null)).toEqual(['A', 'B', 'A']);
      const second = await list(admin.auth, '?page=2&pageSize=2');
      expect(names(second)).toEqual(['old']);
      expect(second.total).toBe(3);
      // Volunteers without a club are a group of their own.
      expect(names(await list(admin.auth, '?q=MID@'))).toEqual(['mid']);
      expect(names(await list(admin.auth, '?status=NO_CLUB'))).toEqual(['clubless', 'gone']);
      expect(names(await list(admin.auth, '?status=REMOVED'))).toEqual(['gone']);
    });

    it('leaves out blacklisted, deleted and unfinished accounts, and lists a moved Volunteer once', async () => {
      const { a, b, people } = await setup();
      await prisma.user.update({ where: { id: people.gone }, data: { status: 'BANNED' } });
      await prisma.user.update({ where: { id: people.old }, data: { deletedAt: new Date() } });
      await volunteer('unfinished@example.org', { details: false });
      await prisma.clubMembership.create({ data: { clubId: a.id, userId: people.mid, status: 'LEFT' } });
      const all = await list(admin.auth);
      expect(names(all)).toEqual(['paused', 'mid']);
      expect(names(await list(admin.auth, '?status=NO_CLUB'))).toEqual(['clubless']);
      expect(all.items[1].club?.name).toBe(b.name);
    });

    it('other roles see only their own clubs', async () => {
      const { b } = await setup();
      const dd = await portalUser('dd@example.org', { roles: [{ scope: 'DISTRICT', scopeId: colombo.id }] });
      const leader = await portalUser('lead@example.org', { roles: [{ scope: 'CLUB', scopeId: b.id }] });
      const none = await portalUser('none@example.org');
      expect(names(await list(dd.auth))).toEqual(['paused', 'old']);
      expect(names(await list(leader.auth))).toEqual(['mid']);
      expect(names(await list(leader.auth, '?status=REMOVED'))).toEqual([]);
      expect((await list(none.auth)).total).toBe(0);
      await request(app).get('/portal/volunteers?status=NO_CLUB').set(dd.auth).expect(403);
      await request(app).get('/portal/volunteers').expect(401);
    });

    it('summary counts match the list for each role', async () => {
      const { a, people } = await setup();
      await prisma.bonusPoints.create({ data: { userId: people.old, clubId: a.id, points: 420, reason: 'Design work', status: 'ADDED', createdById: admin.id } });
      const dd = await portalUser('dd@example.org', { roles: [{ scope: 'DISTRICT', scopeId: gampaha.id }] });
      const summary = async (auth: Record<string, string>) => (await request(app).get('/portal/volunteers/summary').set(auth).expect(200)).body;
      expect(await summary(admin.auth)).toEqual({ total: 3, active: 2, verified: 0, noClub: 2, closeToNextLevel: 1 });
      expect(await summary(dd.auth)).toEqual({ total: 1, active: 1, verified: 0, noClub: null, closeToNextLevel: 0 });
    });
  });
});
