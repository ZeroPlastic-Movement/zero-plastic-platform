jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase, resetGemTable, SEED_GEM_TABLE } from './helpers';

type Auth = Record<string, string>;

describeDb('Gem table, compulsory activities and profile gems (database)', () => {
  let admin: Auth;
  let leader: Auth;
  let club: { id: string };
  beforeEach(async () => {
    await resetDatabase();
    await resetGemTable();
    const d = await prisma.district.create({ data: { name: 'Colombo' } });
    club = await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Colombo District Club' } });
    const a = await prisma.portalUser.create({ data: { email: 'admin@example.org', name: 'Admin', isSuperAdmin: true } });
    const l = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead', roles: { create: [{ scope: 'CLUB', scopeId: club.id }] } } });
    admin = { Authorization: `Bearer ${signPortalAccessToken({ sub: a.id, superAdmin: true })}` };
    leader = { Authorization: `Bearer ${signPortalAccessToken({ sub: l.id, superAdmin: false })}` };
  });
  afterAll(async () => {
    await resetGemTable();
    await prisma.$disconnect();
  });

  async function volunteer(email: string) {
    const u = await prisma.user.create({ data: { email, detailsCompletedAt: new Date(), profile: { create: { name: email.split('@')[0] } } } });
    await prisma.clubMembership.create({ data: { clubId: club.id, userId: u.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  }

  it('starts with the agreed gem table (no gems for project hours)', async () => {
    const list = (await request(app).get('/portal/admin/gem-activities').set(admin).expect(200)).body.activities;
    expect(list.map((a: { name: string; gems: number }) => [a.name, a.gems])).toEqual(SEED_GEM_TABLE);
    expect(list.some((a: { name: string }) => /hour/i.test(a.name))).toBe(false);
    // Leaders can read it; only the super admin changes it.
    await request(app).get('/portal/gem-activities').set(leader).expect(200);
    expect((await request(app).post('/portal/admin/gem-activities').set(leader).send({ name: 'X', gems: 1 })).status).toBe(403);
  });

  it('super admin adds, edits and removes activities; claims use the activity value; compulsory gates awards', async () => {
    const added = await request(app).post('/portal/admin/gem-activities').set(admin).send({ name: 'Plant a tree', gems: 20 }).expect(201);
    expect(added.body).toMatchObject({ kind: 'CLAIM', removable: true, compulsory: false });
    expect((await request(app).post('/portal/admin/gem-activities').set(admin).send({ name: 'No gems' })).status).toBe(400);
    const orientation = (await prisma.gemActivity.findFirstOrThrow({ where: { name: 'Complete orientation' } })).id;
    await request(app).patch(`/portal/admin/gem-activities/${orientation}`).set(admin).send({ compulsory: true }).expect(200);

    const v = await volunteer('v@example.org');
    let mine = (await request(app).get('/gems/activities').set(v.auth).expect(200)).body;
    expect(mine.awards).toEqual({ eligible: false, missing: [{ id: orientation, name: 'Complete orientation' }] });

    // Automatic activities can't be claimed.
    const profileAct = (await prisma.gemActivity.findUniqueOrThrow({ where: { key: 'PROFILE_COMPLETE' } })).id;
    const claimBody = { title: 'Orientation', description: 'Done', happenedOn: new Date().toISOString().slice(0, 10), photoUrls: ['https://x.org/a.jpg'] };
    expect((await request(app).post('/gems/claims').set(v.auth).send({ ...claimBody, activityId: profileAct })).status).toBe(400);

    const claim = await request(app).post('/gems/claims').set(v.auth).send({ ...claimBody, activityId: orientation }).expect(201);
    expect(claim.body).toMatchObject({ activity: { id: orientation, name: 'Complete orientation', maxGems: 25 }, maxGems: 25 });
    expect((await request(app).post(`/portal/gem-claims/${claim.body.id}/approve`).set(leader).send({ gems: 26 })).status).toBe(400);
    const ok = await request(app).post(`/portal/gem-claims/${claim.body.id}/approve`).set(leader).send({}).expect(200);
    expect(ok.body.gems).toBe(25);
    mine = (await request(app).get('/gems/activities').set(v.auth)).body;
    expect(mine.awards).toEqual({ eligible: true, missing: [] });
    expect(mine.activities.find((a: { id: string }) => a.id === orientation)).toMatchObject({ timesDone: 1, done: true });

    // Leaders see eligibility on the Volunteer's profile.
    const m = await prisma.clubMembership.findFirstOrThrow({ where: { userId: v.id } });
    const profile = await request(app).get(`/portal/clubs/${club.id}/volunteers/${m.id}/gems`).set(leader).expect(200);
    expect(profile.body.awards.eligible).toBe(true);

    // Removing: built-in ones can't be removed; others stop being claimable.
    expect((await request(app).post(`/portal/admin/gem-activities/${profileAct}/archive`).set(admin).send({ archived: true })).status).toBe(400);
    await request(app).post(`/portal/admin/gem-activities/${added.body.id}/archive`).set(admin).send({ archived: true }).expect(200);
    expect((await request(app).post('/gems/claims').set(v.auth).send({ ...claimBody, activityId: added.body.id })).status).toBe(404);
    expect((await request(app).get('/gems/activities').set(v.auth)).body.activities.some((a: { id: string }) => a.id === added.body.id)).toBe(false);
  });

  it('a complete profile earns the profile gems once, at the current value', async () => {
    await request(app)
      .patch(`/portal/admin/gem-activities/${(await prisma.gemActivity.findUniqueOrThrow({ where: { key: 'PROFILE_COMPLETE' } })).id}`)
      .set(admin)
      .send({ gems: 12 })
      .expect(200);
    const u = await prisma.user.create({ data: { email: 'p@example.org', profile: { create: {} } } });
    const auth = { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` };
    await request(app).post('/users/me/details').set(auth).send({ name: 'Piyumi', phone: '0771234567', birthday: '2000-01-01' }).expect(200);
    expect((await request(app).get('/gems').set(auth)).body.totalGems).toBe(25);
    await request(app).patch('/users/me').set(auth).send({ imageUrl: 'https://x.org/me.jpg', skills: ['Photography'] }).expect(200);
    await request(app).patch('/users/me').set(auth).send({ interests: ['Mangroves and tree planting'] }).expect(200);
    const gems = (await request(app).get('/gems').set(auth)).body;
    expect(gems.totalGems).toBe(37);
    expect(gems.history).toEqual([expect.objectContaining({ kind: 'ACTIVITY', gems: 12, title: 'Complete volunteer profile' }), expect.objectContaining({ gems: 25, title: 'Welcome bonus' })]);
  });
});
