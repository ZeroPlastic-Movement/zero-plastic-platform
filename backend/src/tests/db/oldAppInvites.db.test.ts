jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));
jest.mock('../../config/bulkMailer', () => ({
  ...jest.requireActual('../../config/bulkMailer'),
  sendBulkEmail: jest.fn(async () => undefined),
}));

import request from 'supertest';
import app from '../../app';
import { BulkEmail, EmailRefused, sendBulkEmail } from '../../config/bulkMailer';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { sendInvites } from '../../services/oldAppInviteService';
import { signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const send = sendBulkEmail as jest.Mock;
const MIN = 60 * 1000;
// 9:00 in Sri Lanka.
const NINE = new Date('2027-01-04T03:30:00Z');
const at = (minutes: number, days = 0) => new Date(NINE.getTime() + minutes * MIN + days * 24 * 60 * MIN);

describeDb('Email to old Volunteers (database)', () => {
  let admin: Auth;
  let national: Auth;

  const portal = async (email: string, isSuperAdmin: boolean) => {
    const u = await prisma.portalUser.create({ data: { email, name: 'Nimal Perera', isSuperAdmin, roles: { create: isSuperAdmin ? [] : [{ scope: 'NATIONAL' }] } } });
    return { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: true })}` } as Auth;
  };
  const old = (id: number, email: string, data: object = {}) => prisma.oldAppVolunteer.create({ data: { id, firstName: 'KAMAL', lastName: 'Silva', email, ...data } });
  const many = (n: number) => prisma.oldAppVolunteer.createMany({ data: Array.from({ length: n }, (_, i) => ({ id: 1000 + i, firstName: 'Amaya', lastName: 'P', email: `person${i}@gmail.com` })) });
  const page = async () => (await request(app).get('/portal/admin/old-app/invites').set(admin).expect(200)).body;
  const start = async () => {
    await request(app).post('/portal/admin/old-app/invites/test').set(admin).expect(200);
    await request(app).put('/portal/admin/old-app/invites').set(admin).send({ on: true }).expect(200);
    // Started before the pretend clock of these tests.
    await prisma.appSetting.update({ where: { key: 'OLD_APP_INVITES' }, data: { value: { on: true, testedAt: 'x', startedAt: '2027-01-01T00:00:00Z' } } });
    send.mockClear();
  };
  const sentTo = () => send.mock.calls.map(([m]: [BulkEmail]) => m.to);

  beforeEach(async () => {
    await resetDatabase();
    send.mockReset().mockResolvedValue(undefined);
    env.bulkEmail.connectionString = 'endpoint=https://x.example/;accesskey=c2VjcmV0';
    env.bulkEmail.from = 'hello@news.example.org';
    admin = await portal('admin@example.org', true);
    national = await portal('national@example.org', false);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('is for the super admin only, and off until started after a test', async () => {
    await old(1, 'amaya@gmail.com');
    await request(app).get('/portal/admin/old-app/invites').set(national).expect(403);
    await request(app).put('/portal/admin/old-app/invites').set(national).send({ on: true }).expect(403);
    await request(app).put('/portal/admin/old-app/invites').set(admin).send({ on: true }).expect(409);
    expect(await sendInvites(NINE)).toBe(0);
    const res = await request(app).post('/portal/admin/old-app/invites/test').set(admin).expect(200);
    expect(res.body).toEqual({ sentTo: 'admin@example.org' });
    expect(sentTo()).toEqual(['admin@example.org']);
    expect(await sendInvites(NINE)).toBe(0);
  });

  it('leaves out bad addresses, people in the app and duplicates, and puts universities last', async () => {
    const user = await prisma.user.create({ data: { email: 'linked@example.org' } });
    await prisma.user.create({ data: { email: 'joined.person@gmail.com' } });
    await old(1, 'uni@arts.pdn.ac.lk');
    await old(2, 'other@yahoo.com');
    await old(3, 'plain@gmail.com');
    await old(4, 'active@gmail.com');
    await old(5, 'joinedperson@gmail.com'); // the same mailbox as an account
    await old(6, 'linked.old@gmail.com', { userId: user.id });
    await old(7, 'wrong@gmial.com');
    await old(8, 'broken@gmail');
    await old(9, 'pla.in@gmail.com'); // registered twice
    await old(10, 'demo@gmail.com');
    await old(11, 'x@arts.pnd.ac.lk');
    await old(12, 'gone@gmail.com', { erasedAt: new Date() });
    await prisma.oldAppProject.create({ data: { id: 1, name: 'Beach' } });
    await prisma.oldAppEntry.create({ data: { volunteerId: 4, projectId: 1, checkedIn: true, checkedOut: true, marks: 1, points: 1, happenedAt: new Date('2026-05-01') } });
    expect(await page()).toMatchObject({ usable: 6, joined: 2, waiting: 4, sent: 0 });
    await start();
    expect(await sendInvites(NINE)).toBe(4);
    const to = sentTo();
    expect(to[0]).toBe('active@gmail.com');
    expect(to[1].replace('pla.in', 'plain')).toBe('plain@gmail.com');
    expect(to.slice(2)).toEqual(['other@yahoo.com', 'uni@arts.pdn.ac.lk']);
    expect(send.mock.calls[0][0].text).toContain('Dear Kamal,');
    // Nobody twice, and it stops by itself.
    expect(await sendInvites(at(5))).toBe(0);
    expect(send).toHaveBeenCalledTimes(4);
    expect(await page()).toMatchObject({ on: false, waiting: 0, sent: 4 });
  });

  it('keeps to daytime, the hourly limit and the small first days', async () => {
    await many(500);
    await start();
    expect(await sendInvites(new Date('2027-01-04T02:00:00Z'))).toBe(0); // 7:30
    expect(await sendInvites(new Date('2027-01-04T14:30:00Z'))).toBe(0); // 20:00
    let firstHour = 0;
    for (let m = 0; m < 60; m += 5) firstHour += await sendInvites(at(m));
    expect(firstHour).toBe(90);
    let day = firstHour;
    for (let m = 60; m < 600; m += 5) day += await sendInvites(at(m));
    expect(day).toBe(100);
    let next = 0;
    for (let m = 0; m < 660; m += 5) next += await sendInvites(at(m, 1));
    expect(next).toBe(300);
    expect(new Set(sentTo()).size).toBe(400);
  });

  it('pauses when too many do not arrive, and tells the super admin', async () => {
    await many(200);
    await start();
    for (let m = 0; m < 35; m += 5) await sendInvites(at(m));
    const ids = (await prisma.oldAppInvite.findMany({ take: 2 })).map((i) => i.id);
    const { reportsUrl } = await page();
    const path = reportsUrl.replace(env.publicApiUrl, '');
    const report = (messageId: string, status: string) => ({ eventType: 'Microsoft.Communication.EmailDeliveryReportReceived', data: { messageId, status, deliveryStatusDetails: { statusMessage: 'No such user' } } });
    await request(app).post(path).send([report(ids[0], 'Bounced'), report(ids[1], 'Delivered'), report('nonsense', 'Bounced')]).expect(200);
    expect(await page()).toMatchObject({ sent: 56, delivered: 1, problems: 1, why: { noAddress: 1, spam: 0, other: 0 } });
    expect(await sendInvites(at(35))).toBe(8); // 1 of 56 is fine
    await request(app).post(path).send([report(ids[1], 'Suppressed')]).expect(200);
    expect(await sendInvites(at(40))).toBe(0);
    const p = await page();
    expect(p).toMatchObject({ on: false, pausedBecause: '2 of the last 64 emails didn\'t arrive.' });
    expect(await prisma.notification.count({ where: { type: 'OLD_APP_INVITES' } })).toBe(1);
  });

  it('only takes delivery reports with the right key', async () => {
    const { reportsUrl } = await page();
    const path = reportsUrl.replace(env.publicApiUrl, '');
    const hello = [{ eventType: 'Microsoft.EventGrid.SubscriptionValidationEvent', data: { validationCode: 'abc' } }];
    expect((await request(app).post(path).send(hello).expect(200)).body).toEqual({ validationResponse: 'abc' });
    await request(app).post('/public/email-events?key=wrong').send(hello).expect(403);
    await request(app).post('/public/email-events').send(hello).expect(403);
  });

  it('unsubscribes with the button, not by opening the link', async () => {
    await old(1, 'amaya@gmail.com');
    await start();
    await sendInvites(NINE);
    const path = send.mock.calls[0][0].unsubscribeUrl.replace(env.publicApiUrl, '');
    expect((await request(app).get(path).expect(200)).text).toContain('<form');
    expect(await prisma.emailOptOut.count()).toBe(0);
    await request(app).post(path).type('form').send('List-Unsubscribe=One-Click').expect(200);
    await request(app).post(path).expect(200);
    expect(await prisma.emailOptOut.findMany({ select: { email: true } })).toEqual([{ email: 'amaya@gmail.com' }]);
    expect((await request(app).get(path).expect(200)).text).toContain('unsubscribed');
    await request(app).get('/public/unsubscribe/nope').expect(404);
    // Opted out: not on the list again, even without the record of the email.
    await prisma.oldAppInvite.deleteMany();
    expect((await page()).waiting).toBe(0);
  });

  it('keeps people on the list when the service refuses, and never repeats an unclear one', async () => {
    await many(20);
    await start();
    send.mockRejectedValueOnce(new EmailRefused('slow down', true, false));
    expect(await sendInvites(NINE)).toBe(0);
    expect(await page()).toMatchObject({ on: true, waiting: 20, sent: 0 });
    send.mockRejectedValueOnce(new EmailRefused('bad key', false, false));
    await sendInvites(NINE);
    expect(await page()).toMatchObject({ on: false, waiting: 20, sent: 0 });
    await start();
    send.mockRejectedValueOnce(new Error('timeout'));
    await sendInvites(NINE);
    expect(await page()).toMatchObject({ on: false, waiting: 19, problems: 1 });
  });
});
