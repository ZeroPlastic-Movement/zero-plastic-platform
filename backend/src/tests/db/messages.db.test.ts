jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

describeDb('Chapter messages (database)', () => {
  let club: { id: string; districtId: string };
  let other: { id: string };
  let leader: Auth;
  let coordinator: Auth;
  let otherLeader: Auth;
  let admin: Auth;
  let vols: { id: string; auth: Auth }[];
  let outsider: { id: string; auth: Auth };

  const portal = async (email: string, roles: object[], isSuperAdmin = false) => {
    const u = await prisma.portalUser.create({ data: { email, name: email.split('@')[0], isSuperAdmin, roles: { create: roles as never } } });
    return { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: isSuperAdmin })}` } as Auth;
  };
  const volunteer = async (email: string, clubId: string) => {
    const u = await prisma.user.create({ data: { email, detailsCompletedAt: new Date(), profile: { create: { name: email } } } });
    await prisma.clubMembership.create({ data: { clubId, userId: u.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  };
  const inbox = async (v: { auth: Auth }) => (await request(app).get('/notifications').set(v.auth)).body.items as Array<{ type: string; title: string; link: string }>;

  beforeEach(async () => {
    await resetDatabase();
    const d = await prisma.district.create({ data: { name: 'Colombo' } });
    club = await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Colombo North' } });
    other = await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Colombo South' } });
    leader = await portal('lead@example.org', [{ scope: 'CLUB', scopeId: club.id, title: 'President', isClubAdmin: true }]);
    coordinator = await portal('coord@example.org', [{ scope: 'CLUB', scopeId: club.id, title: 'Coordinator', isCoordinator: true }]);
    otherLeader = await portal('lead2@example.org', [{ scope: 'CLUB', scopeId: other.id }]);
    admin = await portal('admin@example.org', [], true);
    vols = [await volunteer('a@example.org', club.id), await volunteer('b@example.org', club.id)];
    outsider = await volunteer('c@example.org', other.id);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('in-app message goes to the chapter at once; never to another chapter', async () => {
    const res = await request(app).post(`/portal/clubs/${club.id}/messages`).set(leader).send({ title: 'Meeting', body: 'Saturday 10am', audience: 'ALL' }).expect(201);
    expect(res.body).toMatchObject({ status: 'SENT', recipients: 2, push: false });
    expect((await inbox(vols[0]))[0]).toMatchObject({ type: 'CLUB_MESSAGE', title: 'Meeting', link: `message:${res.body.id}` });
    expect(await inbox(outsider)).toHaveLength(0);
    // Full message for a Volunteer who got it, not for others.
    const unread = async () => (await request(app).get('/notifications').set(vols[0].auth)).body.unread;
    const before = await unread();
    await request(app).get(`/notifications/messages/${res.body.id}`).set(vols[0].auth).expect(200);
    // Opening the full message (e.g. from the phone alert) marks it read.
    expect(await unread()).toBe(before - 1);
    expect((await request(app).get(`/notifications/messages/${res.body.id}`).set(outsider.auth)).status).toBe(404);
    // Another chapter's leader can't send for this chapter.
    expect((await request(app).post(`/portal/clubs/${club.id}/messages`).set(otherLeader).send({ title: 'x', body: 'y', audience: 'ALL' })).status).toBe(403);
  });

  it('going-to-a-project audience only reaches that project’s Volunteers from this chapter', async () => {
    const p = await prisma.project.create({
      data: { clubId: club.id, title: 'Beach', status: 'APPROVED', startAt: new Date(Date.now() + 3 * DAY), durationMinutes: 120, format: 'IN_PERSON', createdById: (await prisma.portalUser.findFirstOrThrow()).id },
    });
    await prisma.rsvp.create({ data: { projectId: p.id, userId: vols[0].id, status: 'GOING' } });
    await prisma.rsvp.create({ data: { projectId: p.id, userId: vols[1].id, status: 'CANT_GO' } });
    await prisma.rsvp.create({ data: { projectId: p.id, userId: outsider.id, status: 'GOING' } });
    const preview = await request(app).get(`/portal/clubs/${club.id}/messages/audience?audience=GOING&projectId=${p.id}`).set(leader).expect(200);
    expect(preview.body.recipients).toBe(1);
    expect((await request(app).post(`/portal/clubs/${club.id}/messages`).set(leader).send({ title: 'x', body: 'y', audience: 'GOING' })).status).toBe(400);
    const res = await request(app).post(`/portal/clubs/${club.id}/messages`).set(leader).send({ title: 'Bring gloves', body: 'See you', audience: 'GOING', projectId: p.id }).expect(201);
    expect(res.body.recipients).toBe(1);
    expect(await inbox(vols[1])).toHaveLength(0);
    expect(await inbox(outsider)).toHaveLength(0);
  });

  it('push waits for the coordinator; approve sends, reject tells the leaders', async () => {
    const res = await request(app).post(`/portal/clubs/${club.id}/messages`).set(leader).send({ title: 'Big day', body: 'Join us', audience: 'ALL', push: true }).expect(201);
    expect(res.body).toMatchObject({ status: 'WAITING_APPROVAL', recipients: 0 });
    expect(await inbox(vols[0])).toHaveLength(0);
    // The coordinator is told and sees it waiting; the leader can't approve.
    const bell = await request(app).get('/portal/notifications').set(coordinator).expect(200);
    expect(bell.body.items[0]).toMatchObject({ type: 'MESSAGE_APPROVAL', needsAction: true });
    const queue = await request(app).get('/portal/message-approvals').set(coordinator).expect(200);
    expect(queue.body).toHaveLength(1);
    expect(queue.body[0].recipientsNow).toBe(2);
    expect((await request(app).get('/portal/message-approvals').set(otherLeader)).body).toHaveLength(0);
    expect((await request(app).post(`/portal/messages/${res.body.id}/approve`).set(leader)).status).toBe(403);
    const ok = await request(app).post(`/portal/messages/${res.body.id}/approve`).set(coordinator).expect(200);
    expect(ok.body).toMatchObject({ status: 'SENT', recipients: 2, reviewedBy: 'coord' });
    expect((await inbox(vols[1]))[0].title).toBe('Big day');
    expect((await request(app).post(`/portal/messages/${res.body.id}/approve`).set(coordinator)).status).toBe(409);

    const second = await request(app).post(`/portal/clubs/${club.id}/messages`).set(leader).send({ title: 'Again', body: 'Hi', audience: 'ALL', push: true }).expect(201);
    await request(app).post(`/portal/messages/${second.body.id}/reject`).set(coordinator).send({ reason: 'Too many pushes this week' }).expect(200);
    const leaderBell = await request(app).get('/portal/notifications').set(leader).expect(200);
    expect(leaderBell.body.items[0]).toMatchObject({ type: 'MESSAGE_REVIEWED', title: 'Push message not approved' });
    const list = await request(app).get(`/portal/clubs/${club.id}/messages`).set(leader).expect(200);
    expect(list.body).toMatchObject({ canSend: true, canApprove: false, coordinators: ['coord'] });
    expect(list.body.items.map((m: { status: string }) => m.status)).toEqual(['REJECTED', 'SENT']);
  });

  it('coordinator push goes straight out; no coordinator means the super admin approves', async () => {
    const own = await request(app).post(`/portal/clubs/${club.id}/messages`).set(coordinator).send({ title: 'From coord', body: 'Hi', audience: 'ALL', push: true }).expect(201);
    expect(own.body.status).toBe('SENT');
    const res = await request(app).post(`/portal/clubs/${other.id}/messages`).set(otherLeader).send({ title: 'South news', body: 'Hi', audience: 'ALL', push: true }).expect(201);
    expect(res.body.status).toBe('WAITING_APPROVAL');
    const bell = await request(app).get('/portal/notifications').set(admin).expect(200);
    expect(bell.body.items[0].type).toBe('MESSAGE_APPROVAL');
    await request(app).post(`/portal/messages/${res.body.id}/approve`).set(admin).expect(200);
    expect((await inbox(outsider))[0].title).toBe('South news');
  });
});
