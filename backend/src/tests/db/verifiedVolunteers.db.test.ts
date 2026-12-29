jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import { readFileSync } from 'fs';
import path from 'path';
import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { refreshCheckIns, refreshOldRecords } from '../../services/volunteerVerificationService';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const HOUR = 3600_000;
const AT = { latitude: 6.8, longitude: 79.8 };

describeDb('Verified Volunteers (database)', () => {
  let club: { id: string };
  let uni: { id: string };
  let leader: Auth, dd: Auth, admin: Auth;
  let leaderId: string;

  async function portal(email: string, data: object) {
    const u = await prisma.portalUser.create({ data: { email, name: email.split('@')[0], ...data } });
    return { id: u.id, auth: { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: false })}` } as Auth };
  }
  async function volunteer(name: string, clubId = club.id) {
    const user = await prisma.user.create({ data: { email: `${name}@example.org`, detailsCompletedAt: new Date(), profile: { create: { name } } } });
    const m = await prisma.clubMembership.create({ data: { clubId, userId: user.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: user.id, membershipId: m.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, roles: [] })}` } as Auth };
  }
  const project = (title: string, format: 'IN_PERSON' | 'ONLINE' = 'IN_PERSON') =>
    prisma.project.create({
      data: { clubId: club.id, status: 'APPROVED', title, format, startAt: new Date(Date.now() - HOUR), durationMinutes: 180, ...AT, checkInRadiusM: 100, createdById: leaderId },
    });
  const came = (userId: string, projectId: string) => prisma.attendance.create({ data: { userId, projectId, checkedInAt: new Date(), checkInLat: 6.8, checkInLng: 79.8 } });
  const checkIn = (v: { auth: Auth }, projectId: string) => request(app).post(`/projects/${projectId}/check-in`).set(v.auth).send(AT);
  const mine = async (v: { auth: Auth }) => (await request(app).get('/users/me/verification').set(v.auth).expect(200)).body;

  async function oldRecord(id: number, points: number, checkedIn: boolean, userId: string | null = null) {
    await prisma.oldAppProject.upsert({ where: { id: 1 }, create: { id: 1, name: 'Beach clean-up', people: 5 }, update: {} });
    await prisma.oldAppVolunteer.create({ data: { id, firstName: 'Old', lastName: `Person${id}`, userId } });
    await prisma.oldAppEntry.create({ data: { volunteerId: id, projectId: 1, userId, checkedIn, checkedOut: false, marks: points, points } });
  }

  beforeEach(async () => {
    await resetDatabase();
    const d = await prisma.district.create({ data: { name: 'Colombo' } });
    club = await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Colombo District Club' } });
    uni = await prisma.club.create({ data: { districtId: d.id, type: 'UNIVERSITY', name: 'Uni Club', university: 'Uni' } });
    const l = await portal('lead@example.org', { roles: { create: [{ scope: 'CLUB', scopeId: club.id, isCoordinator: true }] } });
    leader = l.auth;
    leaderId = l.id;
    dd = (await portal('dd@example.org', { roles: { create: [{ scope: 'DISTRICT', scopeId: d.id }] } })).auth;
    admin = (await portal('admin@example.org', { isSuperAdmin: true })).auth;
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('a new Volunteer is unverified until the third check-in; a suspended project no longer counts', async () => {
    const v = await volunteer('nimal');
    const [a, b, c] = [await project('A'), await project('B'), await project('C')];
    expect(await mine(v)).toEqual({ verified: false, method: null, verifiedAt: null, note: null, checkIns: 0, checkInsNeeded: 3 });
    await checkIn(v, a.id).expect(200);
    // Out of the area: refused, so it can't count.
    expect((await request(app).post(`/projects/${b.id}/check-in`).set(v.auth).send({ latitude: 7.5, longitude: 80.5 })).status).toBe(422);
    await checkIn(v, b.id).expect(200);
    expect(await mine(v)).toMatchObject({ verified: false, checkIns: 2 });
    expect((await request(app).get('/users/me').set(v.auth)).body.verified).toBe(false);

    // Weak GPS: a leader marks them as here.
    await prisma.rsvp.create({ data: { projectId: c.id, userId: v.id, status: 'GOING' } });
    await request(app).post(`/portal/projects/${c.id}/volunteers/${v.id}/mark-here`).set(leader).expect(200);
    expect(await mine(v)).toMatchObject({ verified: true, method: 'CHECK_INS', note: 'Checked in at 3 projects.', checkIns: 3 });
    expect((await request(app).get('/users/me').set(v.auth)).body.verified).toBe(true);
    expect(await prisma.notification.count({ where: { userId: v.id, title: 'You’re a verified Volunteer' } })).toBe(1);

    await request(app).post(`/portal/projects/${a.id}/suspend`).set(dd).send({ reason: 'Photos were copied from another event' }).expect(200);
    expect(await mine(v)).toMatchObject({ verified: false, checkIns: 2, note: null });
    await request(app).post(`/portal/projects/${a.id}/lift-suspension`).set(dd).send({ reason: 'Checked again, it was real' }).expect(200);
    expect(await mine(v)).toMatchObject({ verified: true, checkIns: 3 });
    await request(app).post(`/portal/projects/${b.id}/cancel`).set(leader).send({ reason: 'WEATHER', note: 'Heavy rain' }).expect(200);
    expect(await mine(v)).toMatchObject({ verified: false, checkIns: 2 });
  });

  it('the one-time update: 100 marks and a check-in, with a comment; nobody else', async () => {
    const p = [await project('A'), await project('B'), await project('C')];
    const bonus = (userId: string, points: number) =>
      prisma.bonusPoints.create({ data: { userId, clubId: club.id, points, reason: 'Helped', status: 'ADDED', createdById: leaderId } });
    const exact = await volunteer('exact');
    await oldRecord(1, 100, true, exact.id);
    const handOnly = await volunteer('handonly');
    await oldRecord(2, 400, false, handOnly.id);
    const low = await volunteer('low');
    await oldRecord(3, 99, true, low.id);
    const mixed = await volunteer('mixed');
    await came(mixed.id, p[0].id);
    await prisma.pointsEntry.create({ data: { userId: mixed.id, projectId: p[0].id, minutes: 60, points: 60 } });
    await bonus(mixed.id, 1200);
    const noShow = await volunteer('noshow');
    await came(noShow.id, p[0].id);
    await prisma.attendanceFix.create({ data: { userId: noShow.id, projectId: p[0].id, status: 'NO_SHOW', minutes: 0, reason: 'Not there', fixedById: leaderId } });
    await bonus(noShow.id, 200);
    const three = await volunteer('three');
    for (const x of p) await came(three.id, x.id);
    const online = await volunteer('online');
    const web = await project('Webinar', 'ONLINE');
    for (const x of [p[0], p[1], web]) await came(online.id, x.id);

    const sql = readFileSync(path.join(__dirname, '../../../prisma/migrations/20261226120000_verified_volunteers/migration.sql'), 'utf8');
    const updates = sql.slice(sql.indexOf('WITH marks')).split(/;\s*\n/).filter((s) => s.trim());
    expect(updates).toHaveLength(2);
    for (const s of updates) await prisma.$executeRawUnsafe(s);

    const users = await prisma.user.findMany({ where: { verifiedAt: { not: null } }, select: { id: true, verifiedMethod: true, verifiedNote: true } });
    expect(new Map(users.map((u) => [u.id, [u.verifiedMethod, u.verifiedNote]]))).toEqual(
      new Map([
        [exact.id, ['PAST_MARKS', 'Verified from past records on 26 Dec 2026: 100 marks and at least one project check-in.']],
        [mixed.id, ['PAST_MARKS', 'Verified from past records on 26 Dec 2026: 1,260 marks and at least one project check-in.']],
        [three.id, ['CHECK_INS', 'Checked in at 3 projects.']],
      ]),
    );

    // The portal: a filter, a number, and the comment on the profile.
    const list = async (path: string, auth: Auth) => (await request(app).get(path).set(auth).expect(200)).body;
    const ids = (b: { items: { userId: string }[] }) => b.items.map((i) => i.userId).sort();
    const yes = [exact.id, mixed.id, three.id].sort();
    const no = [handOnly.id, low.id, noShow.id, online.id].sort();
    expect(ids(await list('/portal/volunteers?verified=true', admin))).toEqual(yes);
    expect(ids(await list('/portal/volunteers?verified=false', admin))).toEqual(no);
    expect(ids(await list(`/portal/clubs/${club.id}/volunteers?verified=true`, leader))).toEqual(yes);
    expect(ids(await list(`/portal/clubs/${club.id}/volunteers?verified=false`, leader))).toEqual(no);
    expect(ids(await list(`/portal/clubs/${club.id}/volunteers?verified=true&q=mixed`, leader))).toEqual([mixed.id]);
    expect(await list('/portal/volunteers/summary', admin)).toMatchObject({ total: 7, verified: 3 });
    expect(await list(`/portal/clubs/${club.id}/volunteers/${mixed.membershipId}`, leader)).toMatchObject({
      verified: true,
      verification: { verified: true, method: 'PAST_MARKS', note: expect.stringContaining('1,260 marks'), checkIns: 1 },
    });
  });

  it('an old record linked later verifies by the same rule, and unlinking takes it back', async () => {
    const v = await volunteer('amaya');
    await oldRecord(1, 250, true);
    await oldRecord(2, 250, false);
    await request(app).post(`/portal/volunteers/${v.id}/old-app/link`).set(admin).send({ oldId: 2, note: 'Met them' }).expect(200);
    expect(await mine(v)).toMatchObject({ verified: false });
    await request(app).post(`/portal/volunteers/${v.id}/old-app/link`).set(admin).send({ oldId: 1, note: 'Met them' }).expect(200);
    expect(await mine(v)).toMatchObject({ verified: true, method: 'PAST_MARKS', note: 'Verified from old app records: 250 marks and at least one project check-in.' });
    await request(app).post(`/portal/volunteers/${v.id}/old-app/unlink`).set(admin).send({ oldId: 1, reason: 'Another person' }).expect(200);
    expect(await mine(v)).toMatchObject({ verified: false, note: null });
  });

  it('verified Volunteers in a university club don’t need a student profile for the certificate and letters', async () => {
    const v = await volunteer('student', uni.id);
    const needs = async () => (await request(app).get('/users/me/letters').set(v.auth).expect(200)).body.needsStudentVerification;
    expect(await needs()).toBe(true);
    for (const t of ['A', 'B', 'C']) await checkIn(v, (await project(t)).id);
    expect(await mine(v)).toMatchObject({ verified: true });
    expect(await needs()).toBe(false);
    expect((await request(app).get('/clubs/me/student-verification').set(v.auth)).body).toEqual({ required: false, status: 'NOT_NEEDED' });

    // A verified student profile still verifies at once, without check-ins.
    const s = await volunteer('newstudent', uni.id);
    await prisma.clubMembership.update({ where: { id: s.membershipId }, data: { verifyStatus: 'VERIFIED', verifiedAt: new Date() } });
    expect(await mine(s)).toMatchObject({ verified: true, method: 'STUDENT', note: 'Verified student profile.', checkIns: 0 });
  });

  it('the head office verifies one Volunteer by hand, with a comment that no recount undoes', async () => {
    const act = (id: string, action: string, body: object, auth = admin) => request(app).post(`/portal/volunteers/${id}/${action}`).set(auth).send(body);
    const solo = await prisma.user.create({ data: { email: 'solo@example.org', detailsCompletedAt: new Date(), profile: { create: { name: 'solo', independentAt: new Date() } } } });
    const soloAuth = { auth: { Authorization: `Bearer ${signAccessToken({ sub: solo.id, roles: [] })}` } };
    const v = await volunteer('inclub');

    for (const auth of [leader, dd]) await act(solo.id, 'verify', { note: 'Checked' }, auth).expect(403);
    await act(solo.id, 'verify', {}).expect(400);
    await act(solo.id, 'verify', { note: 'Known from the partner foundation' }).expect(204);
    await act(solo.id, 'verify', { note: 'Again' }).expect(409);

    const page = (await request(app).get(`/portal/volunteers/${solo.id}`).set(admin).expect(200)).body;
    expect(page.verified).toBe(true);
    expect(page.verification).toMatchObject({ verified: true, method: 'BY_HAND', note: 'Known from the partner foundation', verifiedBy: 'admin', checkIns: 0 });
    const own = await mine(soloAuth);
    expect(own).toMatchObject({ verified: true, method: 'BY_HAND', note: null });
    expect(own.verifiedBy).toBeUndefined();
    const alerts = await prisma.notification.findMany({ where: { userId: solo.id } });
    expect(alerts.map((n) => n.title)).toEqual(['You’re a verified Volunteer']);
    expect(alerts[0].body).not.toContain('foundation');

    // Neither the check-ins nor the old records rule takes it away.
    await refreshCheckIns([solo.id]);
    await refreshOldRecords([solo.id]);
    expect((await mine(soloAuth)).verified).toBe(true);

    // Taken back: unverified again, unless a rule carries it by now.
    await act(solo.id, 'unverify', { reason: 'Wrong person' }, dd).expect(403);
    await act(solo.id, 'unverify', { reason: 'Wrong person' }).expect(204);
    expect(await mine(soloAuth)).toMatchObject({ verified: false, method: null });
    await act(solo.id, 'unverify', { reason: 'Wrong person' }).expect(409);

    await act(v.id, 'verify', { note: 'Met in person' }).expect(204);
    for (const t of ['One', 'Two', 'Three']) await came(v.id, (await project(t)).id);
    await act(v.id, 'unverify', { reason: 'Not needed' }).expect(204);
    expect(await mine(v)).toMatchObject({ verified: true, method: 'CHECK_INS' });
    await act(v.id, 'unverify', { reason: 'Not by hand' }).expect(409);
  });
});
