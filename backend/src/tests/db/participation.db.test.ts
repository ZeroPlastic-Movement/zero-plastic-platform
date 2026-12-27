jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { attendedMinutes, attendanceStatus, distanceMeters, pointsFor } from '../../services/participationService';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const MIN = 60 * 1000;
const DAY = 24 * 60 * MIN;
const PIN = { latitude: 6.838, longitude: 79.863 };

describe('attendance maths', () => {
  const start = new Date('2027-01-10T03:00:00Z');
  const p = { startAt: start, durationMinutes: 180, markingPolicy: 1 };
  it('measures distance', () => {
    expect(distanceMeters(6.838, 79.863, 6.838, 79.863)).toBe(0);
    // ~0.001 deg latitude is ~111 m
    expect(Math.round(distanceMeters(6.838, 79.863, 6.839, 79.863))).toBeGreaterThan(105);
  });
  it('counts minutes inside the window in 15-minute steps', () => {
    const early = new Date(start.getTime() - 20 * MIN);
    expect(attendedMinutes(p, { checkedInAt: early, checkedOutAt: null }, new Date(start.getTime() + 5 * 60 * MIN))).toBe(180);
    expect(attendedMinutes(p, { checkedInAt: new Date(start.getTime() + 10 * MIN), checkedOutAt: new Date(start.getTime() + 70 * MIN) }, start)).toBe(60);
    expect(attendedMinutes(p, { checkedInAt: start, checkedOutAt: new Date(start.getTime() + 44 * MIN) }, start)).toBe(30);
    expect(pointsFor(180, p)).toBe(30);
    expect(pointsFor(45, p)).toBe(7.5);
  });
  it('works out the status from the clock', () => {
    const during = new Date(start.getTime() + 60 * MIN);
    const after = new Date(start.getTime() + 4 * 60 * MIN);
    expect(attendanceStatus(p, { status: 'GOING' }, null, during)).toBe('GOING');
    expect(attendanceStatus(p, { status: 'GOING' }, null, after)).toBe('NO_SHOW');
    expect(attendanceStatus(p, { status: 'CANT_GO' }, null, after)).toBe('CANT_GO');
    expect(attendanceStatus(p, null, { checkedOutAt: null, checkOutType: null }, during)).toBe('CHECKED_IN');
    expect(attendanceStatus(p, null, { checkedOutAt: null, checkOutType: null }, after)).toBe('ATTENDED');
    expect(attendanceStatus(p, null, { checkedOutAt: during, checkOutType: 'EARLY' }, after)).toBe('LEFT_EARLY');
  });
});

