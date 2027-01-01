jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';
import { latestMeetingDate } from '../../services/meetingService';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;
const shift = (date: string, days: number) => new Date(new Date(`${date}T00:00:00Z`).getTime() + days * DAY).toISOString().slice(0, 10);

describeDb('Compulsory meetings: Exco and Coordinators attendance (database)', () => {
  const sat = latestMeetingDate('EXCO');
  const sun = latestMeetingDate('COORDINATORS');
  let districtId: string;
  let club: { id: string };
  let other: { id: string };
  let president: Auth;
  let coordinator: Auth;
  let coordinatorId: string;
  let otherCoordinatorId: string;
  let director: Auth;
  let otherDirector: Auth;
  let pres: string;
  let secretary: string;
  let treasurer: string;
  let plain: string;

  const portal = async (email: string, roles: object[]) => {
    const u = await prisma.portalUser.create({ data: { email, name: email.split('@')[0], roles: { create: roles as never } } });
    return { id: u.id, auth: { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: false })}` } as Auth };
  };
  const volunteer = async (name: string, clubId: string, title?: string) => {
    const u = await prisma.user.create({ data: { email: `${name}@example.org`, detailsCompletedAt: new Date(), profile: { create: { name } } } });
    await prisma.clubMembership.create({ data: { clubId, userId: u.id, status: 'ACTIVE', joinedAt: new Date() } });
    if (title) {
      await prisma.clubPosition.create({ data: { clubId, userId: u.id, term: Number(sat.slice(0, 4)), kind: 'EXCO', title, appointedById: u.id } });
    }
    return u.id;
  };

  beforeEach(async () => {
    await resetDatabase();
    const d = await prisma.district.create({ data: { name: 'Colombo' } });
    const d2 = await prisma.district.create({ data: { name: 'Kandy' } });
    districtId = d.id;
    club = await prisma.club.create({ data: { districtId, type: 'UNIVERSITY', name: 'UoC Club', university: 'UoC' } });
    other = await prisma.club.create({ data: { districtId, type: 'UNIVERSITY', name: 'Moratuwa Club', university: 'UoM' } });
    president = (await portal('pres@example.org', [{ scope: 'CLUB', scopeId: club.id, title: 'President', isClubAdmin: true }])).auth;
    const c = await portal('coord@example.org', [{ scope: 'CLUB', scopeId: club.id, title: 'Coordinator', isCoordinator: true }]);
    coordinator = c.auth;
    coordinatorId = c.id;
    otherCoordinatorId = (await portal('coord2@example.org', [{ scope: 'CLUB', scopeId: other.id, title: 'Coordinator', isCoordinator: true }])).id;
    director = (await portal('dd@example.org', [{ scope: 'DISTRICT', scopeId: districtId }])).auth;
    otherDirector = (await portal('dd2@example.org', [{ scope: 'DISTRICT', scopeId: d2.id }])).auth;
    pres = await volunteer('Amaya', club.id, 'President');
    secretary = await volunteer('Dulani', club.id, 'Secretary');
    treasurer = await volunteer('Yohan', club.id, 'Treasurer');
    plain = await volunteer('Sanduni', club.id);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  const save = (auth: Auth, body: object, date = sat, clubId = club.id) =>
    request(app).put(`/portal/meetings/exco/${date}/clubs/${clubId}`).set(auth).send(body);

  it('works out Present, Represented, Absent and Excused from who attended', async () => {
    const form = await request(app).get(`/portal/meetings/exco/${sat}/clubs/${club.id}`).set(coordinator).expect(200);
    expect(form.body.canRecord).toBe(true);
    expect(form.body.people.map((p: { name: string }) => p.name)).toEqual(['Amaya', 'Dulani', 'Yohan']);
    expect(form.body.people[0].isPresident).toBe(true);

    let r = await save(coordinator, { presentUserIds: [pres, secretary] }).expect(200);
    expect(r.body.record.status).toBe('PRESENT');

    // President away, Secretary came: must say who replaced the President.
    expect((await save(coordinator, { presentUserIds: [secretary] })).status).toBe(400);
    r = await save(coordinator, { presentUserIds: [secretary], representativeUserId: secretary }).expect(200);
    expect(r.body.record).toMatchObject({ status: 'REPRESENTED', representativeUserId: secretary });

    // Any Volunteer of the chapter can stand in, even without a position.
    r = await save(coordinator, { presentUserIds: [], representativeUserId: plain }).expect(200);
    expect(r.body.record.status).toBe('REPRESENTED');
    expect(r.body.people.find((p: { userId: string }) => p.userId === plain)).toBeUndefined();

    // Only officials can be ticked; others come in as the representative.
    expect((await save(coordinator, { presentUserIds: [plain] })).status).toBe(400);

    expect((await save(coordinator, { presentUserIds: [], excused: true })).status).toBe(400);
    r = await save(coordinator, { presentUserIds: [], excused: true, note: 'Exam week' }).expect(200);
    expect(r.body.record.status).toBe('EXCUSED');

    r = await save(coordinator, { presentUserIds: [] }).expect(200);
    expect(r.body.record.status).toBe('ABSENT');
    const alerts = await prisma.notification.findMany({ where: { type: 'MEETING_ABSENT' } });
    expect(alerts.length).toBeGreaterThanOrEqual(2); // President and Coordinator accounts

    // Wrong weekday and future dates are refused.
    expect((await save(coordinator, { presentUserIds: [] }, shift(sat, 1))).status).toBe(400);
    expect((await save(coordinator, { presentUserIds: [] }, shift(sat, 7))).status).toBe(400);
  });

  it('Coordinator and above record; President only views; 7-day window for Coordinators', async () => {
    expect((await save(president, { presentUserIds: [pres] })).status).toBe(403);
    expect((await save(otherDirector, { presentUserIds: [pres] })).status).toBe(403);
    await save(director, { presentUserIds: [pres] }).expect(200);

    const old = shift(sat, -14);
    expect((await save(coordinator, { presentUserIds: [pres] }, old)).status).toBe(403);
    await save(director, { presentUserIds: [pres] }, old).expect(200);

    // The coordinator of another chapter can't record this one.
    const otherCoord = { Authorization: `Bearer ${signPortalAccessToken({ sub: otherCoordinatorId, superAdmin: false })}` };
    expect((await save(otherCoord, { presentUserIds: [pres] })).status).toBe(403);

    const view = await request(app).get(`/portal/meetings/exco/${sat}`).set(president).expect(200);
    expect(view.body.chapters).toEqual([expect.objectContaining({ name: 'UoC Club', status: 'PRESENT', canRecord: false })]);
    const all = await request(app).get(`/portal/meetings/exco/${sat}`).set(director).expect(200);
    expect(all.body.chapters).toHaveLength(2);
  });

  it('shows the chapter record and the Meetings overview', async () => {
    const prev = shift(sat, -7);
    await save(director, { presentUserIds: [pres, secretary, treasurer] }).expect(200);
    await save(director, { presentUserIds: [secretary], representativeUserId: secretary }, prev).expect(200);
    await save(director, { presentUserIds: [] }, shift(sat, -14)).expect(200);

    // The meetings' own year: early in January the last Saturday was last year.
    const rec = await request(app).get(`/portal/clubs/${club.id}/meetings?term=${sat.slice(0, 4)}`).set(president).expect(200);
    if (prev.slice(0, 4) === sat.slice(0, 4) && shift(sat, -14).slice(0, 4) === sat.slice(0, 4)) {
      expect(rec.body).toMatchObject({ held: 3, present: 1, represented: 1, absent: 1, rate: 67 });
      expect(rec.body.history[1].representative).toMatchObject({ name: 'Dulani', title: 'Secretary' });
      const dulani = rec.body.byPerson.find((p: { name: string }) => p.name === 'Dulani');
      expect(dulani).toMatchObject({ attended: 2, missed: 1, stoodIn: 1 });
    }

    const ov = await request(app).get('/portal/meetings?type=EXCO').set(director).expect(200);
    expect(ov.body.district.name).toBe('Colombo');
    expect(ov.body.canRecord).toBe(true);
    const uoc = ov.body.chapters.find((c: { name: string }) => c.name === 'UoC Club');
    expect(uoc.coordinators).toEqual(['coord']);
    expect(uoc.last[0]).toBe('PRESENT');
    expect(ov.body.meetings[0]).toMatchObject({ date: sat, present: 1, notRecorded: 1 });

    const presOv = await request(app).get('/portal/meetings?type=EXCO').set(president).expect(200);
    expect(presOv.body.canRecord).toBe(false);
    expect(presOv.body.chapters).toHaveLength(1);
  });

  it('District Director records the Sunday Coordinators meeting', async () => {
    const body = { districtId, entries: [{ portalUserId: coordinatorId, status: 'PRESENT' }, { portalUserId: otherCoordinatorId, status: 'EXCUSED', note: 'Unwell' }] };
    expect((await request(app).put(`/portal/meetings/coordinators/${sun}`).set(coordinator).send(body)).status).toBe(403);
    expect((await request(app).put(`/portal/meetings/coordinators/${sat}`).set(director).send(body)).status).toBe(400);
    const r = await request(app).put(`/portal/meetings/coordinators/${sun}`).set(director).send(body).expect(200);
    expect(r.body.coordinators.map((c: { status: string }) => c.status).sort()).toEqual(['EXCUSED', 'PRESENT']);

    // Not a Coordinator of this district.
    const dd = await prisma.portalUser.findFirst({ where: { email: 'dd@example.org' } });
    expect((await request(app).put(`/portal/meetings/coordinators/${sun}`).set(director).send({ districtId, entries: [{ portalUserId: dd!.id, status: 'PRESENT' }] })).status).toBe(400);

    // A Coordinator sees only their own attendance.
    const mine = await request(app).get('/portal/meetings?type=COORDINATORS').set(coordinator).expect(200);
    expect(mine.body.canRecord).toBe(false);
    expect(mine.body.coordinators).toEqual([expect.objectContaining({ name: 'coord', present: 1 })]);
    const all = await request(app).get('/portal/meetings?type=COORDINATORS').set(director).expect(200);
    expect(all.body.coordinators).toHaveLength(2);
    expect(all.body.meetings[0]).toMatchObject({ date: sun, present: 1, excused: 1 });

    const audit = await prisma.auditLog.findMany({ where: { label: 'Recorded Coordinators meeting attendance' } });
    expect(audit.length).toBeGreaterThanOrEqual(1);
  });

  it('District Directors and the national team can list active clubs only, in one district or in all', async () => {
    await prisma.club.update({ where: { id: club.id }, data: { performing: true } });
    const kandy = await prisma.district.findFirstOrThrow({ where: { name: 'Kandy' } });
    const far = await prisma.club.create({ data: { districtId: kandy.id, type: 'UNIVERSITY', name: 'Peradeniya Club', university: 'UoP', performing: true } });
    const national = (await portal('nat@example.org', [{ scope: 'NATIONAL' }])).auth;
    const get = async (auth: Auth, path: string) => (await request(app).get(`/portal/meetings${path}`).set(auth).expect(200)).body;
    const names = (rows: Array<{ name: string }>) => rows.map((r) => r.name);

    expect(names((await get(director, '?type=EXCO&clubs=active')).chapters)).toEqual(['UoC Club']);
    expect(names((await get(director, '?type=EXCO&clubs=pending')).chapters)).toEqual(['Moratuwa Club']);
    expect(names((await get(director, '?type=EXCO&clubs=active&districtId=all')).chapters)).toEqual(['UoC Club']);

    await request(app).put(`/portal/meetings/exco/${sat}/clubs/${club.id}`).set(director).send({ presentUserIds: [pres] }).expect(200);
    await request(app).put(`/portal/meetings/exco/${sat}/clubs/${far.id}`).set(national).send({ presentUserIds: [] }).expect(200);
    const all = await get(national, '?type=EXCO&clubs=active&districtId=all');
    expect(all).toMatchObject({ district: null, canRecord: true });
    expect(names(all.districts)).toEqual(['Colombo', 'Kandy']);
    expect(names(all.chapters)).toEqual(['Peradeniya Club', 'UoC Club']);
    expect(all.meetings).toHaveLength(1);
    expect(all.meetings[0]).toMatchObject({ date: sat, present: 1, absent: 1, notRecorded: 0 });
    expect(names((await get(national, '?type=EXCO&clubs=pending&districtId=all')).districts)).toEqual(['Colombo']);
    const form = await get(national, `/exco/${sat}?clubs=active&districtId=all`);
    expect(form.chapters.map((c: { status: string }) => c.status)).toEqual(['ABSENT', 'PRESENT']);

    const sunday = await get(national, `/coordinators/${sun}?clubs=active&districtId=all`);
    expect(sunday.coordinators).toMatchObject([{ portalUserId: coordinatorId, districtId, chapters: ['UoC Club'] }]);
    expect((await get(director, `/coordinators/${sun}?clubs=pending`)).coordinators.map((c: { portalUserId: string }) => c.portalUserId)).toEqual([otherCoordinatorId]);
    // A President still gets only their own chapter.
    expect(names((await get(president, '?type=EXCO')).chapters)).toEqual(['UoC Club']);
  });
});
