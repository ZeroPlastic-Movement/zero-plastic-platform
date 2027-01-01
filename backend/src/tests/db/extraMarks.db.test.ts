jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { pointsFor } from '../../services/participationService';
import { addedTotals, pointsOverview } from '../../services/pointsService';
import { describeDb, resetDatabase } from './helpers';

const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const REPORT = { plasticKg: 10, bags: 3, wasteSentTo: 'Recycler', peopleReached: 20, photoUrls: ['https://media.example.org/1.jpg'], highlights: 'Good day.' };

describe('extra marks', () => {
  const p = { markingPolicy: 2, durationMinutes: 180, extraMarks: 70 };
  it('the full time gives all of them, part of the time a share', () => {
    expect(pointsFor(180, p)).toBe(250);
    expect(pointsFor(90, p)).toBe(125);
    expect(pointsFor(100, p)).toBe(139);
    expect(pointsFor(0, p)).toBe(0);
  });
  it('nothing for online, earlier rules or projects without them', () => {
    expect(pointsFor(180, { ...p, format: 'ONLINE' })).toBe(0);
    expect(pointsFor(180, { ...p, markingPolicy: 1 })).toBe(30);
    expect(pointsFor(180, { ...p, extraMarks: 0 })).toBe(180);
  });
});

describeDb('Extra marks on national projects (database)', () => {
  type Auth = Record<string, string>;
  let clubId: string;
  let admin: Auth;
  let national: Auth;
  let lead: Auth;

  const portal = async (email: string, roles: object[], isSuperAdmin = false): Promise<Auth> => {
    const u = await prisma.portalUser.create({ data: { email, name: email.split('@')[0], isSuperAdmin, roles: { create: roles as never } } });
    return { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: isSuperAdmin })}` };
  };
  const volunteer = async (email: string) => {
    const u = await prisma.user.create({ data: { email, detailsCompletedAt: new Date(), profile: { create: { name: email.split('@')[0] } } } });
    await prisma.clubMembership.create({ data: { clubId, userId: u.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  };
  const fields = (startAt: Date) => ({
    title: 'National cleanup', coverUrl: 'https://media.example.org/c.jpg', description: 'All island.', format: 'IN_PERSON', sdgGoals: [14], startAt: startAt.toISOString(),
    durationMinutes: 180, locationName: 'Galle Face', latitude: 6.92, longitude: 79.84, checkInRadiusM: 100, expectedParticipants: 50,
  });

  beforeEach(async () => {
    await resetDatabase();
    const district = await prisma.district.create({ data: { name: 'Colombo' } });
    clubId = (await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo North' } })).id;
    admin = await portal('admin@example.org', [], true);
    national = await portal('national@example.org', [{ scope: 'NATIONAL' }]);
    lead = await portal('lead@example.org', [{ scope: 'CLUB', scopeId: clubId }]);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('only the super admin, only on national projects', async () => {
    const body = fields(new Date(Date.now() + 20 * DAY));
    await request(app).post('/portal/projects').set(lead).send({ ...body, clubId, extraMarks: 70 }).expect(400);
    await request(app).post('/portal/projects').set(admin).send({ ...body, clubId, extraMarks: 70 }).expect(400);
    await request(app).post('/portal/national-projects').set(national).send({ ...body, extraMarks: 70 }).expect(403);
    await request(app).post('/portal/national-projects').set(admin).send({ ...body, extraMarks: 1001 }).expect(400);
    const made = await request(app).post('/portal/national-projects').set(admin).send({ ...body, extraMarks: 70 }).expect(201);
    expect(made.body.extraMarks).toBe(70);
    // The national team can still edit the draft, and the extra marks stay.
    const edited = await request(app).patch(`/portal/projects/${made.body.id}`).set(national).send({ title: 'Renamed' }).expect(200);
    expect(edited.body).toMatchObject({ title: 'Renamed', extraMarks: 70 });
    await request(app).patch(`/portal/projects/${made.body.id}`).set(national).send({ extraMarks: 90 }).expect(403);
  });

  it('added to a published project: the app shows the total, Volunteers get it, then it is fixed', async () => {
    const made = await request(app).post('/portal/national-projects').set(admin).send(fields(new Date(Date.now() + 20 * DAY))).expect(201);
    const id = made.body.id as string;
    await request(app).post(`/portal/projects/${id}/submit`).set(admin).expect(200);
    const [full, half] = [await volunteer('full@example.org'), await volunteer('half@example.org')];
    const inApp = async () => (await request(app).get(`/projects/${id}`).set(full.auth).expect(200)).body;
    expect(await inApp()).toMatchObject({ markingPolicy: 2, fixedPoints: 180 });

    await request(app).patch(`/portal/projects/${id}`).set(admin).send({ extraMarks: 70 }).expect(200);
    // Released app versions show fixedPoints only for version 1 projects.
    expect(await inApp()).toMatchObject({ markingPolicy: 1, fixedPoints: 250, isNational: true });
    const event = await prisma.projectEvent.findFirstOrThrow({ where: { projectId: id, type: 'EDITED' } });
    expect(event.data).toMatchObject({ fields: ['extraMarks'], extraMarksFrom: 0, extraMarksTo: 70 });

    // It took place two days ago: one Volunteer stayed, one left half way.
    const startAt = new Date(Date.now() - 2 * DAY);
    await prisma.project.update({ where: { id }, data: { startAt } });
    for (const v of [full, half]) await prisma.rsvp.create({ data: { projectId: id, userId: v.id, status: 'GOING' } });
    await prisma.attendance.create({ data: { projectId: id, userId: full.id, checkedInAt: startAt } });
    await prisma.attendance.create({ data: { projectId: id, userId: half.id, checkedInAt: startAt, checkedOutAt: new Date(startAt.getTime() + 90 * MIN), checkOutType: 'EARLY' } });
    expect((await pointsOverview(full.id)).pendingPoints).toBe(250);

    await request(app).put(`/portal/projects/${id}/report`).set(admin).send(REPORT).expect(200);
    await request(app).post(`/portal/projects/${id}/report/submit`).set(admin).expect(200);
    const page = await request(app).get(`/portal/projects/${id}/report`).set(national).expect(200);
    expect(page.body.marks).toMatchObject({ extraMarks: 70, participation: { volunteers: 2, minutes: 270, marks: 375 } });
    await request(app).post(`/portal/projects/${id}/report/approve`).set(national).send({ stars: 3, ratings: [] }).expect(200);
    const totals = await addedTotals([full.id, half.id]);
    expect([totals.get(full.id)?.points, totals.get(half.id)?.points]).toEqual([250, 125]);
    // Hours stay the real time.
    expect((await pointsOverview(full.id)).hours).toBe(3);
    const ledger = await prisma.markTransaction.findMany({ where: { projectId: id }, orderBy: { points: 'desc' } });
    expect(ledger.map((t) => [Number(t.points), t.minutes])).toEqual([[250, 180], [125, 90]]);

    await request(app).patch(`/portal/projects/${id}`).set(admin).send({ extraMarks: 100 }).expect(409);
    // Other edits that send the same number still work.
    await request(app).patch(`/portal/projects/${id}`).set(admin).send({ title: 'New name', extraMarks: 70 }).expect(200);
  });
});
