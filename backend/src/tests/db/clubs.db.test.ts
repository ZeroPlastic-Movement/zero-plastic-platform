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

  it('university club: request, leaders approve or reject with a reason', async () => {
    const uni = await createClub(admin.auth, { districtId: colombo.id, type: 'UNIVERSITY', name: 'UoC Club', university: 'University of Colombo' });
    const leader = await portalUser('lead@example.org', { roles: [{ scope: 'CLUB', scopeId: uni.id, title: 'President' }] });
    const v1 = await volunteer('v1@example.org');
    const v2 = await volunteer('v2@example.org');

    expect((await request(app).post(`/clubs/${uni.id}/join`).set(v1.auth).send({})).status).toBe(400);
    const req1 = await request(app).post(`/clubs/${uni.id}/join`).set(v1.auth).send({ faculty: 'Science', studyYear: 2, universityEmail: 'v1@cmb.ac.lk' });
    expect(req1.status).toBe(202);
    expect(req1.body.status).toBe('PENDING');
    expect((await request(app).get('/clubs/me/state').set(v1.auth)).body.state).toBe('PENDING');
    const req2 = await request(app).post(`/clubs/${uni.id}/join`).set(v2.auth).send({ faculty: 'Arts', studyYear: 1 });

    const waiting = await request(app).get(`/portal/clubs/${uni.id}/volunteers`).query({ status: 'PENDING' }).set(leader.auth);
    expect(waiting.body.approvalsWaiting).toBe(2);
    expect(waiting.body.items[0]).toEqual(expect.objectContaining({ faculty: 'Science', studyYear: 2, universityEmail: 'v1@cmb.ac.lk' }));

    await request(app).post(`/portal/clubs/${uni.id}/volunteers/${req1.body.membershipId}/approve`).set(leader.auth).expect(204);
    expect((await request(app).post(`/portal/clubs/${uni.id}/volunteers/${req1.body.membershipId}/approve`).set(leader.auth)).status).toBe(409);
    expect((await request(app).get('/clubs/me/state').set(v1.auth)).body.state).toBe('ACTIVE');

    expect((await request(app).post(`/portal/clubs/${uni.id}/volunteers/${req2.body.membershipId}/reject`).set(leader.auth).send({})).status).toBe(400);
    await request(app)
      .post(`/portal/clubs/${uni.id}/volunteers/${req2.body.membershipId}/reject`)
      .set(leader.auth)
      .send({ reason: 'Not a student here' })
      .expect(204);
    const rejected = await request(app).get('/clubs/me/state').set(v2.auth);
    expect(rejected.body.state).toBe('REJECTED');
    expect(rejected.body.lastDecision.reason).toBe('Not a student here');
  });

  it('a volunteer can cancel a waiting request and then pick another club', async () => {
    const uni = await createClub(admin.auth, { districtId: colombo.id, type: 'UNIVERSITY', name: 'U', university: 'U' });
    const club = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'D' });
    const v = await volunteer('v@example.org');
    await request(app).post(`/clubs/${uni.id}/join`).set(v.auth).send({ faculty: 'Arts', studyYear: 1 }).expect(202);
    expect((await request(app).post(`/clubs/${club.id}/join`).set(v.auth).send({})).status).toBe(409);
    await request(app).delete('/clubs/me/request').set(v.auth).expect(204);
    expect((await request(app).delete('/clubs/me/request').set(v.auth)).status).toBe(404);
    await request(app).post(`/clubs/${club.id}/join`).set(v.auth).send({}).expect(201);
  });

  it('switching: instant to a district club, needs approval to a university club (stays in current club meanwhile)', async () => {
    const a = await createClub(admin.auth, { districtId: colombo.id, type: 'DISTRICT', name: 'A' });
    const b = await createClub(admin.auth, { districtId: gampaha.id, type: 'DISTRICT', name: 'B' });
    const uni = await createClub(admin.auth, { districtId: colombo.id, type: 'UNIVERSITY', name: 'U', university: 'U' });
    const v = await volunteer('v@example.org');

    await request(app).post(`/clubs/${a.id}/join`).set(v.auth).send({}).expect(201);
    await request(app).post(`/clubs/${b.id}/join`).set(v.auth).send({}).expect(201);
    expect((await request(app).get('/clubs/me').set(v.auth)).body.name).toBe('B');
    expect(await prisma.clubMembership.count({ where: { userId: v.id, status: 'LEFT' } })).toBe(1);

    const req = await request(app).post(`/clubs/${uni.id}/join`).set(v.auth).send({ faculty: 'Law', studyYear: 3 });
    const state = (await request(app).get('/clubs/me/state').set(v.auth)).body;
    expect(state.state).toBe('ACTIVE');
    expect(state.pendingRequest.clubName).toBe('U');

    const quick = await request(app).get(`/portal/clubs/${uni.id}/volunteers`).query({ status: 'PENDING' }).set(admin.auth);
    expect(quick.body.items[0].previousClubName).toBe('B');
    await request(app).post(`/portal/clubs/${uni.id}/volunteers/${req.body.membershipId}/approve`).set(admin.auth).expect(204);
    expect((await request(app).get('/clubs/me').set(v.auth)).body.name).toBe('U');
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
      const req = (await request(app).post(`/clubs/${uni.id}/join`).set(member.auth).send({ faculty: 'A', studyYear: 1 })).body;
      await request(app).post(`/portal/clubs/${uni.id}/volunteers/${req.membershipId}/approve`).set(dd.auth).expect(204);
      await request(app).post(`/clubs/${uni.id}/join`).set(applicant.auth).send({ faculty: 'A', studyYear: 1 }).expect(202);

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
});
