jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { runReminders } from '../../services/reminderService';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const HOUR = 60 * 60 * 1000;
const going = { status: 'GOING', answers: { transport: 'OWN', agreeGuidelines: true } };

describeDb('Event reminders, schedule changes and calendar (database)', () => {
  let club: { id: string };
  let leader: Auth;
  let dd: { id: string };
  let leaderId: string;

  beforeEach(async () => {
    await resetDatabase();
    const d = await prisma.district.create({ data: { name: 'Colombo' } });
    club = await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Colombo District Club' } });
    const l = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead', roles: { create: [{ scope: 'CLUB', scopeId: club.id }] } } });
    dd = await prisma.portalUser.create({ data: { email: 'dd@example.org', name: 'DD', roles: { create: [{ scope: 'DISTRICT', scopeId: d.id }] } } });
    leaderId = l.id;
    leader = { Authorization: `Bearer ${signPortalAccessToken({ sub: l.id, superAdmin: false })}` };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function volunteer(email: string) {
    const u = await prisma.user.create({ data: { email, detailsCompletedAt: new Date(), profile: { create: { name: email.split('@')[0] } } } });
    await prisma.clubMembership.create({ data: { clubId: club.id, userId: u.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  }
  const project = (startAt: Date, extra: object = {}) =>
    prisma.project.create({
      data: {
        clubId: club.id, status: 'APPROVED', title: 'Beach clean-up', format: 'IN_PERSON', startAt, durationMinutes: 120,
        locationName: 'Mount Lavinia beach', latitude: 6.83, longitude: 79.86, checkInRadiusM: 100, createdById: leaderId, ...extra,
      },
    });
  const titles = async (userId: string) =>
    (await prisma.notification.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } })).map((n) => n.title);

  it('confirms the RSVP once, then 3 days, 1 day and 2 hours before', async () => {
    const start = new Date(Date.now() + 70 * HOUR);
    const p = await project(start);
    const v = await volunteer('v@example.org');
    await request(app).put(`/projects/${p.id}/rsvp`).set(v.auth).send(going).expect(200);
    await request(app).put(`/projects/${p.id}/rsvp`).set(v.auth).send({ ...going, answers: { ...going.answers, transport: 'PUBLIC' } }).expect(200);
    expect(await titles(v.id)).toEqual(["You're going: Beach clean-up"]);

    expect(await runReminders(new Date(start.getTime() - 70 * HOUR))).toBe(1);
    expect(await runReminders(new Date(start.getTime() - 69 * HOUR))).toBe(0);
    // The day before, the leaders get theirs too.
    expect(await runReminders(new Date(start.getTime() - 20 * HOUR))).toBe(2);
    expect(await prisma.notification.findFirst({ where: { type: 'PROJECT_TOMORROW' } })).toMatchObject({ title: 'Tomorrow: Beach clean-up' });
    expect(await runReminders(new Date(start.getTime() - 90 * 60 * 1000))).toBe(1);
    expect(await titles(v.id)).toEqual(["You're going: Beach clean-up", 'In 3 days: Beach clean-up', 'Tomorrow: Beach clean-up', 'Starting soon: Beach clean-up']);

    // Someone who said "can't go" gets nothing.
    const no = await volunteer('no@example.org');
    await request(app).put(`/projects/${p.id}/rsvp`).set(no.auth).send({ status: 'CANT_GO' }).expect(200);
    await runReminders(new Date(start.getTime() - 60 * 60 * 1000));
    expect(await titles(no.id)).toEqual([]);
  });

  it('moving an approved project tells Volunteers and the District Director and resends reminders', async () => {
    const start = new Date(Date.now() + 50 * HOUR);
    const p = await project(start);
    const v = await volunteer('v@example.org');
    await request(app).put(`/projects/${p.id}/rsvp`).set(v.auth).send(going).expect(200);
    await runReminders(new Date(start.getTime() - 50 * HOUR));
    expect(await prisma.projectReminder.count({ where: { kind: 'DAYS_3' } })).toBe(1);

    expect((await request(app).put(`/portal/projects/${p.id}/schedule`).set(leader).send({})).status).toBe(400);
    expect((await request(app).put(`/portal/projects/${p.id}/schedule`).set(leader).send({ meetingUrl: 'https://meet.example.org' })).status).toBe(400);
    const later = new Date(start.getTime() + 24 * HOUR);
    const res = await request(app)
      .put(`/portal/projects/${p.id}/schedule`)
      .set(leader)
      .send({ startAt: later.toISOString(), locationName: 'Wellawatte beach', latitude: 6.87, longitude: 79.86, note: 'High tide on Saturday' })
      .expect(200);
    expect(res.body).toMatchObject({ locationName: 'Wellawatte beach', latitude: 6.87 });
    expect(new Date(res.body.startAt).getTime()).toBe(later.getTime());
    expect(res.body.history.map((h: { type: string }) => h.type)).toContain('SCHEDULE_CHANGED');
    expect(await prisma.projectReminder.count({ where: { kind: 'DAYS_3' } })).toBe(0);
    const changed = await prisma.notification.findFirstOrThrow({ where: { userId: v.id, type: 'PROJECT_CHANGED' } });
    expect(changed.body).toMatch(/meet at Wellawatte beach.*High tide/);
    expect(await prisma.notification.count({ where: { portalUserId: dd.id, type: 'PROJECT_CHANGED' } })).toBe(1);
    await runReminders(new Date(later.getTime() - 60 * HOUR));
    expect(await prisma.projectReminder.count({ where: { kind: 'DAYS_3' } })).toBe(1);
  });

  it('asks those who attended for feedback after the project, once', async () => {
    const start = new Date(Date.now() - 3 * HOUR);
    const p = await project(start);
    const came = await volunteer('came@example.org');
    const rated = await volunteer('rated@example.org');
    for (const v of [came, rated]) {
      await prisma.rsvp.create({ data: { projectId: p.id, userId: v.id, status: 'GOING' } });
      await prisma.attendance.create({ data: { projectId: p.id, userId: v.id, checkedInAt: start } });
    }
    await prisma.feedback.create({ data: { projectId: p.id, userId: rated.id, rating: 5 } });
    expect(await runReminders()).toBe(1);
    expect(await runReminders()).toBe(0);
    expect(await titles(came.id)).toEqual(['How was Beach clean-up?']);
    expect(await titles(rated.id)).toEqual([]);
  });

  it('adds to Google Calendar or downloads an .ics file', async () => {
    const start = new Date('2027-01-09T03:00:00Z');
    const p = await project(start, { description: 'Bring water, hat; gloves given' });
    const v = await volunteer('v@example.org');
    const detail = await request(app).get(`/projects/${p.id}`).set(v.auth).expect(200);
    expect(detail.body.calendar.googleUrl).toContain('dates=20270109T030000Z%2F20270109T050000Z');
    const ics = await request(app).get(detail.body.calendar.icsPath).set(v.auth).expect(200);
    expect(ics.headers['content-type']).toMatch(/text\/calendar/);
    expect(ics.text).toContain('DTSTART:20270109T030000Z');
    expect(ics.text).toContain('SUMMARY:Beach clean-up');
    expect(ics.text).toContain('DESCRIPTION:Bring water\\, hat\\; gloves given');
    expect((await request(app).get(detail.body.calendar.icsPath)).status).toBe(401);
  });

  it('reminds leaders when the report is due in 3 days and on the due date', async () => {
    const start = new Date(Date.now() - 5 * 24 * HOUR);
    const p = await project(start);
    const end = start.getTime() + 2 * HOUR;
    expect(await runReminders(new Date(end + 3 * 24 * HOUR))).toBe(0);
    expect(await runReminders(new Date(end + 4.5 * 24 * HOUR))).toBe(1);
    expect(await runReminders(new Date(end + 7 * 24 * HOUR + HOUR))).toBe(1);
    expect(await runReminders(new Date(end + 7 * 24 * HOUR + 2 * HOUR))).toBe(0);
    const msgs = await prisma.notification.findMany({ where: { type: 'REPORT_DUE' }, orderBy: { createdAt: 'asc' } });
    expect(msgs.map((m) => m.title)).toEqual(['Report due in 3 days: Beach clean-up', 'Report due today: Beach clean-up']);
    expect(msgs[0].link).toBe(`/reports/view/?projectId=${p.id}`);
  });
});
