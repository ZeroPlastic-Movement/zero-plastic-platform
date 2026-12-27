jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { schoolKey } from '../../services/schoolService';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

it('reads different spellings of a school as the same school', () => {
  expect(schoolKey("St. Mary's  College Club")).toBe(schoolKey('st marys college'));
  expect(schoolKey('ආනන්ද විද්‍යාලය')).not.toBe('');
  expect(schoolKey('Ananda College')).not.toBe(schoolKey('Nalanda College'));
});

describeDb('School clubs and independent Volunteers (database)', () => {
  let colombo: string;
  let galle: string;
  let districtClub: string;
  let uni: string;
  let admin: Auth;
  let adminId: string;
  let director: Auth;
  let directorId: string;

  const volunteer = async (name: string, type: 'PROFESSIONAL' | 'UNIVERSITY_STUDENT' | 'SCHOOL_STUDENT', birthday = '1990-01-01') => {
    const u = await prisma.user.create({
      data: { email: `${name}@example.org`, detailsCompletedAt: new Date(), profile: { create: { name, volunteerType: type, birthday: new Date(birthday) } } },
    });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  };
  const state = async (auth: Auth) => (await request(app).get('/clubs/me/state').set(auth).expect(200)).body;
  const suggest = (auth: Auth, name: string, districtId = colombo) => request(app).post('/clubs/me/school').set(auth).send({ name, districtId });
  const waiting = async (auth: Auth) => (await request(app).get('/portal/school-suggestions').set(auth).expect(200)).body;
  const project = (clubId: string | null, title: string, extra: object = {}) =>
    prisma.project.create({
      data: { clubId, title, status: 'APPROVED', startAt: new Date(Date.now() + 10 * DAY), durationMinutes: 120, format: 'IN_PERSON', createdById: adminId, ...extra },
    });

  beforeEach(async () => {
    await resetDatabase();
    colombo = (await prisma.district.create({ data: { name: 'Colombo' } })).id;
    galle = (await prisma.district.create({ data: { name: 'Galle' } })).id;
    districtClub = (await prisma.club.create({ data: { districtId: colombo, type: 'DISTRICT', name: 'Colombo District Club' } })).id;
    uni = (await prisma.club.create({ data: { districtId: colombo, type: 'UNIVERSITY', name: 'UoC Club', university: 'University of Colombo' } })).id;
    const a = await prisma.portalUser.create({ data: { email: 'admin@example.org', name: 'Admin', isSuperAdmin: true } });
    adminId = a.id;
    admin = { Authorization: `Bearer ${signPortalAccessToken({ sub: a.id, superAdmin: true })}` };
    const dd = await prisma.portalUser.create({ data: { email: 'dd@example.org', name: 'DD', roles: { create: [{ scope: 'DISTRICT', scopeId: colombo }] } } });
    directorId = dd.id;
    director = { Authorization: `Bearer ${signPortalAccessToken({ sub: dd.id, superAdmin: false })}` };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('a super admin creates a school club and a school student of any age joins it', async () => {
    const made = await request(app).post('/portal/clubs').set(admin).send({ districtId: colombo, type: 'SCHOOL', name: 'Royal College' }).expect(201);
    expect(made.body).toMatchObject({ name: 'Royal College', type: 'SCHOOL', joined: 0 });
    // One club per school in a district.
    await request(app).post('/portal/clubs').set(admin).send({ districtId: colombo, type: 'SCHOOL', name: 'royal college.' }).expect(409);
    await request(app).post('/portal/clubs').set(admin).send({ districtId: galle, type: 'SCHOOL', name: 'Royal College' }).expect(201);

    const s = await volunteer('student', 'SCHOOL_STUDENT', '1995-01-01');
    const names = async (q: string) => (await request(app).get(`/clubs${q}`).set(s.auth).expect(200)).body.map((c: { name: string }) => c.name);
    expect(await names(`?type=SCHOOL&districtId=${colombo}`)).toEqual(['Royal College']);
    // Apps that don't ask for school clubs don't get them.
    expect(await names('')).toEqual(['Colombo District Club', 'UoC Club']);
    await request(app).post(`/clubs/${made.body.id}/join`).set(s.auth).send({}).expect(201);
    expect((await state(s.auth)).current).toMatchObject({ clubName: 'Royal College', clubType: 'SCHOOL' });
  });

  it('anyone can pick a student club, whatever they chose before', async () => {
    const pro = await volunteer('pro', 'PROFESSIONAL');
    await request(app).patch('/users/me').set(pro.auth).send({ interestClubId: uni }).expect(200);
    await request(app).post(`/clubs/${uni}/join`).set(pro.auth).send({}).expect(400);
    await request(app).post(`/clubs/${uni}/join`).set(pro.auth).send({ faculty: 'Science', studyYear: 2 }).expect(201);
    expect((await request(app).get('/users/me').set(pro.auth)).body.profile).toMatchObject({ volunteerType: 'UNIVERSITY_STUDENT', interestClub: null });
  });

  it('a school without a club waits in the portal once, and everyone waiting joins the club made from it', async () => {
    const a = await volunteer('amal', 'SCHOOL_STUDENT', '2012-01-01');
    const b = await volunteer('bimal', 'PROFESSIONAL');
    const other = await volunteer('galle-student', 'SCHOOL_STUDENT');
    expect((await suggest(a.auth, 'Ananda College').expect(201)).body).toEqual({ status: 'SCHOOL_REQUESTED', school: 'Ananda College' });
    await suggest(b.auth, 'ananda  college').expect(201);
    await suggest(other.auth, 'Richmond College', galle).expect(201);
    expect(await state(a.auth)).toMatchObject({ state: 'SCHOOL_REQUESTED', current: null, schoolRequest: { name: 'Ananda College' } });

    // They can use the app meanwhile.
    const p = await project(districtClub, 'Beach clean-up');
    await request(app).put(`/projects/${p.id}/rsvp`).set(a.auth).send({ status: 'GOING', answers: { transport: 'OWN', agreeGuidelines: true } }).expect(200);

    // The District Director sees their own district only, and is told once per school.
    expect(await waiting(director)).toMatchObject([{ name: 'Ananda College', studentCount: 2, students: ['amal', 'bimal'] }]);
    expect(await waiting(admin)).toHaveLength(2);
    expect(await prisma.notification.count({ where: { portalUserId: directorId, type: 'SCHOOL_SUGGESTED' } })).toBe(1);
    expect(await prisma.notification.count({ where: { portalUserId: adminId, type: 'SCHOOL_SUGGESTED' } })).toBe(2);
    const galleOne = await prisma.schoolSuggestion.findFirstOrThrow({ where: { districtId: galle } });
    await request(app).post(`/portal/school-suggestions/${galleOne.id}/dismiss`).set(director).expect(403);

    const [s] = await waiting(director);
    const made = await request(app).post(`/portal/school-suggestions/${s.id}/create-club`).set(director).send({ name: 'Ananda College, Colombo', districtId: colombo }).expect(201);
    expect(made.body).toMatchObject({ name: 'Ananda College, Colombo', type: 'SCHOOL', joined: 2 });
    for (const v of [a, b]) expect(await state(v.auth)).toMatchObject({ state: 'ACTIVE', current: { clubId: made.body.id }, schoolRequest: null });
    expect(await waiting(director)).toEqual([]);
    expect(await prisma.notification.count({ where: { userId: a.id, title: 'Welcome to Ananda College, Colombo' } })).toBe(1);
    expect(await prisma.rsvp.count({ where: { userId: a.id, status: 'GOING' } })).toBe(1);
    await request(app).post(`/portal/school-suggestions/${s.id}/dismiss`).set(director).expect(409);
  });

  it('a misspelled school can be matched to its club, a made-up one dismissed, and an existing one is joined at once', async () => {
    const club = (await request(app).post('/portal/clubs').set(admin).send({ districtId: colombo, type: 'SCHOOL', name: 'Nalanda College' }).expect(201)).body;
    const exact = await volunteer('exact', 'SCHOOL_STUDENT');
    expect((await suggest(exact.auth, 'nalanda college').expect(201)).body).toMatchObject({ status: 'ACTIVE', club: { id: club.id } });

    const typo = await volunteer('typo', 'SCHOOL_STUDENT');
    const joke = await volunteer('joke', 'SCHOOL_STUDENT');
    await suggest(typo.auth, 'Nalandha Collage').expect(201);
    await suggest(joke.auth, 'Hogwarts').expect(201);
    const list = await waiting(admin);
    const id = (n: string) => list.find((x: { name: string }) => x.name === n).id;
    await request(app).post(`/portal/school-suggestions/${id('Nalandha Collage')}/use-club`).set(admin).send({ clubId: districtClub }).expect(404);
    await request(app).post(`/portal/school-suggestions/${id('Nalandha Collage')}/use-club`).set(admin).send({ clubId: club.id }).expect(200);
    expect((await state(typo.auth)).current.clubId).toBe(club.id);
    await request(app).post(`/portal/school-suggestions/${id('Hogwarts')}/dismiss`).set(admin).expect(204);
    expect((await state(joke.auth)).state).toBe('NONE');
    // The same name can be suggested again later.
    await suggest(joke.auth, 'Hogwarts').expect(201);
    // Creating the club directly also brings in the students waiting for that name.
    const made = await request(app).post('/portal/clubs').set(admin).send({ districtId: colombo, type: 'SCHOOL', name: 'Hogwarts' }).expect(201);
    expect(made.body.joined).toBe(1);
  });

  it('an independent Volunteer has no club, can go to any project, follows a university and can join a club later', async () => {
    const v = await volunteer('indy', 'PROFESSIONAL');
    const p = await project(districtClub, 'District');
    await project(uni, 'Uni');
    const rsvp = () => request(app).put(`/projects/${p.id}/rsvp`).set(v.auth).send({ status: 'GOING', answers: { transport: 'OWN', agreeGuidelines: true } });
    await rsvp().expect(403);
    expect((await request(app).post('/clubs/me/independent').set(v.auth).expect(200)).body).toMatchObject({ state: 'INDEPENDENT', current: null });
    await rsvp().expect(200);
    expect((await request(app).get('/projects').set(v.auth).expect(200)).body.map((x: { title: string }) => x.title).sort()).toEqual(['District', 'Uni']);
    await request(app).patch('/users/me').set(v.auth).send({ interestClubId: uni }).expect(200);

    const all = (await request(app).get('/portal/volunteers?status=INDEPENDENT').set(admin).expect(200)).body;
    expect(all.items).toMatchObject([{ name: 'indy', club: null, noClub: 'INDEPENDENT' }]);

    await request(app).post(`/clubs/${districtClub}/join`).set(v.auth).send({}).expect(201);
    expect((await state(v.auth)).state).toBe('ACTIVE');
    expect(await prisma.profile.findUniqueOrThrow({ where: { userId: v.id } })).toMatchObject({ independentAt: null, interestClubId: uni });
    // With a club, only leaders can change it.
    await request(app).post('/clubs/me/independent').set(v.auth).expect(403);
    await suggest(v.auth, 'Some School').expect(403);
  });

  it('tells independent Volunteers about projects of the university they follow, and about national projects', async () => {
    const v = await volunteer('indy', 'PROFESSIONAL');
    await request(app).post('/clubs/me/independent').set(v.auth).expect(200);
    await request(app).patch('/users/me').set(v.auth).send({ interestClubId: uni }).expect(200);
    const titles = async () => (await prisma.notification.findMany({ where: { userId: v.id, type: 'NEW_PROJECT' } })).length;
    for (const [i, extra] of [{ clubId: uni }, { clubId: null, isNational: true }, { clubId: districtClub }].entries()) {
      const p = await project(extra.clubId, `P${i}`, { ...extra, status: 'PENDING_REVIEW' });
      await request(app).post(`/portal/projects/${p.id}/approve`).set(admin).send({}).expect((r) => {
        if (r.status >= 300) throw new Error(`${r.status} ${JSON.stringify(r.body)}`);
      });
    }
    expect(await titles()).toBe(2);
  });

  it('keeps the email of someone under 18 off the public profile', async () => {
    const child = await volunteer('child', 'SCHOOL_STUDENT', '2014-01-01');
    const adult = await volunteer('adult', 'PROFESSIONAL');
    const { publicProfile } = await import('../../services/publicProfileService');
    const email = async (auth: Auth) => (await publicProfile((await request(app).get('/users/me/public-profile').set(auth).expect(200)).body.code)).email;
    expect(await email(child.auth)).toBeNull();
    expect(await email(adult.auth)).toBe('adult@example.org');
  });
});
