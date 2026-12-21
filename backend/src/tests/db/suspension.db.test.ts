jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

describeDb('Project suspension (database)', () => {
  let club: { id: string; districtId: string };
  let leaderId: string;
  let leaderAuth: Auth;
  let ddAuth: Auth;
  let otherDdAuth: Auth;

  async function volunteer(email: string) {
    const user = await prisma.user.create({ data: { email, detailsCompletedAt: new Date(), profile: { create: { name: email.split('@')[0] } } } });
    await prisma.clubMembership.create({ data: { clubId: club.id, userId: user.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: user.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, roles: [] })}` } as Auth };
  }

  async function project(title: string, startAt: Date) {
    return prisma.project.create({
      data: { clubId: club.id, status: 'APPROVED', title, format: 'IN_PERSON', startAt, durationMinutes: 180, latitude: 6.8, longitude: 79.8, checkInRadiusM: 100, createdById: leaderId },
    });
  }

  beforeEach(async () => {
    await resetDatabase();
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "points_entries", "bonus_points", "certificates", "notifications", "attendances", "rsvps" CASCADE');
    const district = await prisma.district.create({ data: { name: 'Colombo' } });
    const otherDistrict = await prisma.district.create({ data: { name: 'Kandy' } });
    club = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo North' } });
    const leader = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead', roles: { create: [{ scope: 'CLUB', scopeId: club.id, isCoordinator: true }] } } });
    const dd = await prisma.portalUser.create({ data: { email: 'dd@example.org', name: 'DD', roles: { create: [{ scope: 'DISTRICT', scopeId: district.id }] } } });
    const otherDd = await prisma.portalUser.create({ data: { email: 'dd2@example.org', name: 'DD2', roles: { create: [{ scope: 'DISTRICT', scopeId: otherDistrict.id }] } } });
    leaderId = leader.id;
    leaderAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: leader.id, superAdmin: false })}` };
    ddAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: dd.id, superAdmin: false })}` };
    otherDdAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: otherDd.id, superAdmin: false })}` };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('reverses only that project’s points (and its bonus points), withdraws the certificate, and lifting gives everything back', async () => {
    const v = await volunteer('amaya@example.org');
    const fake = await project('Fake clean-up', new Date(Date.now() - 10 * DAY));
    const real = await project('Beach clean-up', new Date(Date.now() - 20 * DAY));
    await prisma.attendance.create({ data: { projectId: fake.id, userId: v.id, checkedInAt: fake.startAt! } });
    await prisma.pointsEntry.create({ data: { userId: v.id, projectId: fake.id, minutes: 180, points: 30 } });
    await prisma.pointsEntry.create({ data: { userId: v.id, projectId: real.id, minutes: 2880, points: 480 } });
    await prisma.bonusPoints.create({ data: { userId: v.id, clubId: club.id, projectId: fake.id, points: 20, reason: 'Organiser', status: 'ADDED', createdById: leaderId } });
    await prisma.bonusPoints.create({ data: { userId: v.id, clubId: club.id, projectId: fake.id, points: 150, reason: 'Big help', status: 'WAITING_APPROVAL', createdById: leaderId } });
    await prisma.certificate.create({ data: { userId: v.id } });

    let pts = await request(app).get('/users/me/points').set(v.auth).expect(200);
    expect(pts.body).toMatchObject({ points: 530, certificate: { unlocked: true, withdrawn: false } });

    // Only the District Director (or above) of that district, with a reason.
    expect((await request(app).post(`/portal/projects/${fake.id}/suspend`).set(leaderAuth).send({ reason: 'Photos were copied from another event' })).status).toBe(403);
    expect((await request(app).post(`/portal/projects/${fake.id}/suspend`).set(otherDdAuth).send({ reason: 'Photos were copied from another event' })).status).toBe(403);
    expect((await request(app).post(`/portal/projects/${fake.id}/suspend`).set(ddAuth).send({ reason: 'fake' })).status).toBe(400);

    const res = await request(app).post(`/portal/projects/${fake.id}/suspend`).set(ddAuth).send({ reason: 'Photos were copied from another event' }).expect(200);
    expect(res.body).toMatchObject({ status: 'SUSPENDED', suspendReason: 'Photos were copied from another event' });
    expect((await request(app).post(`/portal/projects/${fake.id}/suspend`).set(ddAuth).send({ reason: 'Photos were copied again' })).status).toBe(409);

    // Kept, never deleted: rows are marked, not removed.
    expect(await prisma.pointsEntry.count({ where: { projectId: fake.id, status: 'REVERSED' } })).toBe(1);
    expect(await prisma.pointsEntry.count({ where: { projectId: real.id, status: 'ADDED' } })).toBe(1);
    expect((await prisma.bonusPoints.findMany({ where: { projectId: fake.id }, orderBy: { points: 'asc' } })).map((b) => [b.status, b.reversedFrom])).toEqual([
      ['REVERSED', 'ADDED'],
      ['REVERSED', 'WAITING_APPROVAL'],
    ]);

    // 530 - 30 - 20 = 480: under 500, so the certificate is withdrawn.
    pts = await request(app).get('/users/me/points').set(v.auth).expect(200);
    expect(pts.body).toMatchObject({ points: 480, suspendedPoints: 50, certificate: { unlocked: false, withdrawn: true, number: null } });
    const items = pts.body.history.flatMap((m: { items: unknown[] }) => m.items);
    expect(items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ title: 'Fake clean-up', status: 'SUSPENDED', points: 30, suspendReason: 'Photos were copied from another event' }),
        expect.objectContaining({ title: 'Extra points: Fake clean-up', status: 'SUSPENDED', points: 20 }),
        expect.objectContaining({ title: 'Beach clean-up', status: 'ADDED', points: 480 }),
      ]),
    );
    expect((await request(app).get('/users/me/certificate').set(v.auth)).status).toBe(409);

    // Still on record for the Volunteer, in red, and no points can be given for it.
    const detail = await request(app).get(`/projects/${fake.id}`).set(v.auth).expect(200);
    expect(detail.body).toMatchObject({ status: 'SUSPENDED', myPoints: { status: 'SUSPENDED', points: 30 }, canCheckIn: false });
    const past = await request(app).get('/projects?when=PAST&where=MY_CLUB').set(v.auth).expect(200);
    expect(past.body.find((p: { id: string }) => p.id === fake.id)).toMatchObject({ status: 'SUSPENDED' });
    expect((await request(app).post(`/portal/clubs/${club.id}/bonus-points`).set(leaderAuth).send({ userId: v.id, points: 10, reason: 'More help', projectId: fake.id })).status).toBe(409);

    // The Volunteer and the chapter's leaders are told, with the reason.
    const alerts = await prisma.notification.findMany({ where: { type: 'PROJECT_SUSPENDED', userId: v.id } });
    expect(alerts).toHaveLength(1);
    expect(alerts[0].body).toContain('Photos were copied');
    expect(alerts[0].body).toContain('50 points');
    expect(await prisma.notification.count({ where: { portalUserId: leaderId, title: 'Project suspended' } })).toBe(1);

    // The audit log has the suspension and every points change.
    const audit = await prisma.auditLog.findMany({ where: { targetId: fake.id }, orderBy: { id: 'asc' } });
    expect(audit.map((a) => a.label)).toEqual(expect.arrayContaining(['Suspended a project', 'Points reversed: project suspended']));
    const pointsEntry = audit.find((a) => a.action === 'PROJECT_SUSPENDED#points')!;
    expect(pointsEntry.details).toMatchObject({ totalPoints: -50 });

    // Lift: with a reason; points and the certificate come back; the waiting bonus waits again.
    expect((await request(app).post(`/portal/projects/${fake.id}/lift-suspension`).set(leaderAuth).send({ reason: 'Checked again, it was real' })).status).toBe(403);
    const lifted = await request(app).post(`/portal/projects/${fake.id}/lift-suspension`).set(ddAuth).send({ reason: 'Checked again, it was real' }).expect(200);
    expect(lifted.body).toMatchObject({ status: 'COMPLETED', suspendReason: null });
    expect(lifted.body.history.map((h: { type: string }) => h.type)).toEqual(expect.arrayContaining(['SUSPENDED', 'SUSPENSION_LIFTED']));
    pts = await request(app).get('/users/me/points').set(v.auth).expect(200);
    expect(pts.body).toMatchObject({ points: 530, suspendedPoints: 0, certificate: { unlocked: true, withdrawn: false } });
    expect((await prisma.bonusPoints.findMany({ where: { projectId: fake.id }, orderBy: { points: 'asc' } })).map((b) => b.status)).toEqual(['ADDED', 'WAITING_APPROVAL']);
    expect(await prisma.auditLog.count({ where: { action: 'PROJECT_SUSPENSION_LIFTED#points', targetId: fake.id } })).toBe(1);
  });

  it('an upcoming suspended project leaves Discover and its RSVPs are cancelled; drafts and pending ones cannot be suspended', async () => {
    const v = await volunteer('kasun@example.org');
    const soon = await project('Next week clean-up', new Date(Date.now() + 7 * DAY));
    await prisma.rsvp.create({ data: { projectId: soon.id, userId: v.id, status: 'GOING' } });
    let up = await request(app).get('/projects?when=UPCOMING&where=MY_CLUB').set(v.auth).expect(200);
    expect(up.body.map((p: { id: string }) => p.id)).toContain(soon.id);

    await request(app).post(`/portal/projects/${soon.id}/suspend`).set(ddAuth).send({ reason: 'Organised by a tobacco brand' }).expect(200);
    up = await request(app).get('/projects?when=UPCOMING&where=MY_CLUB').set(v.auth).expect(200);
    expect(up.body.map((p: { id: string }) => p.id)).not.toContain(soon.id);
    expect(await prisma.rsvp.findFirst({ where: { projectId: soon.id, userId: v.id } })).toMatchObject({ status: 'CANT_GO', cantGoReason: 'Project suspended' });
    expect((await request(app).post(`/projects/${soon.id}/rsvp`).set(v.auth).send({ status: 'GOING', answers: { agreeGuidelines: true } })).status).toBe(404);

    // The portal still lists it (in Past), so the record stays visible.
    const list = await request(app).get('/portal/projects?tab=PAST').set(ddAuth).expect(200);
    expect(list.body.items.find((p: { id: string }) => p.id === soon.id)).toMatchObject({ status: 'SUSPENDED' });

    const pending = await prisma.project.create({ data: { clubId: club.id, status: 'PENDING_REVIEW', title: 'Waiting', createdById: leaderId } });
    expect((await request(app).post(`/portal/projects/${pending.id}/suspend`).set(ddAuth).send({ reason: 'Not a real project at all' })).status).toBe(409);
  });
});
