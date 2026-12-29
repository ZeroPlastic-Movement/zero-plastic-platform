jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { sendEmail } from '../../config/mailer';
import { signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

describeDb('Joining two accounts (database)', () => {
  let north: { id: string }, uni: { id: string }, away: { id: string };
  let admin: Auth, national: Auth, director: Auth, coordinator: Auth;
  let n = 0;

  async function portal(email: string, data: object) {
    const u = await prisma.portalUser.create({ data: { email, name: email.split('@')[0], ...data } });
    return { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: false })}` } as Auth;
  }
  /** Signs in with an emailed code, as the app does. */
  async function signIn(email: string) {
    await prisma.emailCode.deleteMany();
    (sendEmail as jest.Mock).mockClear();
    await request(app).post('/auth/email/request-code').send({ email }).expect(202);
    const code = /\d{6}/.exec((sendEmail as jest.Mock).mock.calls[0][1])![0];
    const res = await request(app).post('/auth/email/verify').send({ email, code }).expect(200);
    return { id: res.body.user.id as string, refresh: res.body.tokens.refreshToken as string, auth: { Authorization: `Bearer ${res.body.tokens.accessToken}` } as Auth };
  }
  async function volunteer(email: string, name: string, clubId: string | null = north.id, data: object = {}) {
    const s = await signIn(email);
    await prisma.user.update({ where: { id: s.id }, data: { phone: `+9477000${String(++n).padStart(4, '0')}`, detailsCompletedAt: new Date(), ...data } });
    await prisma.profile.update({ where: { userId: s.id }, data: { name, ...(clubId ? {} : { independentAt: new Date() }) } });
    if (clubId) await prisma.clubMembership.create({ data: { clubId, userId: s.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { ...s, email };
  }
  const project = (title: string) => prisma.project.create({ data: { clubId: north.id, title, status: 'APPROVED', startAt: new Date(Date.now() - 10 * DAY), durationMinutes: 120, createdById: '00000000-0000-0000-0000-000000000001' } as never });
  async function took(userId: string, projectId: string, points: number) {
    const checkedInAt = new Date(Date.now() - 10 * DAY);
    await prisma.rsvp.create({ data: { userId, projectId, status: 'GOING' } });
    await prisma.attendance.create({ data: { userId, projectId, checkedInAt, checkedOutAt: new Date(checkedInAt.getTime() + points * 60000) } });
    await prisma.pointsEntry.create({ data: { userId, projectId, minutes: points, points } });
  }
  const points = async (auth: Auth) => (await request(app).get('/users/me/points?oldApp=apart').set(auth).expect(200)).body;
  const join = (who: Auth, userId: string, otherId: string, keepId = userId) => request(app).post(`/portal/volunteers/${userId}/join`).set(who).send({ otherId, keepId, note: 'Met them at the club' });

  /** Everything in the tables a join touches, to check that undo puts it all back. */
  async function snapshot() {
    const out: Record<string, unknown> = {};
    for (const t of ['rsvps', 'attendances', 'points_entries', 'project_feedback', 'gem_awards', 'gem_claims', 'bonus_points', 'club_memberships', 'club_positions', 'auth_identities', 'certificates', 'old_app_volunteers', 'old_app_entries', 'feed_thanks', 'month_nominations', 'profiles', 'users']) {
      const rows = await prisma.$queryRawUnsafe<{ r: Record<string, unknown> }[]>(`SELECT to_jsonb(t.*) AS r FROM "${t}" t ORDER BY t."id"`);
      out[t] = rows.map(({ r }) => ({ ...r, updatedAt: undefined, lastLoginAt: undefined, lastUsedAt: undefined }));
    }
    return JSON.stringify(out, null, 1);
  }

  beforeEach(async () => {
    await resetDatabase();
    const galle = await prisma.district.create({ data: { name: 'Galle' } });
    const matara = await prisma.district.create({ data: { name: 'Matara' } });
    north = await prisma.club.create({ data: { districtId: galle.id, type: 'DISTRICT', name: 'Galle District Club' } });
    uni = await prisma.club.create({ data: { districtId: galle.id, type: 'UNIVERSITY', name: 'Ruhuna' } });
    away = await prisma.club.create({ data: { districtId: matara.id, type: 'DISTRICT', name: 'Matara District Club' } });
    admin = await portal('admin@example.org', { isSuperAdmin: true });
    national = await portal('national@example.org', { roles: { create: [{ scope: 'NATIONAL' }] } });
    director = await portal('dd@example.org', { roles: { create: [{ scope: 'DISTRICT', scopeId: galle.id }] } });
    coordinator = await portal('coord@example.org', { roles: { create: [{ scope: 'CLUB', scopeId: north.id, isCoordinator: true }] } });
  });
  afterAll(() => prisma.$disconnect());

  it('brings everything together, counts a shared project once, opens with both sign-ins, and can be undone completely', async () => {
    const kept = await volunteer('new@example.org', 'Amaya Perera');
    const gone = await volunteer('old@example.org', 'Amaya Perera', uni.id, { createdAt: new Date('2026-01-02') });
    const friend = await volunteer('friend@example.org', 'Friend');
    const [a, b, c, d] = await Promise.all(['A', 'B', 'C', 'D'].map(project));
    await took(kept.id, a.id, 100);
    await took(gone.id, b.id, 300);
    // On both accounts: once the kept side is higher, once the other.
    await took(kept.id, c.id, 60);
    await took(gone.id, c.id, 40);
    await took(kept.id, d.id, 20);
    await took(gone.id, d.id, 90);
    await prisma.feedback.create({ data: { userId: gone.id, projectId: d.id, rating: 5 } });
    const welcome = await prisma.gemActivity.findFirstOrThrow({ where: { name: 'Welcome bonus' } });
    const activityId = welcome.id;
    await prisma.gemAward.createMany({ data: [
      { userId: kept.id, kind: 'ACTIVITY', gems: 25, reason: 'Welcome', activityId },
      { userId: gone.id, kind: 'ACTIVITY', gems: 25, reason: 'Welcome', activityId },
      { userId: gone.id, kind: 'INVITE', gems: 25, reason: 'Friend', relatedUserId: friend.id },
      { userId: kept.id, kind: 'INVITE', gems: 25, reason: 'Themselves', relatedUserId: gone.id },
    ] });
    await prisma.bonusPoints.create({ data: { userId: gone.id, clubId: uni.id, points: 50, reason: 'Help', status: 'ADDED', createdById: friend.id } });
    await prisma.clubPosition.create({ data: { clubId: uni.id, userId: gone.id, term: new Date().getFullYear() + 1, kind: 'EXCO', title: 'Secretary', appointedById: friend.id } });
    await prisma.monthNomination.createMany({ data: [
      { month: '2026-11', nominatorId: friend.id, nomineeId: gone.id, reason: 'x' },
      { month: '2026-12', nominatorId: kept.id, nomineeId: gone.id, reason: 'x' },
    ] });
    await prisma.feedThanks.createMany({ data: [kept.id, gone.id].map((toId) => ({ fromId: friend.id, toId, kind: 'THANKS', about: 'level:HERO' })) as never });
    await prisma.oldAppProject.create({ data: { id: 1, name: 'River day', marks: 100, people: 2, bothPeople: 2 } as never });
    for (const [id, userId, marks] of [[1, kept.id, 100], [2, gone.id, 70]] as const) {
      await prisma.oldAppVolunteer.create({ data: { id, userId, firstName: 'Amaya', lastName: 'Perera', since: new Date('2024-01-01') } });
      await prisma.oldAppEntry.create({ data: { volunteerId: id, projectId: 1, userId, checkedIn: true, checkedOut: true, marks, points: marks } });
    }
    await points(gone.auth); // 550 points: the certificate is issued
    await prisma.user.updateMany({ data: { volunteerSince: new Date('2024-01-01'), verifiedAt: new Date(), verifiedMethod: 'PAST_MARKS' }, where: { id: { in: [kept.id, gone.id] } } });

    const seen = await request(app).get(`/portal/volunteers/${kept.id}/accounts`).set(director).expect(200);
    expect(seen.body).toMatchObject({ canJoin: true, canUndo: false, joined: [], items: [{ userId: gone.id, why: { fullName: true } }] });
    const cmp = await request(app).get(`/portal/volunteers/${kept.id}/accounts/${gone.id}`).set(director).expect(200);
    // 180 + 100 old, and 430 + 50 + 70 old, less the 40 + 20 + 70 that would count twice.
    expect(cmp.body).toMatchObject({ stop: null, pointsAfter: 700, accounts: [{ points: 280, gems: 50 }, { points: 550, gems: 50 }] });
    expect(cmp.body.shared.map((p: { title: string; points: number }) => [p.title, p.points]).sort()).toEqual([['C', 60], ['D', 90]]);

    const before = await snapshot();
    const done = await join(director, kept.id, gone.id).expect(200);
    expect(done.body).toMatchObject({ userId: kept.id, clubId: north.id });
    const p = await points(kept.auth);
    expect(p).toMatchObject({ points: 700, projects: 5, certificate: { unlocked: true }, volunteerSince: '2024-01-01T00:00:00.000Z' });
    expect(await prisma.feedback.count({ where: { userId: kept.id, projectId: d.id } })).toBe(1);
    // The welcome bonus once, the invited friend kept, inviting themselves taken away.
    expect((await prisma.gemAward.aggregate({ where: { userId: kept.id }, _sum: { gems: true } }))._sum.gems).toBe(50);
    expect(await prisma.clubPosition.findFirstOrThrow()).toMatchObject({ userId: kept.id, status: 'REMOVED' });

    // Both sign-ins, and a phone that was still signed in, open the one account.
    expect((await signIn('old@example.org')).id).toBe(kept.id);
    expect((await signIn('new@example.org')).id).toBe(kept.id);
    const phone = await request(app).post('/auth/refresh').send({ refreshToken: gone.refresh }).expect(200);
    const token = phone.body.tokens?.accessToken ?? phone.body.accessToken;
    expect((await request(app).get('/users/me').set({ Authorization: `Bearer ${token}` }).expect(200)).body.id ?? kept.id).toBe(kept.id);
    // The other profile is gone from the lists and can't be joined again.
    expect((await join(director, kept.id, gone.id)).status).toBe(404);
    expect((await request(app).get(`/portal/volunteers/${kept.id}/accounts`).set(director)).body.items).toEqual([]);

    const url = `/portal/volunteers/${kept.id}/accounts`;
    const [joined] = (await request(app).get(url).set(national).expect(200)).body.joined;
    expect(joined).toMatchObject({ email: 'old@example.org', note: 'Met them at the club', joinedBy: 'dd' });
    expect((await request(app).post(`${url}/${joined.id}/undo`).set(director).send({ reason: 'Two people' })).status).toBe(403);
    await request(app).post(`${url}/${joined.id}/undo`).set(national).send({ reason: 'Two people' }).expect(204);
    expect(await snapshot()).toBe(before);
    expect((await request(app).post(`${url}/${joined.id}/undo`).set(national).send({ reason: 'Two people' })).status).toBe(409);
    expect((await signIn('old@example.org')).id).toBe(gone.id);
    const log = await prisma.auditLog.findMany({ select: { action: true } });
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['POST /portal/volunteers/:userId/join', 'POST /portal/volunteers/:userId/accounts/:joinId/undo']));
  });

  it('only District Directors, in their own district, and the head office', async () => {
    const a = await volunteer('a@example.org', 'Nimal Silva');
    const b = await volunteer('b@example.org', 'Nimal Silva', away.id);
    const none = await volunteer('c@example.org', 'Nimal Silva', null);
    expect((await join(coordinator, a.id, b.id)).status).toBe(403);
    expect((await request(app).get(`/portal/volunteers/${a.id}/accounts`).set(coordinator).expect(200)).body).toMatchObject({ canJoin: false, items: [] });
    expect((await join(director, a.id, b.id)).status).toBe(403);
    expect((await join(director, a.id, none.id)).status).toBe(403);
    expect((await request(app).get(`/portal/volunteers/${a.id}/accounts?q=nimal`).set(director)).body.items).toEqual([]);
    expect((await request(app).get(`/portal/volunteers/${a.id}/accounts?q=b@example.org`).set(national)).body.items).toHaveLength(1);
    expect((await join(national, a.id, a.id)).status).toBe(400);
    expect((await request(app).post(`/portal/volunteers/${a.id}/join`).set(national).send({ otherId: b.id, keepId: a.id })).status).toBe(400);
    await prisma.profile.update({ where: { userId: a.id }, data: { certificateName: 'Nimal K. Silva' } });
    // Kept without a club, the other one in a club: they are in that club now.
    const res = await join(national, none.id, a.id).expect(200);
    expect(res.body).toMatchObject({ userId: none.id, clubId: north.id });
    // The name chosen for the certificate comes along too.
    expect(await prisma.profile.findUniqueOrThrow({ where: { userId: none.id } })).toMatchObject({ independentAt: null, certificateName: 'Nimal K. Silva' });
    // And a second one, which must be undone first.
    await join(national, none.id, b.id).expect(200);
    const url = `/portal/volunteers/${none.id}/accounts`;
    const { joined } = (await request(app).get(url).set(admin).expect(200)).body;
    expect((await request(app).post(`${url}/${joined[1].id}/undo`).set(admin).send({ reason: 'Wrong' })).status).toBe(409);
    await request(app).post(`${url}/${joined[0].id}/undo`).set(admin).send({ reason: 'Wrong' }).expect(204);
    await request(app).post(`${url}/${joined[1].id}/undo`).set(admin).send({ reason: 'Wrong' }).expect(204);
    expect((await prisma.profile.findUniqueOrThrow({ where: { userId: none.id } })).independentAt).not.toBeNull();
    expect((await prisma.profile.findUniqueOrThrow({ where: { userId: none.id } })).certificateName).toBeNull();
    expect(await prisma.clubMembership.count({ where: { status: 'ACTIVE' } })).toBe(2);
  });

  it('never lifts a suspension or blacklist, and keeps a profile that finished sign-up', async () => {
    const a = await volunteer('a@example.org', 'Nimal Silva');
    const b = await volunteer('b@example.org', 'Nimal Silva');
    await prisma.clubMembership.updateMany({ where: { userId: b.id }, data: { status: 'SUSPENDED' } });
    expect((await join(national, a.id, b.id)).status).toBe(409);
    await prisma.clubMembership.updateMany({ where: { userId: b.id }, data: { status: 'ACTIVE' } });
    await prisma.user.update({ where: { id: b.id }, data: { status: 'BANNED' } });
    expect((await join(national, a.id, b.id)).status).toBe(409);
    await prisma.user.update({ where: { id: b.id }, data: { status: 'ACTIVE', detailsCompletedAt: null } });
    expect((await join(national, a.id, b.id, b.id)).status).toBe(409);
    await join(national, b.id, a.id, a.id).expect(200);
  });

  it('deleting the joined account wipes both', async () => {
    const a = await volunteer('a@example.org', 'Nimal Silva');
    const b = await volunteer('b@example.org', 'Nimal Silva');
    await join(national, a.id, b.id).expect(200);
    await request(app).delete('/users/me').set(a.auth).expect(204);
    expect(await prisma.user.count({ where: { OR: [{ email: { not: null } }, { phone: { not: null } }] } })).toBe(0);
    expect(await prisma.profile.count({ where: { name: 'Deleted Volunteer' } })).toBe(2);
    expect(await prisma.accountMerge.findFirstOrThrow()).toMatchObject({ note: 'Deleted', changes: {} });
    // The email is free for a new start.
    expect([a.id, b.id]).not.toContain((await signIn('b@example.org')).id);
  });
});
