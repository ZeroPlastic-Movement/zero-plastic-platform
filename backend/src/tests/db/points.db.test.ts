jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { levelFor } from '../../services/pointsService';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

describe('levelFor', () => {
  it('follows the design ladder', () => {
    expect(levelFor(0)).toMatchObject({ level: { key: 'ROOKIE' }, nextLevel: { key: 'CERTIFIED', pointsToGo: 500 }, progressPercent: 0 });
    expect(levelFor(250)).toMatchObject({ level: { key: 'ROOKIE' }, progressPercent: 50 });
    expect(levelFor(500)).toMatchObject({ level: { key: 'CERTIFIED' }, nextLevel: { key: 'HERO', pointsToGo: 500 } });
    expect(levelFor(1999.5)).toMatchObject({ level: { key: 'HERO' }, nextLevel: { key: 'SUPER_HERO', pointsToGo: 0.5 } });
    expect(levelFor(3000)).toMatchObject({ level: { key: 'LEGENDARY' }, nextLevel: { key: 'TITAN', pointsToGo: 2000 }, progressPercent: 0 });
    expect(levelFor(4999.5)).toMatchObject({ level: { key: 'LEGENDARY' }, nextLevel: { key: 'TITAN', pointsToGo: 0.5 } });
    expect(levelFor(5000)).toMatchObject({ level: { key: 'TITAN' }, nextLevel: { key: 'PLATINUM', pointsToGo: 2000 } });
    expect(levelFor(6999.5)).toMatchObject({ level: { key: 'TITAN' }, nextLevel: { key: 'PLATINUM', pointsToGo: 0.5 } });
    expect(levelFor(7000)).toMatchObject({ level: { key: 'PLATINUM' }, nextLevel: null, progressPercent: 100 });
  });
});

