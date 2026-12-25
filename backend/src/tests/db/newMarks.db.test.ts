jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { attendedMinutes, pointsFor } from '../../services/participationService';
import { contributionMarks, policyOf } from '../../services/markingPolicy';
import { addedTotals, pointsOverview } from '../../services/pointsService';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const NEW = { markingPolicy: 2 };
const OLD = { markingPolicy: 1 };
const REPORT = { plasticKg: 10, bags: 3, wasteSentTo: 'Recycler', peopleReached: 20, photoUrls: ['https://media.example.org/1.jpg'], highlights: 'Good day.' };

describe('marks rules', () => {
  it('new projects: 1 mark a minute, to the minute', () => {
    expect([60, 120, 180, 240].map((m) => pointsFor(m, NEW))).toEqual([60, 120, 180, 240]);
    const p = { ...NEW, startAt: new Date('2027-01-10T03:00:00Z'), durationMinutes: 180 };
    const at = (m: number) => new Date(p.startAt.getTime() + m * MIN);
    expect(attendedMinutes(p, { checkedInAt: at(-10), checkedOutAt: at(44) }, at(300))).toBe(44);
    // A set number of points belongs to the earlier rules only.
    expect(pointsFor(60, { ...NEW, fixedPoints: 500 })).toBe(60);
  });
  it('earlier projects keep 10 an hour and set numbers', () => {
    expect(pointsFor(180, OLD)).toBe(30);
    expect(pointsFor(180, { ...OLD, fixedPoints: 50 })).toBe(50);
    expect(contributionMarks(OLD, 5, 5)).toBe(0);
  });
  it('contribution = stars x 50 x rating / 5', () => {
    expect(contributionMarks(NEW, 3, 3)).toBe(90);
    expect([1, 2, 3, 4, 5].map((s) => contributionMarks(NEW, s, 5))).toEqual([50, 100, 150, 200, 250]);
    expect([1, 2, 3, 4, 5].map((r) => contributionMarks(NEW, 5, r))).toEqual([50, 100, 150, 200, 250]);
  });
  it('refuses an unknown version', () => {
    expect(() => policyOf({ markingPolicy: 9 })).toThrow(/Unknown marking policy/);
  });
});