describeDb('RSVP and event day (database)', () => {
  let leaderAuth: Auth;
  let ddAuth: Auth;
  let club: { id: string };
  let other: { id: string };

  async function volunteer(email: string, clubId: string, status: 'ACTIVE' | 'PENDING' | 'SUSPENDED' = 'ACTIVE') {
    const user = await prisma.user.create({
      data: { email, detailsCompletedAt: new Date(), profile: { create: { name: email.split('@')[0] } } },
    });
    const m = await prisma.clubMembership.create({ data: { clubId, userId: user.id, status, joinedAt: new Date() } });
    return { id: user.id, membershipId: m.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, roles: [] })}` } as Auth };
  }

  async function project(clubId: string, startAt: Date, extra: object = {}) {
    const leader = await prisma.portalUser.findFirstOrThrow({ where: { email: 'lead@example.org' } });
    return prisma.project.create({
      data: {
        clubId,
        status: 'APPROVED',
        markingPolicy: 1,
        title: 'Beach clean-up',
        format: 'IN_PERSON',
        startAt,
        durationMinutes: 180,
        locationName: 'Beach',
        ...PIN,
        checkInRadiusM: 100,
        createdById: leader.id,
        ...extra,
      },
    });
  }

  beforeEach(async () => {
    await resetDatabase();
    const district = await prisma.district.create({ data: { name: 'Colombo' } });
    club = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo North' } });
    other = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo South' } });
    const leader = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead', roles: { create: [{ scope: 'CLUB', scopeId: club.id }] } } });
    const dd = await prisma.portalUser.create({ data: { email: 'dd@example.org', name: 'DD', roles: { create: [{ scope: 'DISTRICT', scopeId: district.id }] } } });
    leaderAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: leader.id, superAdmin: false })}` };
    ddAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: dd.id, superAdmin: false })}` };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('volunteers RSVP until the start, including to other chapters, and leaders see counts', async () => {
    const p = await project(club.id, new Date(Date.now() + 3 * DAY));
    const a = await volunteer('a@example.org', club.id);
    const b = await volunteer('b@example.org', other.id);
    const pending = await volunteer('p@example.org', club.id, 'PENDING');
    const paused = await volunteer('s@example.org', club.id, 'SUSPENDED');

    const going = await request(app).put(`/projects/${p.id}/rsvp`).set(a.auth).send({ status: 'GOING', answers: { transport: 'OWN', agreeGuidelines: true } });
    expect(going.status).toBe(200);
    expect(going.body.myRsvp.status).toBe('GOING');
    expect(going.body.goingCount).toBe(1);
    await request(app).put(`/projects/${p.id}/rsvp`).set(b.auth).send({ status: 'CANT_GO', cantGoReason: 'Exams' }).expect(200);
    expect((await request(app).put(`/projects/${p.id}/rsvp`).set(pending.auth).send({ status: 'GOING', answers: { transport: 'OWN', agreeGuidelines: true } })).status).toBe(403);
    expect((await request(app).put(`/projects/${p.id}/rsvp`).set(paused.auth).send({ status: 'GOING', answers: { transport: 'OWN', agreeGuidelines: true } })).status).toBe(403);
    expect((await request(app).put(`/projects/${p.id}/rsvp`).set(a.auth).send({ status: 'MAYBE' })).status).toBe(400);

    const detail = await request(app).get(`/projects/${p.id}`).set(b.auth).expect(200);
    expect(detail.body.hostedByOtherClub).toBe(true);
    expect(detail.body.myRsvp).toEqual({ status: 'CANT_GO', cantGoReason: 'Exams', answers: null });
    expect(detail.body.canCheckIn).toBe(false);

    const list = await request(app).get('/projects').set(a.auth).expect(200);
    expect(list.body[0]).toMatchObject({ myRsvp: 'GOING', goingCount: 1 });
    const portalList = await request(app).get('/portal/projects').set(leaderAuth).expect(200);
    expect(portalList.body.items[0].rsvpCount).toBe(1);

    const vols = await request(app).get(`/portal/projects/${p.id}/volunteers`).set(ddAuth).expect(200);
    expect(vols.body.counts).toMatchObject({ going: 1, cantGo: 1, checkedIn: 0 });
    expect(vols.body.canMarkHere).toBe(false);
    const guest = vols.body.volunteers.find((v: { userId: string }) => v.userId === b.id);
    expect(guest).toMatchObject({ status: 'CANT_GO', cantGoReason: 'Exams', membershipId: null });

    // Leader closes RSVP.
    await request(app).put(`/portal/projects/${p.id}/rsvp-closed`).set(leaderAuth).send({ closed: true }).expect(200);
    expect((await request(app).put(`/projects/${p.id}/rsvp`).set(a.auth).send({ status: 'CANT_GO' })).status).toBe(409);
  });

  it('hides the meeting link of an online project until the volunteer is going', async () => {
    const p = await project(club.id, new Date(Date.now() + 3 * DAY), { format: 'ONLINE', meetingUrl: 'https://meet.example.org/x' });
    const a = await volunteer('a@example.org', club.id);
    expect((await request(app).get(`/projects/${p.id}`).set(a.auth)).body.meetingUrl).toBeNull();
    const res = await request(app).put(`/projects/${p.id}/rsvp`).set(a.auth).send({ status: 'GOING', answers: { transport: 'OWN', agreeGuidelines: true } });
    expect(res.body.meetingUrl).toBe('https://meet.example.org/x');
    expect(new Date(res.body.joinOpensAt).getTime()).toBe(p.startAt!.getTime() - 15 * MIN);
    expect((await request(app).post(`/projects/${p.id}/check-in`).set(a.auth).send(PIN)).status).toBe(400);
  });

  it('checks in only inside the radius, checks out early with a confirm, and the leader marks someone as here', async () => {
    const p = await project(club.id, new Date(Date.now() - 30 * MIN));
    const a = await volunteer('a@example.org', club.id);
    const b = await volunteer('b@example.org', club.id);
    const walkIn = await volunteer('w@example.org', other.id);
    // RSVP is closed once the project starts.
    expect((await request(app).put(`/projects/${p.id}/rsvp`).set(a.auth).send({ status: 'GOING', answers: { transport: 'OWN', agreeGuidelines: true } })).status).toBe(409);
    await prisma.rsvp.create({ data: { projectId: p.id, userId: a.id, status: 'GOING' } });
    await prisma.rsvp.create({ data: { projectId: p.id, userId: b.id, status: 'GOING' } });

    const far = await request(app).post(`/projects/${p.id}/check-in`).set(a.auth).send({ latitude: 6.842, longitude: 79.863 });
    expect(far.status).toBe(422);
    expect(far.body.error.code).toBe('OUTSIDE_CHECK_IN_AREA');

    const ok = await request(app).post(`/projects/${p.id}/check-in`).set(a.auth).send({ latitude: 6.8384, longitude: 79.863 });
    expect(ok.status).toBe(200);
    expect(ok.body.myStatus).toBe('CHECKED_IN');
    expect(ok.body.myAttendance.distanceM).toBeLessThanOrEqual(100);
    expect(ok.body.canCheckOut).toBe(true);
    expect((await request(app).post(`/projects/${p.id}/check-in`).set(a.auth).send(PIN)).status).toBe(409);

    // A walk-in from another chapter counts as going.
    await request(app).post(`/projects/${p.id}/check-in`).set(walkIn.auth).send(PIN).expect(200);

    const early = await request(app).post(`/projects/${p.id}/check-out`).set(a.auth).send({});
    expect(early.status).toBe(409);
    expect(early.body.error.code).toBe('CONFIRM_EARLY_CHECK_OUT');
    const out = await request(app).post(`/projects/${p.id}/check-out`).set(a.auth).send({ confirmEarly: true });
    expect(out.status).toBe(200);
    expect(out.body.myStatus).toBe('CHECKED_OUT');
    expect(out.body.myAttendance.checkOutType).toBe('EARLY');

    // Weak GPS: only the chapter's leader, only while live, only RSVP'd volunteers.
    expect((await request(app).post(`/portal/projects/${p.id}/volunteers/${b.id}/mark-here`).set(ddAuth)).status).toBe(403);
    const marked = await request(app).post(`/portal/projects/${p.id}/volunteers/${b.id}/mark-here`).set(leaderAuth);
    expect(marked.status).toBe(200);
    expect(marked.body.canMarkHere).toBe(true);
    expect(marked.body.counts).toMatchObject({ going: 3, checkedIn: 3, checkedOut: 1, earlyCheckOuts: 1 });
    expect(marked.body.volunteers.find((v: { userId: string }) => v.userId === b.id).attendance.markedByLeader).toBe(true);
    expect((await request(app).post(`/portal/projects/${p.id}/volunteers/${b.id}/mark-here`).set(leaderAuth)).status).toBe(409);
  });

  it('after the end: forgotten check-outs count to the end time, early leavers and no-shows are marked', async () => {
    const start = new Date(Date.now() - 4 * 60 * MIN);
    const p = await project(club.id, start);
    const stayed = await volunteer('a@example.org', club.id);
    const left = await volunteer('b@example.org', club.id);
    const noShow = await volunteer('c@example.org', club.id);
    for (const v of [stayed, left, noShow]) await prisma.rsvp.create({ data: { projectId: p.id, userId: v.id, status: 'GOING' } });
    await prisma.attendance.create({ data: { projectId: p.id, userId: stayed.id, checkedInAt: new Date(start.getTime() - 10 * MIN) } });
    await prisma.attendance.create({
      data: { projectId: p.id, userId: left.id, checkedInAt: start, checkedOutAt: new Date(start.getTime() + 50 * MIN), checkOutType: 'EARLY' },
    });

    const res = await request(app).get(`/portal/projects/${p.id}/volunteers`).set(leaderAuth).expect(200);
    const by = (id: string) => res.body.volunteers.find((v: { userId: string }) => v.userId === id);
    expect(by(stayed.id)).toMatchObject({ status: 'ATTENDED', attendance: { minutes: 180, possiblePoints: 30, checkOutType: 'AUTO' } });
    expect(by(left.id)).toMatchObject({ status: 'LEFT_EARLY', attendance: { minutes: 45 } });
    expect(by(noShow.id).status).toBe('NO_SHOW');
    expect(res.body.counts).toMatchObject({ attended: 1, leftEarly: 1, noShow: 1, volunteerHours: 3.75 });
    expect(res.body.canMarkHere).toBe(false);
    expect((await request(app).post(`/projects/${p.id}/check-in`).set(noShow.auth).send(PIN)).status).toBe(409);
    expect((await request(app).post(`/projects/${p.id}/check-out`).set(stayed.auth).send({})).status).toBe(409);

    // App "You forgot to check out" popup (After project 5) reads checkOutType AUTO from my projects.
    const mine = await request(app).get('/users/me/projects?when=PAST').set(stayed.auth).expect(200);
    const item = mine.body.items.find((i: { id: string }) => i.id === p.id);
    expect(item.attendance).toMatchObject({ checkedOutAt: null, checkOutType: 'AUTO' });
    const theirs = await request(app).get('/users/me/projects?when=PAST').set(left.auth).expect(200);
    expect(theirs.body.items.find((i: { id: string }) => i.id === p.id).attendance.checkOutType).toBe('EARLY');

    // Monitor map: zones and check-in pins.
    expect(res.body.zones[0]).toMatchObject({ latitude: PIN.latitude, longitude: PIN.longitude });
  });

  it('moving a volunteer to another chapter cancels their upcoming RSVPs', async () => {
    const soon = await project(club.id, new Date(Date.now() + 3 * DAY));
    const past = await project(club.id, new Date(Date.now() - 2 * DAY));
    const a = await volunteer('a@example.org', club.id);
    await prisma.rsvp.create({ data: { projectId: soon.id, userId: a.id, status: 'GOING' } });
    await prisma.rsvp.create({ data: { projectId: past.id, userId: a.id, status: 'GOING' } });
    await request(app).post(`/portal/clubs/${club.id}/volunteers/${a.membershipId}/move`).set(ddAuth).send({ toClubId: other.id }).expect(204);
    const left = await prisma.rsvp.findMany({ where: { userId: a.id } });
    expect(left.map((r) => r.projectId)).toEqual([past.id]);
  });

  it('marks Volunteers from other clubs as external, by the club they were in on the day', async () => {
    const start = new Date(Date.now() - 2 * DAY);
    const p = await project(club.id, start);
    const longAgo = new Date(Date.now() - 30 * DAY);
    const since = (id: string, createdAt = longAgo) => prisma.user.update({ where: { id }, data: { createdAt, memberships: { updateMany: { where: {}, data: { joinedAt: longAgo } } } } });
    const own = await volunteer('own@example.org', club.id);
    const guest = await volunteer('guest@example.org', other.id);
    const left = await volunteer('left@example.org', club.id);
    const came = await volunteer('came@example.org', other.id);
    const alone = await prisma.user.create({ data: { email: 'alone@example.org', createdAt: longAgo, profile: { create: { name: 'alone' } } } });
    for (const v of [own, guest, left, came]) await since(v.id);
    // Both changed club after the project.
    const changed = new Date(Date.now() - DAY);
    for (const [v, to] of [[left, other], [came, club]] as const) {
      await prisma.clubMembership.update({ where: { id: v.membershipId }, data: { status: 'LEFT', endedAt: changed } });
      await prisma.clubMembership.create({ data: { clubId: to.id, userId: v.id, status: 'ACTIVE', joinedAt: changed } });
    }
    // On the list from before their account existed: their first club counts.
    const imported = await volunteer('imported@example.org', club.id);
    for (const v of [own, guest, left, came, imported, alone]) await prisma.rsvp.create({ data: { projectId: p.id, userId: v.id, status: 'GOING' } });
    for (const v of [own, guest, left]) await prisma.attendance.create({ data: { projectId: p.id, userId: v.id, checkedInAt: start } });

    const seen = async (projectId: string) => {
      const res = await request(app).get(`/portal/projects/${projectId}/volunteers`).set(ddAuth).expect(200);
      return Object.fromEntries(res.body.volunteers.map((v: { name: string; external: boolean; club: { name: string } | null }) => [v.name, [v.external, v.club?.name ?? null]]));
    };
    expect(await seen(p.id)).toEqual({
      own: [false, 'Colombo North'],
      guest: [true, 'Colombo South'],
      left: [false, 'Colombo North'],
      came: [true, 'Colombo South'],
      imported: [false, 'Colombo North'],
      alone: [true, null],
    });

    // Before the start, today's club counts.
    const next = await project(club.id, new Date(Date.now() + 3 * DAY));
    for (const v of [left, came]) await prisma.rsvp.create({ data: { projectId: next.id, userId: v.id, status: 'GOING' } });
    expect(await seen(next.id)).toEqual({ left: [true, 'Colombo South'], came: [false, 'Colombo North'] });

    // Nobody is external on a national project.
    const national = await prisma.project.create({
      data: { clubId: null, isNational: true, status: 'APPROVED', title: 'National', format: 'IN_PERSON', startAt: start, durationMinutes: 60, createdById: p.createdById, districts: { create: [{ districtId: (await prisma.district.findFirstOrThrow()).id }] } },
    });
    await prisma.rsvp.create({ data: { projectId: national.id, userId: guest.id, status: 'GOING' } });
    expect(await seen(national.id)).toEqual({ guest: [false, 'Colombo South'] });
  });
});
