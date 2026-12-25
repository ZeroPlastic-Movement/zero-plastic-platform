jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));
jest.mock('../../config/push', () => ({ sendFcm: jest.fn(async (tokens: string[]) => ({ sent: tokens.length, deadTokens: [] })) }));
jest.mock('../../config/apns', () => ({ sendApns: jest.fn(async (tokens: string[]) => ({ sent: tokens.length - 1, deadTokens: tokens.slice(0, 1) })) }));

import { randomUUID } from 'crypto';
import request from 'supertest';
import app from '../../app';
import { sendApns } from '../../config/apns';
import { sendFcm } from '../../config/push';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;

describeDb('Messages to every Volunteer (database)', () => {
  let admin: Auth;
  let others: Record<string, Auth>;

  const portal = async (email: string, roles: object[], isSuperAdmin = false) => {
    const u = await prisma.portalUser.create({ data: { email, name: email.split('@')[0], isSuperAdmin, roles: { create: roles as never } } });
    // The token always claims super admin: the API must look at the account itself.
    return { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: true })}` } as Auth;
  };
  const volunteer = async (name: string, phones: { token: string; platform: string }[], data: object = {}) => {
    const u = await prisma.user.create({ data: { email: `${name}@example.org`, profile: { create: { name } }, pushTokens: { create: phones }, ...data } });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  };
  const inbox = async (v: { auth: Auth }) => (await request(app).get('/notifications').set(v.auth).expect(200)).body;
  const list = async () => (await request(app).get('/portal/admin/messages').set(admin).expect(200)).body;
  const finished = async () => {
    for (let i = 0; i < 50; i++) {
      const page = await list();
      if (page.items[0]?.pushDoneAt) return page;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('phone alerts never finished');
  };

  beforeEach(async () => {
    await resetDatabase();
    jest.clearAllMocks();
    const d = await prisma.district.create({ data: { name: 'Colombo' } });
    const club = await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Colombo North' } });
    admin = await portal('admin@example.org', [], true);
    others = {
      national: await portal('national@example.org', [{ scope: 'NATIONAL' }]),
      director: await portal('dd@example.org', [{ scope: 'DISTRICT', scopeId: d.id }]),
      coordinator: await portal('coord@example.org', [{ scope: 'CLUB', scopeId: club.id, isCoordinator: true }]),
    };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('only a super admin can see or send them', async () => {
    const v = await volunteer('a', [{ token: 'and-a', platform: 'android' }]);
    const send = (auth: Auth) => request(app).post('/portal/admin/messages').set(auth).send({ id: randomUUID(), title: 'Hi', body: 'All' });
    for (const auth of Object.values(others)) {
      expect((await request(app).get('/portal/admin/messages').set(auth)).status).toBe(403);
      expect((await send(auth)).status).toBe(403);
    }
    expect((await send(v.auth)).status).toBe(401);
    expect((await send({})).status).toBe(401);
    expect(await prisma.clubMessage.count()).toBe(0);
    expect(sendFcm).not.toHaveBeenCalled();
  });

  it('reaches every active Volunteer once: in the list, and on phones with the alert on', async () => {
    const android = await volunteer('android', [{ token: 'and-1', platform: 'android' }]);
    const iphone = await volunteer('iphone', [{ token: 'ios-1', platform: 'ios' }, { token: 'ios-2', platform: 'ios' }]);
    const muted = await volunteer('muted', [{ token: 'and-2', platform: 'android' }]);
    await request(app).put('/notifications/settings').set(muted.auth).send({ type: 'MOVEMENT_MESSAGE', on: false }).expect(200);
    const noPhone = await volunteer('nophone', []);
    const banned = await volunteer('banned', [{ token: 'and-3', platform: 'android' }], { status: 'BANNED' });
    const deleted = await volunteer('deleted', [{ token: 'and-4', platform: 'android' }], { deletedAt: new Date() });

    expect((await list()).reach).toEqual({ volunteers: 4, withPhone: 2 });
    const id = randomUUID();
    const message = { id, title: ' Big news ', body: 'The new app is here' };
    const res = await request(app).post('/portal/admin/messages').set(admin).send(message).expect(201);
    expect(res.body).toMatchObject({ id, title: 'Big news', recipients: 4, createdBy: 'admin' });
    // The same message can't go out twice.
    expect((await request(app).post('/portal/admin/messages').set(admin).send(message)).status).toBe(409);

    expect((await finished()).items).toEqual([expect.objectContaining({ id, recipients: 4, pushPhones: 3, pushAccepted: 2 })]);
    const alert = { title: 'Big news', body: 'The new app is here', link: `message:${id}` };
    expect(sendFcm).toHaveBeenCalledTimes(1);
    expect(sendFcm).toHaveBeenCalledWith(['and-1'], alert);
    expect(sendApns).toHaveBeenCalledTimes(1);
    expect((sendApns as jest.Mock).mock.calls[0][0].sort()).toEqual(['ios-1', 'ios-2']);
    expect(await prisma.pushToken.count()).toBe(5); // the phone Apple reported as gone is forgotten

    for (const v of [android, iphone, muted, noPhone]) {
      const page = await inbox(v);
      expect(page).toMatchObject({ unread: 1, items: [{ type: 'MOVEMENT_MESSAGE', ...alert }] });
    }
    for (const v of [banned, deleted]) expect(await prisma.notification.count({ where: { userId: v.id } })).toBe(0);

    // Tapping it opens the full message, from the movement, and marks it read.
    const full = await request(app).get(`/notifications/messages/${id}`).set(android.auth).expect(200);
    expect(full.body).toMatchObject({ title: 'Big news', club: { name: 'ZeroPlastic National Movement' }, project: null });
    expect((await inbox(android)).unread).toBe(0);
    const late = await volunteer('late', []);
    await request(app).get(`/notifications/messages/${id}`).set(late.auth).expect(404);
  });

  it('stays out of the chapter message lists and approvals', async () => {
    await volunteer('a', []);
    const { body } = await request(app).post('/portal/admin/messages').set(admin).send({ id: randomUUID(), title: 'Hi', body: 'All' }).expect(201);
    await finished();
    expect((await request(app).get('/portal/message-approvals').set(admin).expect(200)).body).toEqual([]);
    expect((await request(app).post(`/portal/messages/${body.id}/approve`).set(admin)).status).toBe(404);
    const audit = await request(app).get('/portal/admin/audit').set(admin).expect(200);
    expect(JSON.stringify(audit.body)).toContain('Sent a message to all Volunteers');
  });
});
