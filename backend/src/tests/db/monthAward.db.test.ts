jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { monthKey, previousMonth, remindDistrictDirectors, settleAllChapters } from '../../services/monthService';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase, resetGemTable } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

describeDb('Volunteer of the month (database)', () => {
  let district: { id: string };
  let club: { id: string };
  let dd: Auth;
  let otherDd: Auth;
  let leadId: string;

  beforeEach(async () => {
    await resetDatabase();
    await resetGemTable();
    district = await prisma.district.create({ data: { name: 'Colombo' } });
    const gampaha = await prisma.district.create({ data: { name: 'Gampaha' } });
    club = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo District Club' } });
    const l = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead', roles: { create: [{ scope: 'CLUB', scopeId: club.id }] } } });
    const d = await prisma.portalUser.create({ data: { email: 'dd@example.org', name: 'DD', roles: { create: [{ scope: 'DISTRICT', scopeId: district.id }] } } });
    const o = await prisma.portalUser.create({ data: { email: 'dd2@example.org', name: 'DD2', roles: { create: [{ scope: 'DISTRICT', scopeId: gampaha.id }] } } });
    leadId = l.id;
    dd = { Authorization: `Bearer ${signPortalAccessToken({ sub: d.id, superAdmin: false })}` };
    otherDd = { Authorization: `Bearer ${signPortalAccessToken({ sub: o.id, superAdmin: false })}` };
  });
  afterAll(async () => {
    await resetGemTable();
    await prisma.$disconnect();
  });

  async function volunteer(name: string) {
    const u = await prisma.user.create({ data: { email: `${name}@example.org`, detailsCompletedAt: new Date(), profile: { create: { name } } } });
    await prisma.clubMembership.create({ data: { clubId: club.id, userId: u.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  }

  it('peer nominations, ranked candidates, the District Director’s choice, and winners in the app', async () => {
    const month = monthKey();
    const amaya = await volunteer('Amaya');
    const nimal = await volunteer('Nimal');
    const kasun = await volunteer('Kasun');

    // This month: Amaya worked 6 hours and led; Nimal said going but didn't come; Kasun did a good deed.
    const start = new Date(Date.now() - 2 * DAY);
    if (monthKey(start) !== month) start.setTime(Date.now() - 60 * 60 * 1000 * 7);
    const p = await prisma.project.create({
      data: { clubId: club.id, status: 'APPROVED', title: 'Beach clean-up', format: 'IN_PERSON', startAt: start, durationMinutes: 360, createdById: leadId },
    });
    for (const v of [amaya, nimal]) await prisma.rsvp.create({ data: { projectId: p.id, userId: v.id, status: 'GOING' } });
    await prisma.attendance.create({ data: { projectId: p.id, userId: amaya.id, checkedInAt: start } });
    await prisma.pointsEntry.create({ data: { userId: amaya.id, projectId: p.id, minutes: 360, points: 60 } });
    await prisma.projectRole.create({ data: { projectId: p.id, userId: amaya.id, title: 'Project head', createdById: leadId } });
    await prisma.gemClaim.create({
      data: { userId: kasun.id, clubId: club.id, title: 'Helped a school', description: 'x', happenedOn: new Date(), photoUrls: ['https://x.org/a.jpg'], status: 'APPROVED', gems: 5, reviewedAt: new Date() },
    });

    // Peer nominations: not yourself, only your chapter, one a month (can be changed).
    expect((await request(app).put('/users/me/nomination').set(amaya.auth).send({ nomineeId: amaya.id, reason: 'me' })).status).toBe(400);
    const people = await request(app).get('/users/me/chapter-volunteers').set(nimal.auth).expect(200);
    expect(people.body.volunteers.map((v: { name: string }) => v.name).sort()).toEqual(['Amaya', 'Kasun']);
    await request(app).put('/users/me/nomination').set(nimal.auth).send({ nomineeId: kasun.id, reason: 'Always helps' }).expect(200);
    const changed = await request(app).put('/users/me/nomination').set(nimal.auth).send({ nomineeId: amaya.id, reason: 'Led the beach clean-up' }).expect(200);
    expect(changed.body).toMatchObject({ month, nomination: { nomineeId: amaya.id, name: 'Amaya' } });
    await request(app).put('/users/me/nomination').set(kasun.auth).send({ nomineeId: amaya.id, reason: 'Great leader' }).expect(200);

    // Candidates: only this district's DD.
    expect((await request(app).get('/portal/month/candidates').query({ districtId: district.id, month }).set(otherDd)).status).toBe(403);
    const c = await request(app).get('/portal/month/candidates').query({ districtId: district.id, month }).set(dd).expect(200);
    expect(c.body.candidates.map((x: { name: string }) => x.name)).toEqual(['Amaya', 'Kasun']);
    expect(c.body.candidates[0]).toMatchObject({ score: 75, eligible: true, parts: { hours: 6, reliability: 100, leadership: 1, nominations: 2 } });
    expect(c.body.candidates[1].parts).toMatchObject({ gems: 5, goodDeeds: 1 });

    // A compulsory gem activity blocks the choice.
    await prisma.gemActivity.updateMany({ where: { name: 'Complete orientation' }, data: { compulsory: true } });
    expect((await request(app).post('/portal/month/awards').set(dd).send({ month, districtId: district.id, userId: amaya.id })).status).toBe(409);
    await prisma.gemActivity.updateMany({ data: { compulsory: false } });

    expect((await request(app).post('/portal/month/awards').set(dd).send({ month, districtId: district.id, userId: nimal.id })).status).toBe(400);
    const won = await request(app).post('/portal/month/awards').set(dd).send({ month, districtId: district.id, userId: amaya.id, note: 'Led the beach clean-up' }).expect(201);
    expect(won.body).toMatchObject({ name: 'Amaya', month, district: { name: 'Colombo' } });
    expect((await request(app).post('/portal/month/awards').set(dd).send({ month, districtId: district.id, userId: kasun.id })).status).toBe(409);
    expect(await prisma.notification.count({ where: { userId: amaya.id, type: 'MONTH_AWARD' } })).toBe(1);

    const appList = await request(app).get('/users/me/month-awards').query({ month }).set(kasun.auth).expect(200);
    expect(appList.body.awards).toEqual([expect.objectContaining({ name: 'Amaya', note: 'Led the beach clean-up' })]);

    // Undo.
    await request(app).delete(`/portal/month/awards/${won.body.id}`).set(dd).expect(200);
    expect((await request(app).get('/portal/month/awards').set(dd)).body.awards).toEqual([]);
  });

  it('reminds District Directors early in the month, once', async () => {
    const early = new Date('2027-02-02T04:00:00Z');
    expect(previousMonth(early)).toBe('2027-01');
    expect(await remindDistrictDirectors(early)).toBe(2);
    expect(await remindDistrictDirectors(early)).toBe(0);
    expect(await remindDistrictDirectors(new Date('2027-02-15T04:00:00Z'))).toBe(0);
  });

  it('each chapter gets its own Volunteer of the month automatically; its leaders see the ranking', async () => {
    const lead = { Authorization: `Bearer ${signPortalAccessToken({ sub: leadId, superAdmin: false })}` };
    const last = previousMonth();
    const amaya = await volunteer('Amaya');
    const kasun = await volunteer('Kasun');
    const other = await prisma.club.create({ data: { districtId: district.id, type: 'UNIVERSITY', name: 'Uni B' } });

    // Last month: Kasun worked 3 hours, Amaya 1 hour.
    const [y, m] = last.split('-').map(Number);
    const start = new Date(Date.UTC(y, m - 1, 10, 4));
    const p = await prisma.project.create({ data: { clubId: club.id, status: 'APPROVED', title: 'Clean-up', format: 'IN_PERSON', startAt: start, durationMinutes: 180, createdById: leadId } });
    for (const [v, min] of [[kasun, 180], [amaya, 60]] as const) {
      await prisma.rsvp.create({ data: { projectId: p.id, userId: v.id, status: 'GOING' } });
      await prisma.attendance.create({ data: { projectId: p.id, userId: v.id, checkedInAt: start } });
      await prisma.pointsEntry.create({ data: { userId: v.id, projectId: p.id, minutes: min, points: min / 6 } });
    }

    // The chapter's leaders see the ranking and the winner, chosen and saved automatically.
    const r = await request(app).get('/portal/month/chapter').query({ clubId: club.id, month: last }).set(lead).expect(200);
    expect(r.body.ended).toBe(true);
    expect(r.body.candidates.map((c: { name: string }) => c.name)).toEqual(['Kasun', 'Amaya']);
    expect(r.body.winner).toMatchObject({ name: 'Kasun', userId: kasun.id });
    expect(await prisma.chapterMonthAward.count()).toBe(1);
    expect(await prisma.notification.count({ where: { userId: kasun.id, type: 'MONTH_AWARD' } })).toBe(1);
    expect(await prisma.notification.count({ where: { type: 'MONTH_CHAPTER' } })).toBe(1);
    // Looking again doesn't pick or notify twice; the early-month job finds it done.
    await request(app).get('/portal/month/chapter').query({ clubId: club.id, month: last }).set(lead).expect(200);
    expect(await prisma.notification.count({ where: { userId: kasun.id, type: 'MONTH_AWARD' } })).toBe(1);

    // This month is still running: who is leading so far, nothing saved.
    const now = await request(app).get('/portal/month/chapter').query({ clubId: club.id, month: monthKey() }).set(lead).expect(200);
    expect(now.body).toMatchObject({ ended: false, winner: null });

    // Another chapter's page is off limits to this leader; the District Director can look.
    await request(app).get('/portal/month/chapter').query({ clubId: other.id, month: last }).set(lead).expect(403);
    await request(app).get('/portal/month/chapter').query({ clubId: club.id, month: last }).set(dd).expect(200);

    // District candidates show who won their chapter; the app shows the chapter winner.
    const c = await request(app).get('/portal/month/candidates').query({ districtId: district.id, month: last }).set(dd).expect(200);
    expect(c.body.candidates.find((x: { name: string }) => x.name === 'Kasun').chapterWinner).toBe(true);
    const appList = await request(app).get('/users/me/month-awards').set(amaya.auth).expect(200);
    expect(appList.body.chapterAwards).toEqual([expect.objectContaining({ name: 'Kasun', month: last })]);
  });

  it('the early-month job picks every chapter once', async () => {
    const early = new Date('2027-02-02T04:00:00Z');
    const v = await volunteer('Ruwan');
    const start = new Date('2027-01-12T04:00:00Z');
    const p = await prisma.project.create({ data: { clubId: club.id, status: 'APPROVED', title: 'Clean-up', format: 'IN_PERSON', startAt: start, durationMinutes: 120, createdById: leadId } });
    await prisma.attendance.create({ data: { projectId: p.id, userId: v.id, checkedInAt: start } });
    await prisma.pointsEntry.create({ data: { userId: v.id, projectId: p.id, minutes: 120, points: 20 } });
    expect(await settleAllChapters(early)).toBe(1);
    expect(await settleAllChapters(early)).toBe(0);
    expect(await prisma.chapterMonthAward.findFirst()).toMatchObject({ month: '2027-01', userId: v.id });
  });
});
