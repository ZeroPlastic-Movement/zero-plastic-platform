jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { verifiedContributions } from '../../services/letterService';
import { describeDb, resetDatabase, resetGemTable } from './helpers';

type Auth = Record<string, string>;

describeDb('Welcome bonus (database)', () => {
  beforeEach(async () => {
    await resetDatabase();
    await resetGemTable();
  });
  afterAll(async () => {
    await resetGemTable();
    await prisma.$disconnect();
  });

  async function user(email: string, done: boolean) {
    const u = await prisma.user.create({ data: { email, detailsCompletedAt: done ? new Date() : null, profile: { create: { name: done ? email.split('@')[0] : null } } } });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  }
  const gemsOf = async (auth: Auth) => (await request(app).get('/gems').set(auth).expect(200)).body;

  it('gives 25 gems once, after the details are filled in, and shows the popup until seen', async () => {
    const u = await user('new@example.org', false);
    expect(await gemsOf(u.auth)).toMatchObject({ totalGems: 0, welcomeBonus: null });
    await request(app).post('/users/me/details').set(u.auth).send({ name: 'Nadeesha', phone: '0771234567', birthday: '2000-01-01' }).expect(200);
    expect(await gemsOf(u.auth)).toMatchObject({
      totalGems: 25,
      spendableGems: 25,
      welcomeBonus: { gems: 25, showPopup: true },
      history: [{ kind: 'ACTIVITY', title: 'Welcome bonus', gems: 25 }],
    });
    const notes = (await request(app).get('/notifications').set(u.auth).expect(200)).body.items;
    expect(notes.filter((n: { title: string }) => n.title === 'Welcome! You got 25 gems')).toHaveLength(1);

    await request(app).post('/gems/welcome/seen').set(u.auth).expect(204);
    await request(app).post('/gems/welcome/seen').set(u.auth).expect(204);
    expect(await gemsOf(u.auth)).toMatchObject({ totalGems: 25, welcomeBonus: { gems: 25, showPopup: false } });
    await request(app).post('/gems/welcome/seen').expect(401);
  });

  it('gives it once to Volunteers who joined before the offer, even when screens load together', async () => {
    const u = await user('old@example.org', true);
    const all = await Promise.all(Array.from({ length: 6 }, () => gemsOf(u.auth)));
    expect(all.every((g) => g.totalGems === 25)).toBe(true);
    expect(await prisma.gemAward.count({ where: { userId: u.id } })).toBe(1);
    expect(await prisma.notification.count({ where: { userId: u.id } })).toBe(1);
  });

  it('uses the gem table value, and 0 stops the offer', async () => {
    await prisma.gemActivity.update({ where: { key: 'WELCOME' }, data: { gems: 0 } });
    const u = await user('a@example.org', true);
    expect(await gemsOf(u.auth)).toMatchObject({ totalGems: 0, welcomeBonus: null });
    await prisma.gemActivity.update({ where: { key: 'WELCOME' }, data: { gems: 40 } });
    expect(await gemsOf(u.auth)).toMatchObject({ totalGems: 40, welcomeBonus: { gems: 40, showPopup: true } });
  });

  it('counts in the gem leaderboard, gem holders and rewards, but not in letters', async () => {
    const a = await user('a@example.org', true);
    const b = await user('b@example.org', true);
    await gemsOf(a.auth);
    await gemsOf(b.auth);
    await prisma.gemAward.create({ data: { userId: b.id, kind: 'INVITE', gems: 10, reason: 'Recruited a friend', relatedUserId: a.id } });

    const board = (await request(app).get('/users/me/leaderboards').set(b.auth).expect(200)).body.gemEarners;
    expect(board.top.map((t: { name: string; value: number }) => [t.name, t.value])).toEqual([['b', 35], ['a', 25]]);
    // Last year's gems stay in the total: the gem leaderboard doesn't restart each year.
    await prisma.gemAward.updateMany({ data: { createdAt: new Date('2025-06-01') } });
    const later = (await request(app).get('/users/me/leaderboards').set(a.auth).expect(200)).body.gemEarners;
    expect(later.me).toMatchObject({ rank: 2, value: (await gemsOf(a.auth)).totalGems });
    expect((await verifiedContributions(a.id)).gems).toBe(0);
    expect((await verifiedContributions(b.id)).gems).toBe(10);

    const d = await prisma.district.create({ data: { name: 'Colombo' } });
    const club = await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Colombo District Club' } });
    for (const v of [a, b]) await prisma.clubMembership.create({ data: { clubId: club.id, userId: v.id, status: 'ACTIVE', joinedAt: new Date() } });
    const l = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead', roles: { create: [{ scope: 'CLUB', scopeId: club.id }] } } });
    const page = (await request(app).get(`/portal/clubs/${club.id}/gems`).set({ Authorization: `Bearer ${signPortalAccessToken({ sub: l.id, superAdmin: false })}` }).expect(200)).body;
    expect(page.metrics.gemHolders).toBe(2);
    expect(page.items.map((r: { name: string; gems: number }) => [r.name, r.gems])).toEqual([['b', 35], ['a', 25]]);

    const reward = await prisma.reward.create({ data: { title: 'Bottle', description: 'A steel bottle', gemCost: 20, createdById: l.id } });
    const got = await request(app).post(`/rewards/${reward.id}/redeem`).set(a.auth).expect((r) => expect(r.status).toBeLessThan(300));
    expect(got.body.spendableGems).toBe(5);
  });
});
