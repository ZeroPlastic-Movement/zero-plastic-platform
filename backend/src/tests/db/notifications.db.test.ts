const sendEmail = jest.fn(async () => undefined);
jest.mock('../../config/mailer', () => ({ sendEmail }));
const sendApns = jest.fn(async (tokens: string[]) => ({ sent: tokens.length, deadTokens: [] as string[] }));
jest.mock('../../config/apns', () => ({ sendApns }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

const project = {
  title: 'Beach clean-up',
  coverUrl: 'https://media.example.org/c.jpg',
  description: 'Clean the beach',
  format: 'IN_PERSON',
  sdgGoals: [14],
  startAt: new Date(Date.now() + 10 * DAY).toISOString(),
  durationMinutes: 180,
  locationName: 'Mount Lavinia beach',
  latitude: 6.838,
  longitude: 79.863,
  checkInRadiusM: 100,
  expectedParticipants: 40,
};

describeDb('Notifications (database)', () => {
  let club: { id: string; districtId: string };
  let leader: { id: string; auth: Auth };
  let dd: { id: string; auth: Auth };
  let volunteer: { id: string; auth: Auth };

  async function portalUser(email: string, scope: 'CLUB' | 'DISTRICT', scopeId: string) {
    const u = await prisma.portalUser.create({ data: { email, name: email.split('@')[0], roles: { create: [{ scope, scopeId }] } } });
    return { id: u.id, auth: { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: false })}` } as Auth };
  }

  beforeEach(async () => {
    await resetDatabase();
    sendEmail.mockClear();
    sendApns.mockClear();
    const district = await prisma.district.create({ data: { name: 'Colombo' } });
    club = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo North' } });
    leader = await portalUser('lead@example.org', 'CLUB', club.id);
    dd = await portalUser('dd@example.org', 'DISTRICT', district.id);
    const user = await prisma.user.create({ data: { email: 'v@example.org', detailsCompletedAt: new Date(), profile: { create: { name: 'Vee' } } } });
    await prisma.clubMembership.create({ data: { clubId: club.id, userId: user.id, status: 'ACTIVE', joinedAt: new Date() } });
    volunteer = { id: user.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, roles: [] })}` } };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('project review alerts the DD, the leaders and the Volunteers; email for those who pick it', async () => {
    await request(app).put('/portal/me/notification-channel').set(dd.auth).send({ channel: 'EMAIL' }).expect(200);
    const p = (await request(app).post("/portal/projects").set(leader.auth).send({ clubId: club.id, ...project }).expect(201)).body;
    await request(app).post(`/portal/projects/${p.id}/submit`).set(leader.auth).expect(200);

    let bell = await request(app).get('/portal/notifications').set(dd.auth).expect(200);
    expect(bell.body).toMatchObject({ unread: 1, needsAction: 1 });
    expect(bell.body.items[0]).toMatchObject({ type: 'PROJECT_SUBMITTED', needsAction: true, link: `/projects/view/?id=${p.id}` });
    expect(sendEmail).toHaveBeenCalledWith('dd@example.org', 'New project sent for review', expect.stringContaining('/projects/view/?id='));

    await request(app).post(`/portal/projects/${p.id}/approve`).set(dd.auth).expect(200);
    const lead = await request(app).get('/portal/notifications').set(leader.auth).expect(200);
    expect(lead.body.items[0]).toMatchObject({ type: 'PROJECT_REVIEWED', title: 'Project approved', needsAction: false });
    const mine = await request(app).get('/notifications').set(volunteer.auth).expect(200);
    expect(mine.body.items[0]).toMatchObject({ type: 'NEW_PROJECT', link: `project:${p.id}` });

    // Needs action filter and read.
    const action = await request(app).get('/portal/notifications?filter=action').set(dd.auth).expect(200);
    expect(action.body.items).toHaveLength(1);
    await request(app).post(`/portal/notifications/${action.body.items[0].id}/read`).set(dd.auth).expect(204);
    bell = await request(app).get('/portal/notifications').set(dd.auth).expect(200);
    expect(bell.body).toMatchObject({ unread: 0, needsAction: 0 });
    // Someone else's notification is not found.
    expect((await request(app).post(`/portal/notifications/${action.body.items[0].id}/read`).set(leader.auth)).status).toBe(404);
    await request(app).post('/notifications/read-all').set(volunteer.auth).expect(204);
    expect((await request(app).get('/notifications').set(volunteer.auth)).body.unread).toBe(0);
  });

  it('chapter switches: only its leaders edit; an alert switched off is not sent', async () => {
    const alerts = await request(app).get(`/portal/clubs/${club.id}/alerts`).set(leader.auth).expect(200);
    expect(alerts.body.canEdit).toBe(true);
    // District club: the university-only student ID alert is hidden.
    expect(alerts.body.alerts.map((a: { type: string }) => a.type)).not.toContain('STUDENT_ID_WAITING');
    expect((await request(app).get(`/portal/clubs/${club.id}/alerts`).set(dd.auth)).body.canEdit).toBe(false);
    expect((await request(app).put(`/portal/clubs/${club.id}/alerts`).set(dd.auth).send({ type: 'GEM_CLAIM_NEW', on: false })).status).toBe(403);
    expect((await request(app).put(`/portal/clubs/${club.id}/alerts`).set(leader.auth).send({ type: 'NOPE', on: false })).status).toBe(400);
    const off = await request(app).put(`/portal/clubs/${club.id}/alerts`).set(leader.auth).send({ type: 'GEM_CLAIM_NEW', on: false }).expect(200);
    expect(off.body.alerts.find((a: { type: string }) => a.type === 'GEM_CLAIM_NEW').on).toBe(false);

    await request(app)
      .post('/gems/claims')
      .set(volunteer.auth)
      .send({ title: 'Helped', description: 'Sorted plastics', happenedOn: new Date().toISOString().slice(0, 10), photoUrls: ['https://media.example.org/k.jpg'] })
      .expect(201);
    expect((await request(app).get('/portal/notifications').set(leader.auth)).body.unread).toBe(0);

    await request(app).put(`/portal/clubs/${club.id}/alerts`).set(leader.auth).send({ type: 'GEM_CLAIM_NEW', on: true }).expect(200);
    const claim = (
      await request(app)
        .post('/gems/claims')
        .set(volunteer.auth)
        .send({ title: 'Helped again', description: 'Sorted plastics', happenedOn: new Date().toISOString().slice(0, 10), photoUrls: ['https://media.example.org/k.jpg'] })
        .expect(201)
    ).body;
    const bell = await request(app).get('/portal/notifications').set(leader.auth).expect(200);
    expect(bell.body.items[0]).toMatchObject({ type: 'GEM_CLAIM_NEW', link: `/gems/review/?id=${claim.id}`, needsAction: true });

    // Approve sends the Volunteer an update; undo takes it back.
    await request(app).post(`/portal/gem-claims/${claim.id}/approve`).set(leader.auth).send({ gems: 2 }).expect(200);
    expect((await request(app).get('/notifications').set(volunteer.auth)).body.items[0]).toMatchObject({ type: 'GEM_CLAIM_UPDATE', title: 'You got 2 gems' });
    await request(app).post(`/portal/gem-claims/${claim.id}/undo`).set(leader.auth).expect(200);
    expect((await request(app).get('/notifications').set(volunteer.auth)).body.items).toHaveLength(0);
  });

  it('a chapter push reaches the phones of Volunteers who never changed their switches, not those who turned it off', async () => {
    const coordinator = await prisma.portalUser.create({
      data: { email: 'co@example.org', name: 'Co', roles: { create: [{ scope: 'CLUB', scopeId: club.id, isCoordinator: true }] } },
    });
    const auth = { Authorization: `Bearer ${signPortalAccessToken({ sub: coordinator.id, superAdmin: false })}` };
    await request(app).post('/notifications/push-token').set(volunteer.auth).send({ token: 'apns-token-1234567890', platform: 'ios' }).expect(204);
    const send = () => request(app).post(`/portal/clubs/${club.id}/messages`).set(auth).send({ title: 'Hello', body: 'News', audience: 'ALL', push: true }).expect(201);

    await send();
    expect(sendApns).toHaveBeenCalledWith(['apns-token-1234567890'], expect.objectContaining({ title: 'Hello' }));

    sendApns.mockClear();
    await prisma.user.update({ where: { id: volunteer.id }, data: { pushOff: ['CLUB_MESSAGE'] } });
    await send();
    expect(sendApns).not.toHaveBeenCalled();
  });

  it('Volunteer phone switches: cancellations stay on; push tokens are saved', async () => {
    const s = await request(app).get('/notifications/settings').set(volunteer.auth).expect(200);
    expect(s.body.alerts.find((a: { type: string }) => a.type === 'PROJECT_CANCELLED')).toMatchObject({ on: true, locked: true });
    expect((await request(app).put('/notifications/settings').set(volunteer.auth).send({ type: 'PROJECT_CANCELLED', on: false })).status).toBe(400);
    const off = await request(app).put('/notifications/settings').set(volunteer.auth).send({ type: 'POINTS_ADDED', on: false }).expect(200);
    expect(off.body.alerts.find((a: { type: string }) => a.type === 'POINTS_ADDED').on).toBe(false);
    await request(app).post('/notifications/push-token').set(volunteer.auth).send({ token: 'fcm-token-1234567890', platform: 'android' }).expect(204);
    expect(await prisma.pushToken.count({ where: { userId: volunteer.id } })).toBe(1);
    await request(app).delete('/notifications/push-token').set(volunteer.auth).send({ token: 'fcm-token-1234567890' }).expect(204);
    expect(await prisma.pushToken.count()).toBe(0);
  });

  it('district switches are for the district team', async () => {
    expect((await request(app).get(`/portal/districts/${club.districtId}/alerts`).set(leader.auth)).status).toBe(403);
    const res = await request(app).put(`/portal/districts/${club.districtId}/alerts`).set(dd.auth).send({ type: 'PROJECT_SUBMITTED', on: false }).expect(200);
    expect(res.body.alerts.find((a: { type: string }) => a.type === 'PROJECT_SUBMITTED').on).toBe(false);
  });
});
