jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase, resetGemTable } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

const asUser = (id: string): Auth => ({ Authorization: `Bearer ${signAccessToken({ sub: id, roles: [] })}` });

describeDb('Invite a friend, my projects and leaderboards (database)', () => {
  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('invite a friend', () => {
    beforeEach(async () => {
      await resetDatabase();
      await resetGemTable();
    });

    async function newUser(email: string, opts: { done?: boolean; daysOld?: number } = {}) {
      const u = await prisma.user.create({
        data: {
          email,
          createdAt: new Date(Date.now() - (opts.daysOld ?? 0) * DAY),
          detailsCompletedAt: opts.done ? new Date() : null,
          profile: { create: { name: email.split('@')[0] } },
        },
      });
      return { id: u.id, auth: asUser(u.id) };
    }
    const details = (phone: string, extra: object = {}) => ({ name: 'Nimal Perera', phone, birthday: '2001-04-05', ...extra });

    it('the inviter earns gems once the friend finishes their first verified activity', async () => {
      const amaya = await newUser('amaya@example.org', { done: true });
      const invite = await request(app).get('/users/me/invite').set(amaya.auth).expect(200);
      expect(invite.body.code).toMatch(/^[A-Z2-9]{8}$/);
      expect(invite.body.whatsappUrl).toContain('https://wa.me/?text=');
      expect(decodeURIComponent(invite.body.whatsappUrl)).toContain(invite.body.code);
      expect(invite.body).toMatchObject({ gemsPerFriend: 25, qrPayload: invite.body.code, link: null, facebookUrl: null });
      // The code stays the same.
      expect((await request(app).get('/users/me/invite').set(amaya.auth)).body.code).toBe(invite.body.code);

      // Own code and unknown codes are refused.
      expect((await request(app).post('/users/me/invite-code').set(amaya.auth).send({ code: invite.body.code })).status).toBe(400);
      const nimal = await newUser('nimal@example.org');
      expect((await request(app).post('/users/me/invite-code').set(nimal.auth).send({ code: 'ZZZZZZZZ' })).status).toBe(404);

      const used = await request(app).post('/users/me/invite-code').set(nimal.auth).send({ code: invite.body.code.toLowerCase() }).expect(200);
      expect(used.body.invitedBy).toBe('amaya');
      expect((await request(app).post('/users/me/invite-code').set(nimal.auth).send({ code: invite.body.code })).status).toBe(409);
      let mine = (await request(app).get('/users/me/invite').set(amaya.auth)).body;
      expect(mine.friends).toEqual([expect.objectContaining({ status: 'SIGNING_UP', gems: 0 })]);

      // Signing up alone earns nothing yet.
      await request(app).post('/users/me/details').set(nimal.auth).send(details('+94771110001')).expect(200);
      mine = (await request(app).get('/users/me/invite').set(amaya.auth)).body;
      expect(mine.gemsEarned).toBe(0);
      expect(mine.friends[0]).toMatchObject({ status: 'WAITING_FIRST_ACTIVITY', gems: 0 });

      // The friend's first approved gem claim is their first verified activity.
      const district = await prisma.district.create({ data: { name: 'Colombo' } });
      const club = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo District Club' } });
      await prisma.clubMembership.create({ data: { clubId: club.id, userId: nimal.id, status: 'ACTIVE', joinedAt: new Date() } });
      const lead = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead', roles: { create: [{ scope: 'CLUB', scopeId: club.id }] } } });
      const claim = await request(app)
        .post('/gems/claims')
        .set(nimal.auth)
        .send({ title: 'Beach bags', description: 'Picked up bags', happenedOn: new Date().toISOString().slice(0, 10), photoUrls: ['https://x.org/a.jpg'] })
        .expect(201);
      await request(app)
        .post(`/portal/gem-claims/${claim.body.id}/approve`)
        .set({ Authorization: `Bearer ${signPortalAccessToken({ sub: lead.id, superAdmin: false })}` })
        .send({ gems: 2 })
        .expect(200);
      mine = (await request(app).get('/users/me/invite').set(amaya.auth)).body;
      expect(mine.gemsEarned).toBe(25);
      expect(mine.friends[0]).toMatchObject({ status: 'GEMS_ADDED', gems: 25, name: 'Nimal Perera' });
      const gems = (await request(app).get('/gems').set(amaya.auth)).body;
      expect(gems.totalGems).toBe(50);
      // Newest first: the welcome bonus came when the Volunteer opened their gems.
      expect(gems.history).toEqual([expect.objectContaining({ title: 'Welcome bonus', gems: 25 }), expect.objectContaining({ kind: 'INVITE', gems: 25, title: 'Recruited Nimal Perera' })]);
      expect(await prisma.notification.count({ where: { userId: amaya.id, type: 'INVITE_GEMS' } })).toBe(1);
      // The gem table shows the referral activity as done.
      const acts = (await request(app).get('/gems/activities').set(amaya.auth)).body;
      expect(acts.activities.find((a: { key: string }) => a.key === 'REFERRAL')).toMatchObject({ gems: 25, timesDone: 1, done: true });

      // The code can also be given with the details; a bad code saves nothing.
      const kasun = await newUser('kasun@example.org');
      expect((await request(app).post('/users/me/details').set(kasun.auth).send(details('+94771110002', { inviteCode: 'ZZZZZZZZ' }))).status).toBe(404);
      expect((await prisma.user.findUnique({ where: { id: kasun.id } }))!.detailsCompletedAt).toBeNull();
      await request(app).post('/users/me/details').set(kasun.auth).send(details('+94771110002', { inviteCode: invite.body.code })).expect(200);
      expect((await request(app).get('/users/me/invite').set(amaya.auth)).body.friends).toHaveLength(2);

      // Too late for an old account.
      const old = await newUser('old@example.org', { done: true, daysOld: 20 });
      expect((await request(app).post('/users/me/invite-code').set(old.auth).send({ code: invite.body.code })).status).toBe(400);
    });
  });

  describe('my projects and leaderboards (demo data)', () => {
    let volunteerId: string;
    beforeAll(async () => {
      await resetDatabase();
      const admin = await prisma.portalUser.create({ data: { email: 'admin@example.org', name: 'Admin', isSuperAdmin: true } });
      await request(app)
        .post('/portal/admin/demo-data')
        .set({ Authorization: `Bearer ${signPortalAccessToken({ sub: admin.id, superAdmin: true })}` })
        .expect(201);
      // The demo Volunteer with the most added points.
      const top = await prisma.pointsEntry.groupBy({ by: ['userId'], _sum: { points: true }, orderBy: { _sum: { points: 'desc' } }, take: 1 });
      volunteerId = top[0].userId;
    });

    it('lists projects with check-in, check-out, time and points', async () => {
      const res = await request(app).get('/users/me/projects').set(asUser(volunteerId)).expect(200);
      const added = res.body.items.filter((i: { points: { status: string } | null }) => i.points?.status === 'ADDED');
      expect(added.length).toBeGreaterThan(0);
      expect(added[0].attendance.minutes).toBeGreaterThan(0);
      expect(res.body.summary.projectsAttended).toBeGreaterThan(0);
      for (const i of res.body.items) expect(JSON.stringify(i)).not.toMatch(/plastic/i);
      const past = await request(app).get('/users/me/projects?when=PAST').set(asUser(volunteerId)).expect(200);
      expect(past.body.items.every((i: { upcoming: boolean }) => !i.upcoming)).toBe(true);
      const attended = res.body.items.find((i: { attendance: { checkedInAt: string | null } | null }) => i.attendance?.checkedInAt);
      expect(attended).toBeDefined();
    });

    it('shows chapter, network and gem leaderboards for the year', async () => {
      const year = new Date(Date.now() + 330 * 60 * 1000).getUTCFullYear();
      const board = (y: number) => request(app).get(`/users/me/leaderboards?year=${y}`).set(asUser(volunteerId)).expect(200);
      // Points count in the year of the work: the demo camp that puts this Volunteer first was 70 days ago.
      const camp = await prisma.project.findFirstOrThrow({ where: { title: 'Demo: 3-day coastal clean-up camp' } });
      const res = await board(new Date(camp.startAt!.getTime() + 330 * 60 * 1000).getUTCFullYear());
      expect(res.body.network.top[0]).toMatchObject({ rank: 1, isMe: true });
      expect(res.body.network.top.length).toBeLessThanOrEqual(10);
      expect(res.body.chapter.top.length).toBeGreaterThan(0);
      // The demo gems are from the last weeks, which can be in this year or the last.
      const both = [(await board(year)).body, (await board(year - 1)).body];
      expect(both.some((b) => b.gemEarners.top.length > 0 && b.topGemActivities.length > 0)).toBe(true);
      const empty = await request(app).get('/users/me/leaderboards?year=2030').set(asUser(volunteerId)).expect(200);
      expect(empty.body.network.top).toHaveLength(0);
      expect((await request(app).get('/users/me/leaderboards?year=1999').set(asUser(volunteerId))).status).toBe(400);
    });
  });
});
