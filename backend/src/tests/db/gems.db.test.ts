jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { gemActivity } from '../../services/gemService';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;
const PHOTO = 'https://media.example.org/kind.jpg';

describe('gemActivity', () => {
  it('buckets by the latest claim', () => {
    const now = new Date('2026-12-19T00:00:00Z');
    expect(gemActivity(null, now)).toBe('NONE');
    expect(gemActivity(new Date(now.getTime() - 30 * DAY), now)).toBe('COLLECTING');
    expect(gemActivity(new Date(now.getTime() - 200 * DAY), now)).toBe('QUIET');
    expect(gemActivity(new Date(now.getTime() - 400 * DAY), now)).toBe('STOPPED');
  });
});

describeDb('Gems / Kindness Quest (database)', () => {
  let club: { id: string; districtId: string };
  let leaderAuth: Auth;
  let ddAuth: Auth;
  let otherLeaderAuth: Auth;

  async function volunteer(email: string, status: 'ACTIVE' | 'SUSPENDED' = 'ACTIVE') {
    const user = await prisma.user.create({ data: { email, detailsCompletedAt: new Date(), profile: { create: { name: email.split('@')[0] } } } });
    const m = await prisma.clubMembership.create({ data: { clubId: club.id, userId: user.id, status, joinedAt: new Date() } });
    return { id: user.id, membershipId: m.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: user.id, roles: [] })}` } as Auth };
  }

  const claim = (extra: object = {}) => ({
    title: 'Helped a neighbour sort recycling',
    description: 'Showed them how to rinse and sort plastics.',
    happenedOn: new Date(Date.now() - DAY).toISOString().slice(0, 10),
    photoUrls: [PHOTO],
    ...extra,
  });

  beforeEach(async () => {
    await resetDatabase();
    const district = await prisma.district.create({ data: { name: 'Colombo' } });
    club = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo North' } });
    const other = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo South' } });
    const leader = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead', roles: { create: [{ scope: 'CLUB', scopeId: club.id }] } } });
    const dd = await prisma.portalUser.create({ data: { email: 'dd@example.org', name: 'DD', roles: { create: [{ scope: 'DISTRICT', scopeId: district.id }] } } });
    const otherLeader = await prisma.portalUser.create({ data: { email: 'lead2@example.org', name: 'Lead2', roles: { create: [{ scope: 'CLUB', scopeId: other.id }] } } });
    leaderAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: leader.id, superAdmin: false })}` };
    ddAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: dd.id, superAdmin: false })}` };
    otherLeaderAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: otherLeader.id, superAdmin: false })}` };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('claim, review, undo, edit gems; DDs only view', async () => {
    const v = await volunteer('kind@example.org');
    // Validation: photos are required, and no future dates.
    expect((await request(app).post('/gems/claims').set(v.auth).send(claim({ photoUrls: [] }))).status).toBe(400);
    expect((await request(app).post('/gems/claims').set(v.auth).send(claim({ happenedOn: new Date(Date.now() + 5 * DAY).toISOString() }))).status).toBe(400);
    const sent = await request(app).post('/gems/claims').set(v.auth).send(claim()).expect(201);
    expect(sent.body).toMatchObject({ status: 'WAITING', gems: null, canResubmit: false });

    let mine = await request(app).get('/gems').set(v.auth).expect(200);
    expect(mine.body).toMatchObject({ totalGems: 25, inReview: 1 }); // the 25-gem welcome bonus

    // Gems page for the leader and the DD.
    let page = await request(app).get(`/portal/clubs/${club.id}/gems`).set(leaderAuth).expect(200);
    expect(page.body).toMatchObject({ canReview: true, metrics: { totalGems: 25, gemHolders: 1, claimsWaiting: 1 }, activity: { COLLECTING: 1 } });
    expect(page.body.waiting[0]).toMatchObject({ id: sent.body.id, photoCount: 1 });
    const ddPage = await request(app).get(`/portal/clubs/${club.id}/gems`).set(ddAuth).expect(200);
    expect(ddPage.body.canReview).toBe(false);
    expect((await request(app).get(`/portal/clubs/${club.id}/gems`).set(otherLeaderAuth)).status).toBe(403);

    // DD can open but not review.
    const ddView = await request(app).get(`/portal/gem-claims/${sent.body.id}`).set(ddAuth).expect(200);
    expect(ddView.body.canReview).toBe(false);
    expect((await request(app).post(`/portal/gem-claims/${sent.body.id}/approve`).set(ddAuth).send({ gems: 3 })).status).toBe(403);
    expect((await request(app).post(`/portal/gem-claims/${sent.body.id}/approve`).set(leaderAuth).send({ gems: 6 })).status).toBe(400);

    // Approve, undo, approve again.
    const ok = await request(app).post(`/portal/gem-claims/${sent.body.id}/approve`).set(leaderAuth).send({ gems: 3 }).expect(200);
    expect(ok.body).toMatchObject({ status: 'APPROVED', gems: 3, canUndo: true, canEditGems: true, reviewedBy: 'Lead' });
    expect((await request(app).post(`/portal/gem-claims/${sent.body.id}/approve`).set(leaderAuth).send({ gems: 2 })).status).toBe(409);
    const undone = await request(app).post(`/portal/gem-claims/${sent.body.id}/undo`).set(leaderAuth).expect(200);
    expect(undone.body).toMatchObject({ status: 'WAITING', gems: null });
    await request(app).post(`/portal/gem-claims/${sent.body.id}/approve`).set(leaderAuth).send({ gems: 3 }).expect(200);

    // Edit gems with a reason; Volunteer sees only the new number. Undo is off after an edit.
    expect((await request(app).put(`/portal/gem-claims/${sent.body.id}/gems`).set(leaderAuth).send({ gems: 3, reason: 'same' })).status).toBe(400);
    const edited = await request(app).put(`/portal/gem-claims/${sent.body.id}/gems`).set(leaderAuth).send({ gems: 4, reason: 'Bigger impact than first thought' }).expect(200);
    expect(edited.body).toMatchObject({ gems: 4, canUndo: false });
    expect(edited.body.edits).toEqual([expect.objectContaining({ oldGems: 3, newGems: 4, by: 'Lead' })]);
    mine = await request(app).get('/gems').set(v.auth).expect(200);
    expect(mine.body).toMatchObject({ totalGems: 29, inReview: 0 });
    expect(mine.body.claims[0]).not.toHaveProperty('edits');

    page = await request(app).get(`/portal/clubs/${club.id}/gems`).set(leaderAuth).expect(200);
    expect(page.body.metrics).toMatchObject({ totalGems: 29, gemHolders: 1, claimsApproved: 1, claimsWaiting: 0 });
    expect(page.body.items[0]).toMatchObject({ userId: v.id, gems: 29, claimsApproved: 1, activity: 'COLLECTING' });

    // Volunteer profile Gems tab.
    const tab = await request(app).get(`/portal/clubs/${club.id}/volunteers/${v.membershipId}/gems`).set(leaderAuth).expect(200);
    expect(tab.body).toMatchObject({ totalGems: 29, waiting: 0 });
    expect(tab.body.claims[0]).toMatchObject({ canEditGems: true, clubName: 'Colombo North' });
  });

  it('rejections: resubmit only for photos or other; final reasons stay final', async () => {
    const v = await volunteer('retry@example.org');
    const a = await request(app).post('/gems/claims').set(v.auth).send(claim()).expect(201);
    const b = await request(app).post('/gems/claims').set(v.auth).send(claim({ title: 'Second' })).expect(201);

    expect((await request(app).post(`/portal/gem-claims/${a.body.id}/reject`).set(leaderAuth).send({ reason: 'OTHER' })).status).toBe(400);
    const ra = await request(app).post(`/portal/gem-claims/${a.body.id}/reject`).set(leaderAuth).send({ reason: 'PHOTOS_DONT_SHOW_ACT' }).expect(200);
    expect(ra.body.nextWaitingId).toBe(b.body.id);
    await request(app).post(`/portal/gem-claims/${b.body.id}/reject`).set(leaderAuth).send({ reason: 'ALREADY_CLAIMED' }).expect(200);

    const mine = await request(app).get('/gems?status=REJECTED').set(v.auth).expect(200);
    const byId = Object.fromEntries(mine.body.claims.map((c: { id: string }) => [c.id, c]));
    expect(byId[a.body.id]).toMatchObject({ canResubmit: true, rejectReasonLabel: 'Photos don’t show the act' });
    expect(byId[b.body.id]).toMatchObject({ canResubmit: false });

    expect((await request(app).post('/gems/claims').set(v.auth).send(claim({ resubmitOf: b.body.id }))).status).toBe(409);
    const again = await request(app).post('/gems/claims').set(v.auth).send(claim({ resubmitOf: a.body.id, photoUrls: [PHOTO, PHOTO] })).expect(201);
    expect(again.body.resubmittedFromId).toBe(a.body.id);
    // Only once.
    expect((await request(app).post('/gems/claims').set(v.auth).send(claim({ resubmitOf: a.body.id }))).status).toBe(409);
    // The leader sees it was resubmitted, with the earlier reason.
    const view = await request(app).get(`/portal/gem-claims/${again.body.id}`).set(leaderAuth).expect(200);
    expect(view.body.earlier).toMatchObject({ id: a.body.id, rejectReasonLabel: 'Photos don’t show the act' });
    // Undo isn't possible once the Volunteer has resubmitted.
    expect((await request(app).post(`/portal/gem-claims/${a.body.id}/undo`).set(leaderAuth)).status).toBe(409);
  });

  it('suspended Volunteers cannot claim; gems stay after switching club', async () => {
    const s = await volunteer('paused@example.org', 'SUSPENDED');
    expect((await request(app).post('/gems/claims').set(s.auth).send(claim())).status).toBe(403);

    const v = await volunteer('mover@example.org');
    const c = await request(app).post('/gems/claims').set(v.auth).send(claim()).expect(201);
    await request(app).post(`/portal/gem-claims/${c.body.id}/approve`).set(leaderAuth).send({ gems: 5 }).expect(200);
    const other = await prisma.club.findFirstOrThrow({ where: { name: 'Colombo South' } });
    await prisma.clubMembership.updateMany({ where: { userId: v.id }, data: { status: 'LEFT' } });
    const m2 = await prisma.clubMembership.create({ data: { clubId: other.id, userId: v.id, status: 'ACTIVE', joinedAt: new Date() } });
    expect((await request(app).get('/gems').set(v.auth).expect(200)).body.totalGems).toBe(30);
    const tab = await request(app).get(`/portal/clubs/${other.id}/volunteers/${m2.id}/gems`).set(otherLeaderAuth).expect(200);
    expect(tab.body.totalGems).toBe(30);
    // The new chapter's leader can see the old claim but not change it.
    expect(tab.body.claims[0]).toMatchObject({ canEditGems: false, clubName: 'Colombo North' });
    expect((await request(app).get(`/portal/gem-claims/${c.body.id}`).set(otherLeaderAuth)).status).toBe(403);
  });
});
