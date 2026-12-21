jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;

describeDb('Rewards marketplace (database)', () => {
  let admin: Auth;
  let dd: Auth;
  let partnerId: string;

  beforeEach(async () => {
    await resetDatabase();
    const district = await prisma.district.create({ data: { name: 'Colombo' } });
    const a = await prisma.portalUser.create({ data: { email: 'admin@example.org', name: 'Admin', isSuperAdmin: true } });
    const d = await prisma.portalUser.create({ data: { email: 'dd@example.org', name: 'DD', roles: { create: [{ scope: 'DISTRICT', scopeId: district.id }] } } });
    admin = { Authorization: `Bearer ${signPortalAccessToken({ sub: a.id, superAdmin: true })}` };
    dd = { Authorization: `Bearer ${signPortalAccessToken({ sub: d.id, superAdmin: false })}` };
    const p = await prisma.partner.create({
      data: { name: 'Green Cafe', address: 'Colombo 7', contactName: 'Ravi', email: 'cafe@example.org', phone: '+94770000000', status: 'APPROVED', districtId: district.id, createdById: a.id },
    });
    partnerId = p.id;
  });
  afterAll(async () => prisma.$disconnect());

  async function volunteer(name: string, gems: number) {
    const u = await prisma.user.create({ data: { email: `${name}@example.org`, profile: { create: { name } } } });
    if (gems) await prisma.gemAward.create({ data: { userId: u.id, kind: 'ACTIVITY', gems, reason: 'Training' } });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  }

  it('Volunteers spend gems on partner rewards; the all-time total stays; cancelling gives gems back', async () => {
    await request(app).post('/portal/admin/rewards').set(dd).send({ title: 'x', description: 'y', gemCost: 5 }).expect(403);
    const coffee = await request(app)
      .post('/portal/admin/rewards')
      .set(admin)
      .send({ title: 'Free coffee', description: 'One coffee at Green Cafe', howToUse: 'Show the code at the counter', partnerId, gemCost: 30, stock: 2, perVolunteer: 1 })
      .expect(201);
    expect(coffee.body.partner.name).toBe('Green Cafe');

    const amaya = await volunteer('Amaya', 50);
    const nimal = await volunteer('Nimal', 40);
    const kasun = await volunteer('Kasun', 10);

    const list = await request(app).get('/rewards').set(kasun.auth).expect(200);
    expect(list.body.rewards[0]).toMatchObject({ title: 'Free coffee', canGet: false, whyNot: 'You need 20 more gems', left: 2 });
    await request(app).post(`/rewards/${coffee.body.id}/redeem`).set(kasun.auth).expect(409);

    const got = await request(app).post(`/rewards/${coffee.body.id}/redeem`).set(amaya.auth).expect(201);
    expect(got.body.redemption.code).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(got.body).toMatchObject({ totalGems: 50, spentGems: 30, spendableGems: 20 });
    // Only one each.
    await request(app).post(`/rewards/${coffee.body.id}/redeem`).set(amaya.auth).expect(409);
    // Gems tab: all-time total unchanged, spendable lower.
    const gems = await request(app).get('/gems').set(amaya.auth).expect(200);
    expect(gems.body).toMatchObject({ totalGems: 50, spendableGems: 20 });

    await request(app).post(`/rewards/${coffee.body.id}/redeem`).set(nimal.auth).expect(201);
    // Stock of 2 is gone.
    const rich = await volunteer('Rich', 100);
    const gone = await request(app).post(`/rewards/${coffee.body.id}/redeem`).set(rich.auth).expect(409);
    expect(gone.body.error.message).toBe('This reward is sold out.');

    // Partner accepts Amaya's code; super admin finds it by code and marks it used.
    const found = await request(app).get(`/portal/admin/redemptions?code=${got.body.redemption.code.toLowerCase()}`).set(admin).expect(200);
    expect(found.body).toHaveLength(1);
    await request(app).post(`/portal/admin/redemptions/${found.body[0].id}/use`).set(admin).expect(200);
    await request(app).post(`/portal/admin/redemptions/${found.body[0].id}/cancel`).set(admin).send({ reason: 'Oops' }).expect(409);

    // Nimal's is cancelled: gems back, stock frees up for Rich.
    const nimals = await request(app).get('/users/me/rewards').set(nimal.auth).expect(200);
    expect(nimals.body.spendableGems).toBe(10);
    await request(app).post(`/portal/admin/redemptions/${nimals.body.redemptions[0].id}/cancel`).set(admin).send({ reason: 'The cafe is closed this month.' }).expect(200);
    const after = await request(app).get('/users/me/rewards').set(nimal.auth).expect(200);
    expect(after.body).toMatchObject({ spendableGems: 40, spentGems: 0 });
    expect(await prisma.notification.count({ where: { type: 'REWARD_UPDATE' } })).toBe(1);
    await request(app).post(`/rewards/${coffee.body.id}/redeem`).set(rich.auth).expect(201);

    const adminList = await request(app).get('/portal/admin/rewards').set(admin).expect(200);
    expect(adminList.body[0]).toMatchObject({ given: 2, used: 1 });

    // Paused rewards disappear from the app.
    await request(app).patch(`/portal/admin/rewards/${coffee.body.id}`).set(admin).send({ status: 'PAUSED' }).expect(200);
    expect((await request(app).get('/rewards').set(rich.auth).expect(200)).body.rewards).toHaveLength(0);
  });

  it('two taps at once cannot spend the same gems twice', async () => {
    const a = await request(app).post('/portal/admin/rewards').set(admin).send({ title: 'Tote bag', description: 'Reusable bag', gemCost: 30, perVolunteer: 5 }).expect(201);
    const v = await volunteer('Ishara', 40);
    const results = await Promise.all([1, 2, 3].map(() => request(app).post(`/rewards/${a.body.id}/redeem`).set(v.auth)));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409]);
  });
});
