jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { displayStatus, missingForSubmit } from '../../services/projectService';
import { describeDb, resetDatabase } from './helpers';

type Role = { scope: 'NATIONAL' | 'DISTRICT' | 'CLUB'; scopeId?: string };
type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

async function portalUser(email: string, opts: { superAdmin?: boolean; roles?: Role[] } = {}) {
  const user = await prisma.portalUser.create({
    data: {
      email,
      name: email.split('@')[0],
      isSuperAdmin: opts.superAdmin ?? false,
      roles: { create: (opts.roles ?? []).map((r) => ({ scope: r.scope, scopeId: r.scopeId })) },
    },
  });
  return { id: user.id, auth: { Authorization: `Bearer ${signPortalAccessToken({ sub: user.id, superAdmin: user.isSuperAdmin })}` } as Auth };
}

async function volunteer(email: string, clubId?: string) {
  const user = await prisma.user.create({
    data: {
      email,
      phone: `+9477${Math.floor(1_000_000 + Math.random() * 8_999_999)}`,
      detailsCompletedAt: new Date(),
      profile: { create: { name: email.split('@')[0] } },
    },
  });
  if (clubId) await prisma.clubMembership.create({ data: { clubId, userId: user.id, status: 'ACTIVE', joinedAt: new Date() } });
  return { id: user.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, roles: [] })}` } as Auth };
}

function fullProject(startAt: Date) {
  return {
    title: 'Beach clean-up',
    coverUrl: 'https://media.example.org/c.jpg',
    description: 'Clean the beach',
    format: 'IN_PERSON',
    sdgGoals: [14, 12],
    startAt: startAt.toISOString(),
    durationMinutes: 180,
    locationName: 'Mount Lavinia beach',
    latitude: 6.838,
    longitude: 79.863,
    checkInRadiusM: 100,
    expectedParticipants: 40,
    documents: [{ fileName: 'permit.pdf', url: 'https://media.example.org/permit.pdf' }],
  };
}

describeDb('Projects and the review step (database)', () => {
  let admin: Awaited<ReturnType<typeof portalUser>>;
  let dd: Awaited<ReturnType<typeof portalUser>>;
  let leader: Awaited<ReturnType<typeof portalUser>>;
  let colombo: { id: string };
  let gampaha: { id: string };
  let club: { id: string };
  let otherClub: { id: string };

  beforeEach(async () => {
    await resetDatabase();
    admin = await portalUser('admin@example.org', { superAdmin: true });
    colombo = (await request(app).post('/portal/districts').set(admin.auth).send({ name: 'Colombo' }).expect(201)).body;
    gampaha = (await request(app).post('/portal/districts').set(admin.auth).send({ name: 'Gampaha' }).expect(201)).body;
    club = (await request(app).post('/portal/clubs').set(admin.auth).send({ districtId: colombo.id, type: 'DISTRICT', name: 'Colombo North' }).expect(201)).body;
    otherClub = (await request(app).post('/portal/clubs').set(admin.auth).send({ districtId: gampaha.id, type: 'DISTRICT', name: 'Gampaha' }).expect(201)).body;
    dd = await portalUser('dd@example.org', { roles: [{ scope: 'DISTRICT', scopeId: colombo.id }] });
    leader = await portalUser('lead@example.org', { roles: [{ scope: 'CLUB', scopeId: club.id }] });
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function draft(body: object = {}, auth = leader.auth, clubId = club.id) {
    const res = await request(app).post('/portal/projects').set(auth).send({ clubId, ...body });
    expect(res.status).toBe(201);
    return res.body as { id: string; status: string };
  }

  async function approvedProject(startAt = new Date(Date.now() + 10 * DAY)) {
    const p = await draft(fullProject(startAt));
    await request(app).post(`/portal/projects/${p.id}/submit`).set(leader.auth).expect(200);
    await request(app).post(`/portal/projects/${p.id}/approve`).set(dd.auth).expect(200);
    return p;
  }

  it('leader saves a half-filled draft, fills it in and sends it for review', async () => {
    const p = await draft({ title: 'Beach clean-up', lastSavedStep: 1 });
    expect(p.status).toBe('DRAFT');

    const early = await request(app).post(`/portal/projects/${p.id}/submit`).set(leader.auth);
    expect(early.status).toBe(400);
    expect(early.body.error.message).toMatch(/coverUrl/);

    // A leader can't pick a date that has passed.
    await request(app).patch(`/portal/projects/${p.id}`).set(leader.auth).send(fullProject(new Date(Date.now() - 60_000))).expect(200);
    expect((await request(app).post(`/portal/projects/${p.id}/submit`).set(leader.auth)).status).toBe(400);

    const ok = await request(app).patch(`/portal/projects/${p.id}`).set(leader.auth).send({ ...fullProject(new Date(Date.now() + 10 * DAY)), lastSavedStep: 4 });
    expect(ok.body.partners).toEqual([]);
    expect(ok.body.latitude).toBeCloseTo(6.838);

    const sent = await request(app).post(`/portal/projects/${p.id}/submit`).set(leader.auth);
    expect(sent.status).toBe(200);
    expect(sent.body.status).toBe('PENDING_REVIEW');
    expect((await request(app).post(`/portal/projects/${p.id}/submit`).set(leader.auth)).status).toBe(409);
    expect((await request(app).patch(`/portal/projects/${p.id}`).set(leader.auth).send({ title: 'X' })).status).toBe(409);
  });

  it('checks radius, chapter access and deactivated chapters when creating', async () => {
    expect((await request(app).post('/portal/projects').set(leader.auth).send({ clubId: club.id, checkInRadiusM: 5 })).status).toBe(400);
    expect((await request(app).post('/portal/projects').set(leader.auth).send({ clubId: otherClub.id })).status).toBe(403);
    expect((await request(app).post('/portal/projects').set(leader.auth).send({ clubId: '00000000-0000-0000-0000-000000000000' })).status).toBe(404);
    expect((await request(app).post('/portal/projects').set(leader.auth).send({ clubId: club.id, sdgGoals: [18] })).status).toBe(400);
    // A District Director is not a chapter leader.
    expect((await request(app).post('/portal/projects').set(dd.auth).send({ clubId: club.id })).status).toBe(403);

    const p = await draft();
    expect((await request(app).patch(`/portal/projects/${p.id}`).set(leader.auth).send({ checkInRadiusM: 1000 })).status).toBe(400);

    await prisma.club.update({ where: { id: club.id }, data: { status: 'DEACTIVATED' } });
    expect((await request(app).post('/portal/projects').set(leader.auth).send({ clubId: club.id })).status).toBe(409);
  });

  it('District Director never sees drafts, reviews the queue and rejects with a reason', async () => {
    const d = await draft({ title: 'Draft only' });
    expect((await request(app).get(`/portal/projects/${d.id}`).set(dd.auth)).status).toBe(404);

    const p = await draft(fullProject(new Date(Date.now() + 20 * DAY)));
    await request(app).post(`/portal/projects/${p.id}/submit`).set(leader.auth).expect(200);
    const soon = await draft({ ...fullProject(new Date(Date.now() + 8 * DAY)), title: 'Soon' });
    await request(app).post(`/portal/projects/${soon.id}/submit`).set(leader.auth).expect(200);

    const queue = await request(app).get('/portal/projects').query({ tab: 'WAITING' }).set(dd.auth);
    expect(queue.body.items.map((x: { title: string }) => x.title)).toEqual(['Soon', 'Beach clean-up']);
    expect(queue.body.waitingForReview).toBe(2);
    const all = await request(app).get('/portal/projects').set(dd.auth);
    expect(all.body.items.find((x: { id: string }) => x.id === d.id)).toBeUndefined();
    const mine = await request(app).get('/portal/projects').query({ tab: 'DRAFTS' }).set(leader.auth);
    expect(mine.body.items.map((x: { id: string }) => x.id)).toEqual([d.id]);

    // Leaders can't review; DDs of another district can't either.
    expect((await request(app).post(`/portal/projects/${p.id}/approve`).set(leader.auth)).status).toBe(403);
    const otherDd = await portalUser('dd2@example.org', { roles: [{ scope: 'DISTRICT', scopeId: gampaha.id }] });
    expect((await request(app).post(`/portal/projects/${p.id}/approve`).set(otherDd.auth)).status).toBe(403);

    expect((await request(app).post(`/portal/projects/${p.id}/reject`).set(dd.auth).send({ reason: 'OTHER' })).status).toBe(400);
    const rej = await request(app).post(`/portal/projects/${p.id}/reject`).set(dd.auth).send({ reason: 'BRAND_NOT_ALLOWED', note: 'Remove the beer brand' });
    expect(rej.status).toBe(200);
    expect(rej.body.status).toBe('REJECTED');
    expect(rej.body.latestReview).toMatchObject({ approved: false, reason: 'BRAND_NOT_ALLOWED', note: 'Remove the beer brand' });
    expect((await request(app).post(`/portal/projects/${p.id}/approve`).set(dd.auth)).status).toBe(409);

    // Leader fixes and resends; it shows as resubmitted.
    await request(app).patch(`/portal/projects/${p.id}`).set(leader.auth).send({ description: 'Fixed: no beer brand' }).expect(200);
    const again = await request(app).post(`/portal/projects/${p.id}/submit`).set(leader.auth);
    expect(again.body.resubmitted).toBe(true);
    const ok = await request(app).post(`/portal/projects/${p.id}/approve`).set(dd.auth);
    expect(ok.body.status).toBe('APPROVED');
    expect(ok.body.history.map((h: { type: string }) => h.type)).toEqual(['CREATED', 'SUBMITTED', 'REJECTED', 'RESUBMITTED', 'APPROVED']);
  });

  it('pending projects past their date can only be rejected', async () => {
    const p = await draft(fullProject(new Date(Date.now() + 10 * DAY)));
    await request(app).post(`/portal/projects/${p.id}/submit`).set(leader.auth).expect(200);
    await prisma.project.update({ where: { id: p.id }, data: { startAt: new Date(Date.now() - DAY) } });
    const got = await request(app).get(`/portal/projects/${p.id}`).set(dd.auth);
    expect(got.body.datePassed).toBe(true);
    expect((await request(app).post(`/portal/projects/${p.id}/approve`).set(dd.auth)).status).toBe(409);
  });

  const post = (id: string, what: string, who: Auth) => request(app).post(`/portal/projects/${id}/${what}`).set(who).send({});
  const edit = (id: string, who: Auth, body: object) => request(app).patch(`/portal/projects/${id}`).set(who).send(body);

  it('sending less than 7 days before the event is allowed and costs marks', async () => {
    const late = await draft(fullProject(new Date(Date.now() + 2 * DAY)));
    const sent = await post(late.id, 'submit', leader.auth).expect(200);
    expect(sent.body).toMatchObject({ status: 'PENDING_REVIEW', shortNoticeMarks: 5 });
    expect((await prisma.notification.findFirstOrThrow({ where: { portalUserId: dd.id, type: 'PROJECT_SUBMITTED' } })).body).toMatch(/It is soon/);
    // Postponing a little keeps the deduction; giving 7 days or more takes it away.
    await post(late.id, 'approve', dd.auth).expect(200);
    const move = (startAt: Date, who = leader.auth) => request(app).put(`/portal/projects/${late.id}/schedule`).set(who).send({ startAt: startAt.toISOString() });
    expect((await move(new Date(Date.now() + 4 * DAY)).expect(200)).body.shortNoticeMarks).toBe(5);
    expect((await move(new Date(Date.now() + 9 * DAY)).expect(200)).body.shortNoticeMarks).toBe(0);
    // Moving it back to a close date costs them again, but not when the super admin does it.
    expect((await move(new Date(Date.now() + 3 * DAY), admin.auth).expect(200)).body.shortNoticeMarks).toBe(0);
    expect((await move(new Date(Date.now() + 2 * DAY)).expect(200)).body.shortNoticeMarks).toBe(5);
    expect((await move(new Date(Date.now() - DAY))).status).toBe(400);
  });

  it('a project sent in time keeps its marks when it is sent again for the same or a later date', async () => {
    const start = new Date(Date.now() + 10 * DAY);
    const p = await draft(fullProject(start));
    expect((await post(p.id, 'submit', leader.auth).expect(200)).body.shortNoticeMarks).toBe(0);
    await post(p.id, 'withdraw', leader.auth).expect(200);
    // As if six days went by.
    const soon = new Date(start.getTime() - 6 * DAY);
    await prisma.project.update({ where: { id: p.id }, data: { startAt: soon, inTimeStartAt: soon } });
    expect((await post(p.id, 'submit', leader.auth).expect(200)).body.shortNoticeMarks).toBe(0);
    await post(p.id, 'withdraw', leader.auth).expect(200);
    await edit(p.id, leader.auth, { startAt: new Date(soon.getTime() - DAY).toISOString() }).expect(200);
    expect((await post(p.id, 'submit', leader.auth).expect(200)).body.shortNoticeMarks).toBe(5);
  });

  it('the super admin can send and approve a project for today, without losing marks', async () => {
    const p = await draft(fullProject(new Date(Date.now() - 60_000)), admin.auth);
    expect((await post(p.id, 'submit', admin.auth).expect(200)).body).toMatchObject({ status: 'PENDING_REVIEW', shortNoticeMarks: 0 });
    expect((await post(p.id, 'approve', dd.auth)).status).toBe(409);
    expect((await post(p.id, 'approve', admin.auth).expect(200)).body.status).toBe('LIVE');
    // One that already ended goes in without an alert to Volunteers.
    await volunteer('v@example.org', club.id);
    const old = await draft(fullProject(new Date(Date.now() - 3 * DAY)), admin.auth);
    await post(old.id, 'submit', admin.auth).expect(200);
    expect((await post(old.id, 'approve', admin.auth).expect(200)).body.status).toBe('COMPLETED');
    expect(await prisma.notification.count({ where: { type: 'NEW_PROJECT' } })).toBe(0);
  });

  it('the super admin edits a project that was already sent, at any stage', async () => {
    const p = await draft({ ...fullProject(new Date(Date.now() + 3 * DAY)), sites: [{ name: 'Gate', latitude: 6.84, longitude: 79.86, checkInRadiusM: 50 }] });
    await post(p.id, 'submit', leader.auth).expect(200);
    for (const who of [leader, dd]) expect((await edit(p.id, who.auth, { title: 'Mine' })).status).toBeGreaterThanOrEqual(403);
    const same = { ...fullProject(new Date()), startAt: undefined, sites: [{ name: 'Gate', latitude: 6.84, longitude: 79.86, checkInRadiusM: 50 }] };
    const site = (await prisma.checkInSite.findFirstOrThrow({ where: { projectId: p.id } })).id;
    const one = await edit(p.id, admin.auth, { ...same, title: 'New name', lastSavedStep: 2 }).expect(200);
    expect(one.body).toMatchObject({ title: 'New name', status: 'PENDING_REVIEW', shortNoticeMarks: 5 });
    expect(one.body.history.at(-1)).toMatchObject({ type: 'EDITED', data: { fields: ['title'] } });
    expect((await prisma.checkInSite.findFirstOrThrow({ where: { projectId: p.id } })).id).toBe(site);
    expect((await edit(p.id, admin.auth, { sdgGoals: [] })).status).toBe(400);
    expect((await edit(p.id, admin.auth, { clearShortNotice: true }).expect(200)).body.shortNoticeMarks).toBe(0);

    await post(p.id, 'approve', dd.auth).expect(200);
    const v = await volunteer('v@example.org', club.id);
    await prisma.rsvp.create({ data: { projectId: p.id, userId: v.id, status: 'GOING' } });
    await edit(p.id, admin.auth, { description: 'Only words' }).expect(200);
    expect(await prisma.notification.count({ where: { type: 'PROJECT_CHANGED' } })).toBe(0);
    const today = new Date(Date.now() + 60 * 60_000);
    const moved = await edit(p.id, admin.auth, { startAt: today.toISOString(), locationName: 'Galle Face' }).expect(200);
    expect(moved.body).toMatchObject({ status: 'APPROVED', startAt: today.toISOString(), shortNoticeMarks: 0 });
    expect((await prisma.notification.findFirstOrThrow({ where: { userId: v.id, type: 'PROJECT_CHANGED' } })).body).toMatch(/now .*meet at Galle Face/);
    // Nothing changed: no new history line.
    expect((await edit(p.id, admin.auth, { locationName: 'Galle Face', clearShortNotice: true }).expect(200)).body.history).toHaveLength(moved.body.history.length);

    // Finished, with a check-in: details and past dates can change, a future date can't.
    await edit(p.id, admin.auth, { startAt: new Date(Date.now() - 2 * DAY).toISOString() }).expect(200);
    await prisma.attendance.create({ data: { projectId: p.id, userId: v.id, checkedInAt: new Date(Date.now() - 2 * DAY) } });
    expect((await edit(p.id, admin.auth, { title: 'After', expectedParticipants: 12 }).expect(200)).body).toMatchObject({ status: 'COMPLETED', title: 'After' });
    expect((await edit(p.id, admin.auth, { startAt: new Date(Date.now() + DAY).toISOString() })).status).toBe(409);
    expect(await prisma.notification.count({ where: { userId: v.id, type: 'PROJECT_CHANGED' } })).toBe(1);
  });

  it('leader withdraws, deletes, closes RSVP and cancels', async () => {
    const p = await draft(fullProject(new Date(Date.now() + 10 * DAY)));
    expect((await request(app).post(`/portal/projects/${p.id}/withdraw`).set(leader.auth)).status).toBe(409);
    await request(app).post(`/portal/projects/${p.id}/submit`).set(leader.auth).expect(200);
    const w = await request(app).post(`/portal/projects/${p.id}/withdraw`).set(leader.auth);
    expect(w.body.status).toBe('WITHDRAWN');
    await request(app).delete(`/portal/projects/${p.id}`).set(leader.auth).expect(204);
    expect((await request(app).get(`/portal/projects/${p.id}`).set(leader.auth)).status).toBe(404);

    const a = await approvedProject();
    expect((await request(app).delete(`/portal/projects/${a.id}`).set(leader.auth)).status).toBe(409);
    const closed = await request(app).put(`/portal/projects/${a.id}/rsvp-closed`).set(leader.auth).send({ closed: true });
    expect(closed.body.rsvpClosed).toBe(true);
    expect((await request(app).post(`/portal/projects/${a.id}/cancel`).set(leader.auth).send({ reason: 'WEATHER' })).status).toBe(400);
    const c = await request(app).post(`/portal/projects/${a.id}/cancel`).set(leader.auth).send({ reason: 'WEATHER', note: 'Heavy rain expected' });
    expect(c.body.status).toBe('CANCELLED');
    expect((await request(app).post(`/portal/projects/${a.id}/cancel`).set(leader.auth).send({ reason: 'WEATHER', note: 'again' })).status).toBe(409);
    expect((await request(app).put(`/portal/projects/${a.id}/rsvp-closed`).set(leader.auth).send({ closed: false })).status).toBe(409);
  });

  it('status follows the clock: approved, live, completed', async () => {
    const a = await approvedProject();
    const row = (await prisma.project.findUnique({ where: { id: a.id } }))!;
    const start = row.startAt!.getTime();
    expect(displayStatus(row, new Date(start - 1000))).toBe('APPROVED');
    expect(displayStatus(row, new Date(start + 60_000))).toBe('LIVE');
    expect(displayStatus(row, new Date(start + 181 * 60_000))).toBe('COMPLETED');
    expect(missingForSubmit({ ...row, format: 'ONLINE', meetingUrl: null })).toEqual(['meetingUrl']);

    await prisma.project.update({ where: { id: a.id }, data: { startAt: new Date(Date.now() - 60_000) } });
    const live = await request(app).get('/portal/projects').query({ tab: 'LIVE' }).set(leader.auth);
    expect(live.body.items.map((x: { id: string }) => x.id)).toEqual([a.id]);
    await prisma.project.update({ where: { id: a.id }, data: { startAt: new Date(Date.now() - 2 * DAY) } });
    const past = await request(app).get('/portal/projects').query({ tab: 'PAST' }).set(leader.auth);
    expect(past.body.items[0].status).toBe('COMPLETED');
    const upcoming = await request(app).get('/portal/projects').query({ tab: 'UPCOMING' }).set(leader.auth);
    expect(upcoming.body.total).toBe(0);
  });

  it('portal list filters by month, format, text and paging', async () => {
    const start = new Date(Date.now() + 40 * DAY);
    await approvedProject(start);
    const month = `${start.getUTCFullYear()}-${String(start.getUTCMonth() + 1).padStart(2, '0')}`;
    expect((await request(app).get('/portal/projects').query({ month }).set(dd.auth)).body.total).toBe(1);
    expect((await request(app).get('/portal/projects').query({ format: 'ONLINE' }).set(dd.auth)).body.total).toBe(0);
    expect((await request(app).get('/portal/projects').query({ q: 'beach' }).set(admin.auth)).body.total).toBe(1);
    expect((await request(app).get('/portal/projects').query({ clubId: otherClub.id }).set(admin.auth)).body.total).toBe(0);
    expect((await request(app).get('/portal/projects').query({ districtId: colombo.id, page: 2, pageSize: 1 }).set(admin.auth)).body.items).toHaveLength(0);
    expect((await request(app).get('/portal/projects').query({ month: '2026-13' }).set(dd.auth)).status).toBe(400);
  });

  it('volunteers see approved projects of their club, district or everywhere', async () => {
    const a = await approvedProject();
    const pendingOne = await draft(fullProject(new Date(Date.now() + 12 * DAY)));
    await request(app).post(`/portal/projects/${pendingOne.id}/submit`).set(leader.auth).expect(200);
    const otherLeader = await portalUser('lead2@example.org', { roles: [{ scope: 'CLUB', scopeId: otherClub.id }] });
    const far = await draft({ ...fullProject(new Date(Date.now() + 15 * DAY)), title: 'Gampaha walk' }, otherLeader.auth, otherClub.id);
    await request(app).post(`/portal/projects/${far.id}/submit`).set(otherLeader.auth).expect(200);
    await request(app).post(`/portal/projects/${far.id}/approve`).set(admin.auth).expect(200);

    const v = await volunteer('v@example.org', club.id);
    const mine = await request(app).get('/projects').set(v.auth);
    expect(mine.body.map((x: { id: string }) => x.id)).toEqual([a.id]);
    expect(mine.body[0].hostedByOtherClub).toBe(false);
    expect(mine.body[0].meetingUrl).toBeNull();

    const everywhere = await request(app).get('/projects').query({ where: 'ALL' }).set(v.auth);
    expect(everywhere.body.map((x: { title: string }) => x.title)).toEqual(['Beach clean-up', 'Gampaha walk']);
    expect(everywhere.body[1].hostedByOtherClub).toBe(true);
    const district = await request(app).get('/projects').query({ where: 'DISTRICT', districtId: gampaha.id }).set(v.auth);
    expect(district.body.map((x: { id: string }) => x.id)).toEqual([far.id]);
    expect((await request(app).get('/projects').query({ where: 'ALL', q: 'walk', format: 'IN_PERSON' }).set(v.auth)).body).toHaveLength(1);
    expect((await request(app).get('/projects').query({ when: 'PAST' }).set(v.auth)).body).toHaveLength(0);

    expect((await request(app).get(`/projects/${a.id}`).set(v.auth)).body.title).toBe('Beach clean-up');
    expect((await request(app).get(`/projects/${pendingOne.id}`).set(v.auth)).status).toBe(404);

    // No club yet: My Club is empty, district falls back to nothing.
    const loner = await volunteer('loner@example.org');
    expect((await request(app).get('/projects').set(loner.auth)).body).toEqual([]);
    expect((await request(app).get('/projects').query({ where: 'DISTRICT' }).set(loner.auth)).body).toEqual([]);

    await prisma.project.update({ where: { id: a.id }, data: { startAt: new Date(Date.now() - 2 * DAY) } });
    const past = await request(app).get('/projects').query({ when: 'PAST' }).set(v.auth);
    expect(past.body.map((x: { status: string }) => x.status)).toEqual(['COMPLETED']);
  });

  it('deactivating a chapter cancels upcoming projects and withdraws pending ones; delete needs no history', async () => {
    const a = await approvedProject();
    const pend = await draft(fullProject(new Date(Date.now() + 12 * DAY)));
    await request(app).post(`/portal/projects/${pend.id}/submit`).set(leader.auth).expect(200);

    await request(app).post(`/portal/clubs/${club.id}/deactivate`).set(dd.auth).send({}).expect(200);
    expect((await prisma.project.findUnique({ where: { id: a.id } }))!.status).toBe('CANCELLED');
    expect((await prisma.project.findUnique({ where: { id: pend.id } }))!.status).toBe('WITHDRAWN');
    expect((await request(app).delete(`/portal/clubs/${club.id}`).set(dd.auth).send({ confirmName: 'Colombo North' })).status).toBe(409);

    // A chapter with only drafts can be deleted; its drafts go with it.
    const fresh = (await request(app).post('/portal/clubs').set(dd.auth).send({ districtId: colombo.id, type: 'DISTRICT', name: 'Fresh' }).expect(201)).body;
    const d = await draft({ title: 'x' }, admin.auth, fresh.id);
    await request(app).delete(`/portal/clubs/${fresh.id}`).set(dd.auth).send({ confirmName: 'Fresh' }).expect(204);
    expect((await prisma.project.findUnique({ where: { id: d.id } }))!.deletedAt).not.toBeNull();
  });

  it('rejects bad ids and unauthenticated calls', async () => {
    expect((await request(app).get('/portal/projects/not-a-uuid').set(leader.auth)).status).toBe(404);
    expect((await request(app).get('/portal/projects')).status).toBe(401);
    expect((await request(app).get('/projects')).status).toBe(401);
    const v = await volunteer('v@example.org');
    // A volunteer token is not a portal token.
    expect((await request(app).get('/portal/projects').set(v.auth)).status).toBe(401);
  });
});