describeDb('Points, levels and certificate (database)', () => {
  let club: { id: string };
  let leaderAuth: Auth;
  let otherLeaderAuth: Auth;

  async function volunteer(email: string, name: string | null = email.split('@')[0]) {
    const user = await prisma.user.create({ data: { email, detailsCompletedAt: new Date(), profile: { create: { name } } } });
    const m = await prisma.clubMembership.create({ data: { clubId: club.id, userId: user.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: user.id, membershipId: m.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, roles: [] })}` } as Auth };
  }

  async function project(title: string, startAt: Date, durationMinutes = 180) {
    const leader = await prisma.portalUser.findFirstOrThrow({ where: { email: 'lead@example.org' } });
    return prisma.project.create({
      data: { clubId: club.id, status: 'APPROVED', markingPolicy: 1, title, format: 'IN_PERSON', startAt, durationMinutes, latitude: 6.8, longitude: 79.8, checkInRadiusM: 100, createdById: leader.id },
    });
  }

  beforeEach(async () => {
    await resetDatabase();
    const district = await prisma.district.create({ data: { name: 'Colombo' } });
    club = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo North' } });
    const other = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo South' } });
    const leader = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead', roles: { create: [{ scope: 'CLUB', scopeId: club.id }] } } });
    const otherLeader = await prisma.portalUser.create({ data: { email: 'lead2@example.org', name: 'Lead2', roles: { create: [{ scope: 'CLUB', scopeId: other.id }] } } });
    leaderAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: leader.id, superAdmin: false })}` };
    otherLeaderAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: otherLeader.id, superAdmin: false })}` };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('new Volunteer: no points, certificate is the first goal', async () => {
    const v = await volunteer('new@example.org');
    const res = await request(app).get('/users/me/points').set(v.auth).expect(200);
    expect(res.body).toMatchObject({
      points: 0,
      pendingPoints: 0,
      level: { key: 'ROOKIE' },
      nextLevel: { key: 'CERTIFIED', pointsToGo: 500 },
      certificate: { unlocked: false, showPopup: false },
      history: [],
    });
    expect((await request(app).get('/users/me/certificate').set(v.auth)).status).toBe(404);
    expect((await request(app).post('/users/me/certificate/seen').set(v.auth)).status).toBe(404);
  });

  it('pending then added, grouped by month; certificate at 500 with a one-time popup', async () => {
    const v = await volunteer('busy@example.org', 'Amaya Perera');
    // Pending: attended yesterday, report not approved yet.
    const recent = await project('Lagoon clean-up', new Date(Date.now() - DAY));
    await prisma.rsvp.create({ data: { projectId: recent.id, userId: v.id, status: 'GOING' } });
    await prisma.attendance.create({ data: { projectId: recent.id, userId: v.id, checkedInAt: recent.startAt! } });
    // Cancelled projects never count.
    const cancelled = await project('Rained off', new Date(Date.now() - 2 * DAY));
    await prisma.project.update({ where: { id: cancelled.id }, data: { status: 'CANCELLED' } });
    await prisma.attendance.create({ data: { projectId: cancelled.id, userId: v.id, checkedInAt: cancelled.startAt! } });
    // Added: 490 points from older projects.
    const old = await project('Beach clean-up', new Date('2026-10-04T03:00:00Z'));
    await prisma.pointsEntry.create({ data: { userId: v.id, projectId: old.id, minutes: 2940, points: 490 } });

    let res = await request(app).get('/users/me/points').set(v.auth).expect(200);
    expect(res.body).toMatchObject({ points: 490, pendingPoints: 30, hours: 49, projects: 1, level: { key: 'ROOKIE' }, nextLevel: { pointsToGo: 10 } });
    expect(res.body.certificate.unlocked).toBe(false);
    expect(res.body.history.map((m: { month: string }) => m.month)).toEqual([expect.stringMatching(/^2026-12/), '2026-10']);
    expect(res.body.history[0].items).toEqual([expect.objectContaining({ title: 'Lagoon clean-up', status: 'PENDING', points: 30 })]);

    // The leader's view of the same Volunteer, and the Volunteers list.
    const portal = await request(app).get(`/portal/clubs/${club.id}/volunteers/${v.membershipId}/points`).set(leaderAuth).expect(200);
    expect(portal.body).toMatchObject({ points: 490, pendingPoints: 30 });
    expect((await request(app).get(`/portal/clubs/${club.id}/volunteers/${v.membershipId}/points`).set(otherLeaderAuth)).status).toBe(403);
    const list = await request(app).get(`/portal/clubs/${club.id}/volunteers`).set(leaderAuth).expect(200);
    expect(list.body.closeToNextLevel).toBe(1);
    expect(list.body.items[0]).toMatchObject({ points: 490, level: 'Rookie', pointsToNextLevel: 10 });

    // Report approved: the pending points are added and the certificate unlocks.
    await prisma.projectReport.create({ data: { projectId: recent.id, status: 'WAITING_FOR_REVIEW', submittedAt: new Date(), round: 1, createdById: (await prisma.portalUser.findFirstOrThrow()).id } });
    const dd = await prisma.portalUser.create({
      data: { email: 'dd@example.org', name: 'DD', roles: { create: [{ scope: 'DISTRICT', scopeId: (await prisma.club.findUniqueOrThrow({ where: { id: club.id } })).districtId }] } },
    });
    const ddAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: dd.id, superAdmin: false })}` };
    await request(app).post(`/portal/projects/${recent.id}/report/approve`).set(ddAuth).expect(200);

    res = await request(app).get('/users/me/points').set(v.auth).expect(200);
    expect(res.body).toMatchObject({ points: 520, pendingPoints: 0, level: { key: 'CERTIFIED' }, certificate: { unlocked: true, showPopup: true } });
    expect(res.body.certificate.number).toMatch(/^ZPM-\d{4}-\d{6}$/);
    // The Volunteer is told: points added, then the new level with the certificate.
    const alerts = await request(app).get('/notifications').set(v.auth).expect(200);
    expect(alerts.body.items.map((n: { type: string }) => n.type).sort()).toEqual(['LEVEL_UP', 'POINTS_ADDED']);
    expect(alerts.body.items.find((n: { type: string }) => n.type === 'LEVEL_UP')).toMatchObject({ title: 'You reached Certified', link: 'certificate' });
    expect(res.body.history[0].items[0]).toMatchObject({ status: 'ADDED', points: 30 });

    await request(app).post('/users/me/certificate/seen').set(v.auth).expect(204);
    res = await request(app).get('/users/me/points').set(v.auth).expect(200);
    expect(res.body.certificate.showPopup).toBe(false);

    // The PDF, for the Volunteer and for their leader.
    const pdf = await request(app).get('/users/me/certificate').set(v.auth).buffer(true).parse((r, cb) => {
      const chunks: Buffer[] = [];
      r.on('data', (c: Buffer) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect((pdf.body as Buffer).subarray(0, 4).toString()).toBe('%PDF');
    expect((await request(app).get(`/portal/clubs/${club.id}/volunteers/${v.membershipId}/certificate`).set(leaderAuth)).status).toBe(200);
    expect((await request(app).get(`/portal/clubs/${club.id}/volunteers/${v.membershipId}/certificate`).set(otherLeaderAuth)).status).toBe(403);
  });

  it('a fixed no-show earns nothing; a leader-marked attendance without check-in is pending', async () => {
    const v = await volunteer('fix@example.org');
    const p1 = await project('Park clean-up', new Date(Date.now() - DAY));
    await prisma.attendance.create({ data: { projectId: p1.id, userId: v.id, checkedInAt: p1.startAt! } });
    await prisma.attendanceFix.create({ data: { projectId: p1.id, userId: v.id, status: 'NO_SHOW', minutes: 0, reason: 'Left at once', fixedById: (await prisma.portalUser.findFirstOrThrow()).id } });
    const p2 = await project('Canal clean-up', new Date(Date.now() - 2 * DAY));
    await prisma.attendanceFix.create({ data: { projectId: p2.id, userId: v.id, status: 'ATTENDED', minutes: 90, reason: 'GPS failed', fixedById: (await prisma.portalUser.findFirstOrThrow()).id } });
    const res = await request(app).get('/users/me/points').set(v.auth).expect(200);
    expect(res.body.pendingPoints).toBe(15);
    expect(res.body.history.flatMap((m: { items: { title: string }[] }) => m.items.map((i) => i.title))).toEqual(['Canal clean-up']);
  });

  it('a Volunteer changes their name, and chooses another one for the certificate', async () => {
    const v = await volunteer('rename@example.org', 'Nimal P');
    const old = await project('Beach clean-up', new Date('2026-10-04T03:00:00Z'));
    await prisma.pointsEntry.create({ data: { userId: v.id, projectId: old.id, minutes: 3000, points: 500 } });
    const save = (body: object) => request(app).patch('/users/me').set(v.auth).send(body);
    const printed = async () => (await request(app).get('/users/me/points').set(v.auth).expect(200)).body.certificate.name;
    const pdf = () => request(app).get('/users/me/certificate').set(v.auth);

    expect((await save({ name: 'Nimal Perera' }).expect(200)).body.profile).toMatchObject({ name: 'Nimal Perera', certificateName: null });
    expect(await printed()).toBe('Nimal Perera');
    await save({ certificateName: 'Nimal  Bandara Perera' }).expect(200);
    // Saving something else, as earlier app versions do, leaves it alone.
    expect((await save({ name: 'Nim', skills: [] }).expect(200)).body.profile).toMatchObject({ name: 'Nim', certificateName: 'Nimal Bandara Perera' });
    expect(await printed()).toBe('Nimal Bandara Perera');
    await pdf().expect(200);
    const portal = await request(app).get(`/portal/clubs/${club.id}/volunteers/${v.membershipId}/points`).set(leaderAuth).expect(200);
    expect(portal.body.certificate.name).toBe('Nimal Bandara Perera');

    for (const certificateName of ['නිමල් පෙරේරා', 'ශ්‍රී Perera', 'நிமல் பெரேரா', 'José Šilva', 'W'.repeat(80)]) {
      await save({ certificateName }).expect(200);
      await pdf().expect(200);
    }
    for (const certificateName of ['Nimal 🌊', '王', 'N', 'shit']) await save({ certificateName }).expect(400);
    await save({ certificateName: '' }).expect(200);
    expect(await printed()).toBe('Nim');
  });

  it('no name, no certificate PDF', async () => {
    const v = await volunteer('noname@example.org', null);
    const p = await project('Old', new Date('2026-09-01T03:00:00Z'));
    await prisma.pointsEntry.create({ data: { userId: v.id, projectId: p.id, minutes: 3000, points: 500 } });
    expect((await request(app).get('/users/me/certificate').set(v.auth)).status).toBe(409);
  });
});