describeDb('New marks scheme (database)', () => {
  let clubId: string;
  let districtId: string;
  let lead: { id: string; auth: Auth };
  let dd: { id: string; auth: Auth };

  const portal = async (email: string, roles: object[], isSuperAdmin = false) => {
    const u = await prisma.portalUser.create({ data: { email, name: email.split('@')[0], isSuperAdmin, roles: { create: roles as never } } });
    return { id: u.id, auth: { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: isSuperAdmin })}` } as Auth };
  };
  const volunteer = async (email: string) => {
    const u = await prisma.user.create({ data: { email, detailsCompletedAt: new Date(), profile: { create: { name: email.split('@')[0] } } } });
    await prisma.clubMembership.create({ data: { clubId, userId: u.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  };
  const project = (extra: object = {}) =>
    prisma.project.create({
      data: {
        clubId, status: 'APPROVED', title: 'Lagoon cleanup', format: 'IN_PERSON', startAt: new Date(Date.now() - 2 * DAY), durationMinutes: 180,
        latitude: 6.838, longitude: 79.863, checkInRadiusM: 100, createdById: lead.id, ...extra,
      },
    });
  const attend = async (p: { id: string; startAt: Date | null }, userId: string) => {
    await prisma.rsvp.create({ data: { projectId: p.id, userId, status: 'GOING' } });
    await prisma.attendance.create({ data: { projectId: p.id, userId, checkedInAt: p.startAt! } });
  };
  const onCommittee = (projectId: string, userId: string, title = 'Logistics') => prisma.projectRole.create({ data: { projectId, userId, title, createdById: lead.id } });
  const report = (id: string, path = '') => `/portal/projects/${id}/report${path}`;
  const send = async (id: string, auth = lead.auth) => {
    await request(app).put(report(id)).set(auth).send(REPORT).expect(200);
    await request(app).post(report(id, '/submit')).set(auth).expect(200);
  };
  const total = async (userId: string) => (await addedTotals([userId])).get(userId)?.points ?? 0;
  const ledger = async (userId: string) => (await prisma.markTransaction.findMany({ where: { userId } })).reduce((s, t) => s + Number(t.points), 0);

  beforeEach(async () => {
    await resetDatabase();
    const district = await prisma.district.create({ data: { name: 'Colombo' } });
    districtId = district.id;
    clubId = (await prisma.club.create({ data: { districtId, type: 'DISTRICT', name: 'Colombo North' } })).id;
    lead = await portal('lead@example.org', [{ scope: 'CLUB', scopeId: clubId }]);
    dd = await portal('dd@example.org', [{ scope: 'DISTRICT', scopeId: districtId }]);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('projects created now use the new rules, and a project can never switch', async () => {
    const res = await request(app).post('/portal/projects').set(lead.auth).send({ clubId, title: 'New one', suggestedPoints: 40 }).expect(201);
    expect(res.body.markingPolicy).toBe(2);
    await expect(prisma.project.update({ where: { id: res.body.id }, data: { markingPolicy: 1 } })).rejects.toThrow(/cannot be changed/);
  });

  it('rates, previews, gives marks once, corrects with a reason', async () => {
    const p = await project();
    const [head, media, guest] = [await volunteer('head@example.org'), await volunteer('media@example.org'), await volunteer('guest@example.org')];
    await attend(p, head.id);
    await attend(p, guest.id);
    await onCommittee(p.id, head.id, 'Project head');
    await onCommittee(p.id, head.id, 'Logistics');
    await onCommittee(p.id, media.id, 'Design and media');
    await send(p.id);

    const ratings = [{ userId: head.id, rating: 3 }, { userId: media.id, rating: 5 }];
    // Nothing is given without stars and everyone's rating.
    expect((await request(app).post(report(p.id, '/approve')).set(dd.auth).send({})).status).toBe(400);
    const missing = await request(app).post(report(p.id, '/approve')).set(dd.auth).send({ stars: 3, ratings: ratings.slice(0, 1) });
    expect(missing.body.error.message).toMatch(/media/);
    expect((await request(app).post(report(p.id, '/approve')).set(dd.auth).send({ stars: 6, ratings })).status).toBe(400);
    expect((await request(app).post(report(p.id, '/approve')).set(dd.auth).send({ stars: 3, ratings: [...ratings, { userId: guest.id, rating: 5 }] })).status).toBe(409);
    expect((await request(app).post(report(p.id, '/approve')).set(lead.auth).send({ stars: 3, ratings })).status).toBe(403);

    // Draft: seen by the reviewer, not the club, and gives nothing.
    const draft = await request(app).put(report(p.id, '/marks')).set(dd.auth).send({ stars: 3, ratings }).expect(200);
    expect(draft.body.marks).toMatchObject({ stars: 3, canRate: true, confirmedAt: null, participation: { volunteers: 2, minutes: 360, marks: 360 } });
    expect(draft.body.marks.committee).toEqual([
      expect.objectContaining({ name: 'head', title: 'Project head, Logistics', participation: 180, rating: 3, contribution: 90 }),
      expect.objectContaining({ name: 'media', participation: 0, rating: 5, contribution: 150 }),
    ]);
    const club = await request(app).get(report(p.id)).set(lead.auth).expect(200);
    expect(club.body.marks).toMatchObject({ stars: null, canRate: false });
    expect(club.body.marks.committee[0].rating).toBeNull();
    expect(await total(head.id)).toBe(0);

    // Two clicks at the same moment give the marks once.
    const both = await Promise.all([1, 2].map(() => request(app).post(report(p.id, '/approve')).set(dd.auth).send({ stars: 3, ratings })));
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await request(app).post(report(p.id, '/approve')).set(dd.auth).send({ stars: 5, ratings })).status).toBe(409);
    expect((await request(app).put(report(p.id, '/marks')).set(dd.auth).send({ stars: 5, ratings })).status).toBe(409);
    expect([await total(head.id), await total(media.id), await total(guest.id)]).toEqual([270, 150, 180]);
    expect(await prisma.markTransaction.count()).toBe(4);

    const app1 = await request(app).get('/users/me/points').set(head.auth).expect(200);
    expect(app1.body).toMatchObject({ points: 270, hours: 3, breakdown: { participation: 180, contribution: 90, extra: 0, earlierThisApp: 0, oldApp: 0 } });
    expect(app1.body.history[0].items[0]).toMatchObject({ participation: 180, contribution: 90, committee: { title: 'Project head, Logistics', rating: 3 } });

    // Corrections: reviewer only, with a reason, and only the difference is added.
    const fix = { stars: 3, ratings: [{ userId: head.id, rating: 5 }], reason: 'Also ran the registration desk' };
    expect((await request(app).post(report(p.id, '/marks/correct')).set(lead.auth).send(fix)).status).toBe(403);
    expect((await request(app).post(report(p.id, '/marks/correct')).set(dd.auth).send({ ...fix, reason: '' })).status).toBe(400);
    expect((await request(app).post(report(p.id, '/marks/correct')).set(dd.auth).send({ ...fix, ratings: [{ userId: guest.id, rating: 5 }] })).status).toBe(400);
    const fixed = await request(app).post(report(p.id, '/marks/correct')).set(dd.auth).send(fix).expect(200);
    expect(fixed.body.marks.history[0]).toMatchObject({ type: 'MARKS_CORRECTED', by: 'dd', data: { points: 60, reason: fix.reason } });
    expect((await request(app).post(report(p.id, '/marks/correct')).set(dd.auth).send(fix)).status).toBe(400);
    expect([await total(head.id), await total(media.id)]).toEqual([330, 150]);
    // Fewer stars lowers everyone's contribution.
    await request(app).post(report(p.id, '/marks/correct')).set(dd.auth).send({ stars: 1, ratings: [], reason: 'Report counted twice' }).expect(200);
    expect([await total(head.id), await total(media.id), await total(guest.id)]).toEqual([230, 50, 180]);
    for (const v of [head, media, guest]) expect(await ledger(v.id)).toBe(await total(v.id));

    // Records can only be added to.
    await expect(prisma.markTransaction.updateMany({ data: { points: 1 } })).rejects.toThrow(/cannot be changed/);
    const row = await prisma.markTransaction.findFirstOrThrow({ where: { kind: 'CONTRIBUTION' } });
    await expect(prisma.markTransaction.create({ data: { projectId: p.id, userId: row.userId, kind: 'CONTRIBUTION', points: 1, actorId: dd.id } })).rejects.toThrow();
  });

  it('suspension takes both kinds of marks back, lifting returns them, and records match', async () => {
    const p = await project();
    const v = await volunteer('v@example.org');
    await attend(p, v.id);
    await onCommittee(p.id, v.id);
    await send(p.id);
    await request(app).post(report(p.id, '/approve')).set(dd.auth).send({ stars: 5, ratings: [{ userId: v.id, rating: 5 }] }).expect(200);
    expect(await total(v.id)).toBe(430);
    await request(app).post(`/portal/projects/${p.id}/suspend`).set(dd.auth).send({ reason: 'The project never took place' }).expect(200);
    expect([await total(v.id), await ledger(v.id)]).toEqual([0, 0]);
    await request(app).post(`/portal/projects/${p.id}/lift-suspension`).set(dd.auth).send({ reason: 'Checked, it did take place' }).expect(200);
    expect([await total(v.id), await ledger(v.id)]).toEqual([430, 430]);
  });

  it('nobody gives marks to themselves', async () => {
    const p = await project();
    const self = await volunteer('DD@example.org');
    await onCommittee(p.id, self.id);
    await send(p.id);
    const input = { stars: 5, ratings: [{ userId: self.id, rating: 5 }] };
    const mine = await request(app).post(report(p.id, '/approve')).set(dd.auth).send(input);
    expect(mine.status).toBe(403);
    expect((await request(app).get(report(p.id)).set(dd.auth)).body.marks).toMatchObject({ canRate: false, blocked: expect.stringMatching(/committee/) });
    const other = await portal('dd2@example.org', [{ scope: 'DISTRICT', scopeId: districtId }]);
    await request(app).post(report(p.id, '/approve')).set(other.auth).send(input).expect(200);

    // A Director who also leads the club can't approve the report they sent.
    const both = await portal('both@example.org', [{ scope: 'CLUB', scopeId: clubId }, { scope: 'DISTRICT', scopeId: districtId }]);
    const q = await project();
    await send(q.id, both.auth);
    expect((await request(app).post(report(q.id, '/approve')).set(both.auth).send({ stars: 3, ratings: [] })).body.error.message).toMatch(/You sent this report/);
    await request(app).post(report(q.id, '/approve')).set(dd.auth).send({ stars: 3, ratings: [] }).expect(200);
  });

  it('online: people who join get nothing, the committee gets the project time and contribution marks', async () => {
    const p = await project({ format: 'ONLINE', durationMinutes: 60 });
    const [host, viewer] = [await volunteer('host@example.org'), await volunteer('viewer@example.org')];
    await attend(p, viewer.id);
    await onCommittee(p.id, host.id);
    await send(p.id);
    await request(app).post(report(p.id, '/approve')).set(dd.auth).send({ stars: 2, ratings: [{ userId: host.id, rating: 4 }] }).expect(200);
    expect([await total(host.id), await total(viewer.id)]).toEqual([60 + 80, 0]);
  });

  it('a project from before keeps its rules after the change: no stars, 10 an hour, set points allowed', async () => {
    const p = await project(OLD);
    const v = await volunteer('v@example.org');
    await attend(p, v.id);
    await onCommittee(p.id, v.id);
    await send(p.id);
    expect((await request(app).get(report(p.id)).set(dd.auth)).body.marks).toBeNull();
    expect((await request(app).put(report(p.id, '/marks')).set(dd.auth).send({ stars: 3 })).status).toBe(409);
    await request(app).post(report(p.id, '/approve')).set(dd.auth).expect(200);
    expect(await total(v.id)).toBe(30);
    expect(await prisma.markTransaction.count()).toBe(0);
    expect((await pointsOverview(v.id)).breakdown).toMatchObject({ participation: 0, contribution: 0, earlierThisApp: 30 });

    const set = (id: string) => request(app).put(`/portal/projects/${id}/points`).set(dd.auth).send({ fixedPoints: 40 });
    const [before, after] = [await project({ ...OLD, startAt: new Date(Date.now() + DAY) }), await project({ startAt: new Date(Date.now() + DAY) })];
    expect((await set(before.id)).status).toBe(200);
    expect((await set(after.id)).status).toBe(409);
  });

  it('earlier marks and the 500 certificate stay as they are when new marks arrive', async () => {
    const v = await volunteer('v@example.org');
    const before = await project(OLD);
    await prisma.pointsEntry.create({ data: { userId: v.id, projectId: before.id, minutes: 1440, points: 240 } });
    await prisma.bonusPoints.create({ data: { userId: v.id, clubId, points: 70, reason: 'Stall', status: 'ADDED', createdById: dd.id } });
    expect(await pointsOverview(v.id)).toMatchObject({ points: 310, certificate: { unlocked: false }, level: { key: 'ROOKIE' } });
    const p = await project();
    await attend(p, v.id);
    await onCommittee(p.id, v.id);
    await send(p.id);
    await request(app).post(report(p.id, '/approve')).set(dd.auth).send({ stars: 1, ratings: [{ userId: v.id, rating: 1 }] }).expect(200);
    expect(await pointsOverview(v.id)).toMatchObject({
      points: 500, hours: 27, certificate: { unlocked: true, points: 500 }, level: { key: 'CERTIFIED' },
      breakdown: { participation: 180, contribution: 10, extra: 70, earlierThisApp: 240, oldApp: 0 },
    });
    // The older entry was never touched.
    expect(Number((await prisma.pointsEntry.findFirstOrThrow({ where: { projectId: before.id } })).points)).toBe(240);
  });
});
