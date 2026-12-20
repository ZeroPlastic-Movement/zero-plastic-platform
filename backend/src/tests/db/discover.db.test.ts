jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { weekendRange } from '../../services/discoverService';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;
const going = (extra: object = {}) => ({ status: 'GOING', answers: { transport: 'OWN', agreeGuidelines: true, ...extra } });

describeDb('Skills, Discover and RSVP questions (database)', () => {
  let leader: Auth;
  let leaderId: string;
  let colombo: { id: string };
  let galle: { id: string };
  let cmbClub: { id: string };
  let uni: { id: string };

  async function volunteer(email: string, clubId: string | null, opts: { done?: boolean } = { done: true }) {
    const u = await prisma.user.create({
      data: { email, detailsCompletedAt: opts.done ? new Date() : null, profile: { create: { name: email.split('@')[0] } } },
    });
    if (clubId) await prisma.clubMembership.create({ data: { clubId, userId: u.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  }

  async function project(clubId: string, extra: object = {}) {
    return prisma.project.create({
      data: {
        clubId,
        status: 'APPROVED',
        title: 'Beach clean-up',
        format: 'IN_PERSON',
        startAt: new Date(Date.now() + 3 * DAY),
        durationMinutes: 180,
        locationName: 'Mount Lavinia beach',
        latitude: 6.8301,
        longitude: 79.8636,
        checkInRadiusM: 100,
        createdById: leaderId,
        ...extra,
      },
    });
  }

  beforeEach(async () => {
    await resetDatabase();
    colombo = await prisma.district.create({ data: { name: 'Colombo' } });
    galle = await prisma.district.create({ data: { name: 'Galle' } });
    cmbClub = await prisma.club.create({ data: { districtId: colombo.id, type: 'DISTRICT', name: 'Colombo District Club' } });
    uni = await prisma.club.create({ data: { districtId: colombo.id, type: 'UNIVERSITY', name: 'UoC Club', university: 'University of Colombo' } });
    const l = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead', roles: { create: [{ scope: 'CLUB', scopeId: cmbClub.id }] } } });
    leaderId = l.id;
    leader = { Authorization: `Bearer ${signPortalAccessToken({ sub: l.id, superAdmin: false })}` };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('sign-up takes any country’s mobile number (Sri Lanka by default), skills and interests', async () => {
    const v = await volunteer('v@example.org', null, { done: false });
    const base = { name: 'Amaya Silva', birthday: '2001-01-01' };
    expect((await request(app).post('/users/me/details').set(v.auth).send({ ...base, phone: '12345' })).status).toBe(400);
    const done = await request(app)
      .post('/users/me/details')
      .set(v.auth)
      .send({ ...base, phone: '077 123 4567', skills: ['photography', 'Drone flying', ' '], interests: ['Mangroves and tree planting'] })
      .expect(200);
    expect(done.body.phone).toBe('+94771234567');
    expect(done.body.profile.skills).toEqual(['Photography', 'Drone flying']);
    expect(done.body.profile.interests).toEqual(['Mangroves and tree planting']);

    // A foreign number, with its country code or with the country picked.
    const uk = await volunteer('uk@example.org', null, { done: false });
    const ukDone = await request(app).post('/users/me/details').set(uk.auth).send({ ...base, phone: '07911 123456', phoneCountry: 'GB' }).expect(200);
    expect(ukDone.body.phone).toBe('+447911123456');
    const de = await volunteer('de@example.org', null, { done: false });
    expect((await request(app).post('/users/me/details').set(de.auth).send({ ...base, phone: '+49 1512 3456789' }).expect(200)).body.phone).toBe('+4915123456789');

    // Skills can be changed later.
    const edited = await request(app).patch('/users/me').set(v.auth).send({ skills: ['Translation', 'Sinhala to Tamil translation'] }).expect(200);
    expect(edited.body.profile.skills).toEqual(['Translation', 'Sinhala to Tamil translation']);

    const options = await request(app).get('/projects/options').expect(200);
    expect(options.body.skills).toContain('Photography');
    expect(options.body.causes).toContain('Beach and coastal clean-up');
  });

  it('Discover filters projects from every chapter', async () => {
    const v = await volunteer('v@example.org', cmbClub.id);
    await prisma.profile.update({ where: { userId: v.id }, data: { skills: ['Photography'] } });
    const weekend = weekendRange();
    const beach = await project(cmbClub.id, {
      title: 'Beach clean-up',
      causes: ['Beach and coastal clean-up'],
      skillsNeeded: ['Photography'],
      familyFriendly: true,
      transportProvided: true,
      maxVolunteers: 1,
      // Saturday morning, or soon if the weekend has already started.
      startAt: new Date(Math.max(weekend.from.getTime() + 8 * 60 * 60 * 1000, Date.now() + 30 * 60 * 1000)),
    });
    const beachThisWeekend = beach.startAt!.getTime() < weekend.to.getTime();
    const uniTalk = await project(uni.id, { title: 'Plastic talk', format: 'ONLINE', latitude: null, longitude: null, checkInRadiusM: null, durationMinutes: 60, causes: ['Plastic awareness and education'], startAt: new Date(weekend.to.getTime() + 2 * DAY) });
    const galleClub = await prisma.club.create({ data: { districtId: galle.id, type: 'DISTRICT', name: 'Galle District Club' } });
    const far = await project(galleClub.id, { title: 'Galle fort clean-up', latitude: 6.0269, longitude: 80.217, durationMinutes: 480, startAt: new Date(weekend.to.getTime() + 3 * DAY) });

    const ids = async (q: string) =>
      ((await request(app).get(`/projects/discover${q}`).set(v.auth).expect(200)).body.items as Array<{ id: string }>).map((p) => p.id).sort();

    expect(await ids('')).toEqual([beach.id, uniTalk.id, far.id].sort());
    expect(await ids('?lat=6.9271&lng=79.8612&radiusKm=20')).toEqual([beach.id]);
    expect(await ids('?weekend=true')).toEqual(beachThisWeekend ? [beach.id] : []);
    expect(await ids(`?districtId=${galle.id}`)).toEqual([far.id]);
    expect(await ids(`?clubId=${uni.id}`)).toEqual([uniTalk.id]);
    expect(await ids('?cause=plastic%20awareness%20and%20education')).toEqual([uniTalk.id]);
    expect(await ids('?format=ONLINE')).toEqual([uniTalk.id]);
    expect(await ids('?skill=Photography')).toEqual([beach.id]);
    expect(await ids('?matchMySkills=true')).toEqual([beach.id]);
    expect(await ids('?duration=SHORT')).toEqual([uniTalk.id]);
    expect(await ids('?duration=FULL_DAY')).toEqual([far.id]);
    expect(await ids('?familyFriendly=true')).toEqual([beach.id]);
    expect(await ids('?transport=true')).toEqual([beach.id]);
    expect((await request(app).get('/projects/discover?lat=6.9').set(v.auth)).status).toBe(400);

    // Near me is sorted by distance and says how far.
    const near = (await request(app).get('/projects/discover?lat=6.9271&lng=79.8612&radiusKm=200').set(v.auth)).body.items;
    expect(near.map((p: { id: string }) => p.id)).toEqual([beach.id, far.id]);
    expect(near[0].distanceKm).toBeGreaterThan(5);

    // The only place goes; then the project is full.
    const other = await volunteer('o@example.org', cmbClub.id);
    await request(app).put(`/projects/${beach.id}/rsvp`).set(v.auth).send(going()).expect(200);
    expect(await ids('?hasSpots=true')).toEqual([uniTalk.id, far.id].sort());
    expect((await request(app).put(`/projects/${beach.id}/rsvp`).set(other.auth).send(going())).status).toBe(409);
  });

  it('saying "going" asks a few questions; leaders see the answers', async () => {
    const v = await volunteer('v@example.org', cmbClub.id);
    const p = await project(cmbClub.id, { familyFriendly: true, transportProvided: true, transportNote: 'Bus from Town Hall at 6:30', rsvpQuestion: 'T-shirt size?' });
    const detail = (await request(app).get(`/projects/${p.id}`).set(v.auth).expect(200)).body;
    expect(detail.rsvpQuestions.map((q: { key: string }) => q.key)).toEqual(['transport', 'guests', 'agreeGuidelines', 'custom']);
    expect(detail.rsvpQuestions[0].note).toBe('Bus from Town Hall at 6:30');

    const url = `/projects/${p.id}/rsvp`;
    expect((await request(app).put(url).set(v.auth).send({ status: 'GOING' })).status).toBe(400);
    expect((await request(app).put(url).set(v.auth).send({ status: 'GOING', answers: { transport: 'OWN', agreeGuidelines: false } })).status).toBe(400);
    expect((await request(app).put(url).set(v.auth).send(going())).status).toBe(400); // the chapter's question
    const ok = await request(app).put(url).set(v.auth).send(going({ transport: 'NEED_RIDE', guests: 2, custom: 'M' })).expect(200);
    expect(ok.body.myRsvp.answers).toEqual({ transport: 'NEED_RIDE', guests: 2, agreeGuidelines: true, custom: 'M' });
    // "Can't go" needs no answers.
    await request(app).put(url).set(v.auth).send({ status: 'CANT_GO', cantGoReason: 'Exams' }).expect(200);
    await request(app).put(url).set(v.auth).send(going({ custom: 'L' })).expect(200);

    const vols = await request(app).get(`/portal/projects/${p.id}/volunteers`).set(leader).expect(200);
    const row = (vols.body.items ?? vols.body.volunteers ?? vols.body).find((r: { userId: string }) => r.userId === v.id);
    expect(row.answers).toMatchObject({ transport: 'OWN', custom: 'L' });

    // Online projects don't ask about transport.
    const online = await project(cmbClub.id, { format: 'ONLINE', latitude: null, longitude: null, checkInRadiusM: null, meetingUrl: 'https://meet.example/x' });
    const qs = (await request(app).get(`/projects/${online.id}`).set(v.auth)).body.rsvpQuestions.map((q: { key: string }) => q.key);
    expect(qs).toEqual(['agreeGuidelines']);
    await request(app).put(`/projects/${online.id}/rsvp`).set(v.auth).send({ status: 'GOING', answers: { agreeGuidelines: true } }).expect(200);
  });

  it('leaders set the Discover details on a project', async () => {
    const created = await request(app)
      .post('/portal/projects')
      .set(leader)
      .send({ clubId: cmbClub.id, title: 'Mangrove day', causes: ['mangroves and tree planting', 'Bird count'], skillsNeeded: ['first aid'], maxVolunteers: 40, familyFriendly: true, transportProvided: true, transportNote: 'Van from campus', rsvpQuestion: 'Can you swim?' })
      .expect(201);
    expect(created.body).toMatchObject({
      causes: ['Mangroves and tree planting', 'Bird count'],
      skillsNeeded: ['First aid'],
      maxVolunteers: 40,
      familyFriendly: true,
      transportProvided: true,
      transportNote: 'Van from campus',
      rsvpQuestion: 'Can you swim?',
    });
    const cleared = await request(app).patch(`/portal/projects/${created.body.id}`).set(leader).send({ rsvpQuestion: '', maxVolunteers: null }).expect(200);
    expect(cleared.body).toMatchObject({ rsvpQuestion: null, maxVolunteers: null });
  });
});
