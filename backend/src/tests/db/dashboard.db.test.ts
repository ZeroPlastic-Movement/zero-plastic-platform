jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signPortalAccessToken } from '../../utils/jwt';
import { monthOf, parseMonth } from '../../services/dashboardService';
import { describeDb, resetDatabase } from './helpers';

describe('dashboard months', () => {
  it('uses Sri Lanka calendar months', () => {
    // 31 Dec 20:00 UTC is already 1 Jan in Sri Lanka.
    expect(monthOf(new Date('2026-12-31T20:00:00Z'))).toBe('2027-01');
    const m = parseMonth('2026-12');
    expect(m.start.toISOString()).toBe('2026-11-30T18:30:00.000Z');
    expect(m.end.toISOString()).toBe('2026-12-31T18:30:00.000Z');
    expect(() => parseMonth('2026-13')).toThrow();
  });
});

describeDb('Dashboards (database)', () => {
  let ddAuth: Record<string, string>;
  let leaderAuth: Record<string, string>;
  let clubId: string;

  beforeAll(async () => {
    await resetDatabase();
    const admin = await prisma.portalUser.create({ data: { email: 'admin@example.org', name: 'Admin', isSuperAdmin: true } });
    const auth = { Authorization: `Bearer ${signPortalAccessToken({ sub: admin.id, superAdmin: true })}` };
    const created = await request(app).post('/portal/admin/demo-data').set(auth).expect(201);
    const login = async (email: string) =>
      ({ Authorization: `Bearer ${(await request(app).post('/portal/auth/login').send({ email, password: created.body.password })).body.tokens.accessToken}` });
    ddAuth = await login('district.director.demo@example.org');
    leaderAuth = await login('chapter.leader.demo@example.org');
    clubId = (await prisma.club.findFirstOrThrow({ where: { name: 'Colombo District Club' } })).id;
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('chapter leader dashboard', async () => {
    const res = await request(app).get(`/portal/dashboard/clubs/${clubId}`).set(leaderAuth).expect(200);
    expect(res.body.club.name).toBe('Colombo District Club');
    expect(res.body.month).toBe(monthOf(new Date()));
    expect(res.body.metrics.totalVolunteers).toBe(7); // 6 active (one is switching to the university chapter) + 1 suspended
    expect(res.body.engagement.total).toBe(6);
    expect(res.body.engagement.active + res.body.engagement.slowing + res.body.engagement.inactive).toBe(6);
    expect(res.body.activity.length).toBeGreaterThan(0);
    expect(res.body.activity.length).toBeLessThanOrEqual(5);
    expect(res.body.gems.claimsWaiting).toBeGreaterThan(0);
    expect(res.body.gems.canReview).toBe(true);
    expect(Array.isArray(res.body.needsAttention)).toBe(true);
    // A month with nothing in it.
    const empty = await request(app).get(`/portal/dashboard/clubs/${clubId}?month=2020-01`).set(leaderAuth).expect(200);
    expect(empty.body.metrics).toMatchObject({ projects: 0, volunteerHours: 0, newVolunteers: 0 });
    expect(empty.body.projects).toHaveLength(0);
    expect((await request(app).get(`/portal/dashboard/clubs/${clubId}?month=2020-13`).set(leaderAuth)).status).toBe(400);
  });

  it('District Director dashboard', async () => {
    const res = await request(app).get('/portal/dashboard/district').set(ddAuth).expect(200);
    expect(res.body.district.name).toBe('Colombo');
    expect(res.body.trend).toHaveLength(6);
    expect(res.body.trend[5].month).toBe(res.body.month);
    const kinds = res.body.waiting.map((w: { kind: string }) => w.kind);
    expect(kinds).toEqual(expect.arrayContaining(['PROJECTS_PENDING', 'REPORTS_WAITING']));
    expect(res.body.chapterActivity.weeks).toHaveLength(12);
    expect(res.body.chapterActivity.rows).toHaveLength(2);
    expect(res.body.upcoming.every((p: { club: { name: string } }) => !!p.club.name)).toBe(true);
    // Reports export (CSV) with impact numbers.
    const csv = await request(app).get('/portal/reports/export').set(ddAuth).expect(200);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    const lines = csv.text.replace(/^\uFEFF/, '').split('\r\n');
    expect(lines[0]).toContain('"Plastic (kg)"');
    expect(lines.length).toBeGreaterThan(2);
    // Chapter leaders don't get the district dashboard.
    expect((await request(app).get('/portal/dashboard/district').set(leaderAuth)).status).toBe(403);
  });
});
