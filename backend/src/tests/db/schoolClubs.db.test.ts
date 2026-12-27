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

  /** The birthday of someone who turns this old today, or `days` from today. */
  const aged = (years: number, days = 0) => {
    const d = new Date(Date.now() + 5.5 * 60 * 60 * 1000 + days * DAY);
    return new Date(Date.UTC(d.getUTCFullYear() - years, d.getUTCMonth(), d.getUTCDate())).toISOString().slice(0, 10);
  };
  const volunteer = async (name: string, type: 'PROFESSIONAL' | 'UNIVERSITY_STUDENT' | 'SCHOOL_STUDENT', birthday = type === 'SCHOOL_STUDENT' ? aged(16) : '1990-01-01') => {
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

  it('a super admin creates a school club and a school student joins it', async () => {
    const made = await request(app).post('/portal/clubs').set(admin).send({ districtId: colombo, type: 'SCHOOL', name: 'Royal College' }).expect(201);
    expect(made.body).toMatchObject({ name: 'Royal College', type: 'SCHOOL', joined: 0 });
    // One club per school in a district.
    await request(app).post('/portal/clubs').set(admin).send({ districtId: colombo, type: 'SCHOOL', name: 'royal college.' }).expect(409);
    await request(app).post('/portal/clubs').set(admin).send({ districtId: galle, type: 'SCHOOL', name: 'Royal College' }).expect(201);

    const s = await volunteer('student', 'SCHOOL_STUDENT', aged(18));
    const names = async (q: string) => (await request(app).get(`/clubs${q}`).set(s.auth).expect(200)).body.map((c: { name: string }) => c.name);
    expect(await names(`?type=SCHOOL&districtId=${colombo}`)).toEqual(['Royal College']);
    // Apps that don't ask for school clubs don't get them.
    expect(await names('')).toEqual(['Colombo District Club', 'UoC Club']);
    await request(app).post(`/clubs/${made.body.id}/join`).set(s.auth).send({}).expect(201);
    expect((await state(s.auth)).current).toMatchObject({ clubName: 'Royal College', clubType: 'SCHOOL' });
  });

  it('closes school clubs from the 19th birthday, and leaves those already in one', async () => {
    const school = (await request(app).post('/portal/clubs').set(admin).send({ districtId: colombo, type: 'SCHOOL', name: 'Royal College' }).expect(201)).body.id;
    const join = (auth: Auth, clubId: string) => request(app).post(`/clubs/${clubId}/join`).set(auth).send({});
    const last = await volunteer('last-day', 'SCHOOL_STUDENT', aged(19, 1));
    await join(last.auth, school).expect(201);

    const grown = await volunteer('grown', 'SCHOOL_STUDENT', aged(19));
    const refused = await join(grown.auth, school).expect(400);
    expect(refused.body.error.message).toContain('up to age 18');
    await suggest(grown.auth, 'Ananda College').expect(400);
    await suggest(grown.auth, 'Royal College').expect(400);
    expect(await waiting(admin)).toEqual([]);
    await join(grown.auth, districtClub).expect(201);
    const m = await prisma.clubMembership.findFirstOrThrow({ where: { userId: grown.id, status: 'ACTIVE' } });
    await request(app).post(`/portal/clubs/${districtClub}/volunteers/${m.id}/move`).set(director).send({ toClubId: school }).expect(400);
    expect((await state(grown.auth)).current.clubId).toBe(districtClub);

    // Turning 19 in a school club changes nothing until they leave it.
    await prisma.profile.update({ where: { userId: last.id }, data: { birthday: new Date(aged(19)) } });
    expect((await state(last.auth)).current.clubId).toBe(school);
    await join(last.auth, districtClub).expect(201);
    await join(last.auth, school).expect(400);
  });

  it('anyone can pick a university club, whatever they chose before', async () => {
    const pro = await volunteer('pro', 'PROFESSIONAL');
    await request(app).patch('/users/me').set(pro.auth).send({ interestClubId: uni }).expect(200);
    await request(app).post(`/clubs/${uni}/join`).set(pro.auth).send({}).expect(400);
    await request(app).post(`/clubs/${uni}/join`).set(pro.auth).send({ faculty: 'Science', studyYear: 2 }).expect(201);
    expect((await request(app).get('/users/me').set(pro.auth)).body.profile).toMatchObject({ volunteerType: 'UNIVERSITY_STUDENT', interestClub: null });
  });

  it('a school without a club waits in the portal once, and everyone waiting joins the club made from it', async () => {
    const a = await volunteer('amal', 'SCHOOL_STUDENT', aged(14));
    const b = await volunteer('bimal', 'PROFESSIONAL', aged(17));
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
    // And leave it again.
    expect((await request(app).post('/clubs/me/independent').set(v.auth).expect(200)).body).toMatchObject({ state: 'INDEPENDENT', current: null });
  });

  it('a suggested school stays in the portal after its student deletes the account or picks another club', async () => {
    const gone = await volunteer('gone', 'SCHOOL_STUDENT');
    const moved = await volunteer('moved', 'SCHOOL_STUDENT');
    await suggest(gone.auth, 'Royal College').expect(201);
    await suggest(moved.auth, 'Trinity College').expect(201);
    await request(app).delete('/users/me').set(gone.auth).expect(204);
    await request(app).post(`/clubs/${districtClub}/join`).set(moved.auth).send({}).expect(201);
    const list = await waiting(director);
    expect(list.map((s: { name: string; studentCount: number }) => [s.name, s.studentCount]).sort()).toEqual([['Royal College', 0], ['Trinity College', 0]]);
    // Its club can still be created, and the next student finds it.
    const royal = list.find((s: { name: string }) => s.name === 'Royal College').id;
    const made = await request(app).post(`/portal/school-suggestions/${royal}/create-club`).set(director).send({ name: 'Royal College', districtId: colombo }).expect(201);
    expect(made.body.joined).toBe(0);
    const next = await volunteer('next', 'SCHOOL_STUDENT');
    expect((await suggest(next.auth, 'royal college').expect(201)).body.status).toBe('ACTIVE');
  });

  it('independent Volunteers claim gems and get letters, checked by the head office', async () => {
    const v = await volunteer('solo', 'PROFESSIONAL');
    const claim = { title: 'Sorted recycling', description: 'With my neighbours', happenedOn: '2026-01-10', photoUrls: ['https://media.example.org/a.jpg'] };
    // Someone who left sign-up before choosing still can't.
    await request(app).post('/gems/claims').set(v.auth).send(claim).expect(403);
    await request(app).post('/clubs/me/independent').set(v.auth).expect(200);

    const nat = await prisma.portalUser.create({ data: { email: 'national@example.org', name: 'Nimali', roles: { create: [{ scope: 'NATIONAL' }] } } });
    const national: Auth = { Authorization: `Bearer ${signPortalAccessToken({ sub: nat.id, superAdmin: false })}` };
    const told = (type: string) => prisma.notification.findMany({ where: { type }, select: { portalUserId: true } }).then((r) => r.map((n) => n.portalUserId).sort());

    const sent = (await request(app).post('/gems/claims').set(v.auth).send(claim).expect(201)).body;
    expect(sent.clubId).toBeNull();
    expect(await told('GEM_CLAIM_NEW')).toEqual([adminId, nat.id].sort());
    await request(app).get('/portal/gems/no-club').set(director).expect(403);
    await request(app).get(`/portal/gem-claims/${sent.id}`).set(director).expect(403);
    await request(app).post(`/portal/gem-claims/${sent.id}/approve`).set(director).send({}).expect(403);
    expect((await request(app).get('/portal/gems/no-club').set(national).expect(200)).body).toMatchObject({ club: null, canReview: true, metrics: { claimsWaiting: 1 }, waiting: [{ id: sent.id }] });
    expect((await request(app).post(`/portal/gem-claims/${sent.id}/approve`).set(national).send({ gems: 5 }).expect(200)).body).toMatchObject({ status: 'APPROVED', gems: 5 });
    expect((await request(app).get('/portal/gems/no-club').set(admin).expect(200)).body).toMatchObject({ metrics: { totalGems: 5, claimsWaiting: 0 }, items: [{ userId: v.id, membershipId: null }] });
    expect((await request(app).get('/activity/leaderboards').set(v.auth)).status).not.toBe(500);

    for (let i = 0; i < 2; i++) {
      const p = await project(districtClub, `Clean-up ${i}`, { startAt: new Date(Date.now() - (i + 2) * DAY) });
      await prisma.pointsEntry.create({ data: { userId: v.id, projectId: p.id, minutes: 360, points: 60 } });
    }
    const letter = (await request(app).post('/users/me/letters').set(v.auth).send({ purpose: 'a scholarship' }).expect(201)).body;
    expect(await told('LETTER_REQUEST')).toEqual([adminId, nat.id].sort());
    expect((await request(app).get('/portal/letters').set(director).expect(200)).body.items).toEqual([]);
    await request(app).get(`/portal/letters/${letter.id}`).set(director).expect(403);
    for (const side of ['', '?clubs=active']) expect((await request(app).get(`/portal/letters${side}`).set(national).expect(200)).body.items).toMatchObject([{ id: letter.id, chapter: null, canReview: true }]);
    expect((await request(app).get('/portal/letters?clubs=pending').set(national).expect(200)).body.items).toEqual([]);
    const signed = (await request(app).post(`/portal/letters/${letter.id}/approve`).set(national).send({}).expect(200)).body;
    expect(signed).toMatchObject({ status: 'APPROVED', signerName: 'Nimali', signerTitle: 'National team, Zero Plastic Movement' });
    const pdf = await request(app).get(`/users/me/letters/${letter.id}/pdf`).set(v.auth).buffer(true).expect(200);
    expect(pdf.body.slice(0, 4).toString()).toBe('%PDF');

    // They can be on the committee of a national project, not on another club's.
    const national1 = await project(null, 'National clean-up');
    const found = (await request(app).get(`/portal/projects/${national1.id}/volunteer-search?q=solo`).set(admin)).body;
    expect(found.items).toMatchObject([{ userId: v.id, membershipId: null, clubName: 'No club' }]);
    await request(app).post(`/portal/projects/${national1.id}/committee`).set(admin).send({ userId: v.id, title: 'Logistics' }).expect(201);
    const clubs = await project(districtClub, 'Club clean-up');
    await request(app).post(`/portal/projects/${clubs.id}/committee`).set(admin).send({ userId: v.id, title: 'Logistics' }).expect(400);
  });

  it('the head office gives independent Volunteers extra points, with the same details as in a club', async () => {
    const v = await volunteer('extra', 'PROFESSIONAL');
    const url = `/portal/volunteers/${v.id}/bonus-points`;
    const body = { userId: v.id, points: 40, reason: 'Designed the posters', projectName: 'Beach clean-up', projectDate: '2026-12-01' };
    // Not before they chose to be independent.
    await request(app).post(url).set(admin).send(body).expect(400);
    await request(app).post('/clubs/me/independent').set(v.auth).expect(200);
    const nat = await prisma.portalUser.create({ data: { email: 'national2@example.org', name: 'Nimali', roles: { create: [{ scope: 'NATIONAL' }] } } });
    const national: Auth = { Authorization: `Bearer ${signPortalAccessToken({ sub: nat.id, superAdmin: false })}` };

    await request(app).post(url).set(director).send(body).expect(403);
    await request(app).get(url).set(director).expect(403);
    await request(app).post(url).set(national).send({ ...body, projectName: undefined }).expect(400);
    await request(app).post(url).set(national).send({ ...body, reason: '' }).expect(400);
    expect((await request(app).post(url).set(national).send(body).expect(201)).body).toMatchObject({ clubId: null, status: 'ADDED', points: 40 });
    // Any club's project can be picked. Above 100 needs nobody else: the head office is above the District Directors.
    const p = await project(districtClub, 'Mangrove planting');
    const big = (await request(app).post(url).set(national).send({ userId: v.id, points: 500, reason: 'Led the logistics', projectId: p.id }).expect(201)).body;
    expect(big.status).toBe('ADDED');

    const points = async () => (await request(app).get('/users/me/points').set(v.auth).expect(200)).body;
    expect(await points()).toMatchObject({ points: 540, certificate: { unlocked: true } });
    expect(await prisma.notification.count({ where: { userId: v.id, type: 'POINTS_ADDED' } })).toBe(2);
    expect((await request(app).get(url).set(national).expect(200)).body).toMatchObject([
      { points: 500, projectName: 'Mangrove planting', club: null, createdBy: 'Nimali' },
      { points: 40, projectName: 'Beach clean-up', reason: 'Designed the posters' },
    ]);
    expect((await request(app).get('/portal/bonus-approvals').set(national).expect(200)).body).toMatchObject({ waiting: [], recent: [{ id: big.id, club: null }] });
    expect((await request(app).get('/portal/bonus-approvals').set(director).expect(200)).body.recent).toEqual([]);

    // Added by mistake: only the super admin deletes it.
    await request(app).post(`/portal/bonus-points/${big.id}/delete`).set(national).send({ reason: 'Wrong person' }).expect(403);
    await request(app).post(`/portal/bonus-points/${big.id}/delete`).set(admin).send({ reason: 'Wrong person' }).expect(204);
    expect(await points()).toMatchObject({ points: 40, certificate: { unlocked: false } });
    expect((await request(app).get(url).set(admin).expect(200)).body).toHaveLength(1);

    // In a club, its own team gives the points; what the head office gave stays.
    await request(app).post(`/clubs/${districtClub}/join`).set(v.auth).send({}).expect(201);
    await request(app).post(url).set(national).send(body).expect(400);
    expect((await points()).points).toBe(40);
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

  it('doesn’t show adults the children in a club, and keeps children’s photos to themselves and their leaders', async () => {
    const a = await volunteer('child-a', 'SCHOOL_STUDENT', aged(14));
    const b = await volunteer('child-b', 'SCHOOL_STUDENT', aged(14));
    const adult = await volunteer('grown-up', 'PROFESSIONAL');
    await prisma.profile.updateMany({ data: { imageUrl: 'https://example.org/p.jpg' } });
    for (const v of [a, b, adult]) await request(app).post(`/clubs/${districtClub}/join`).set(v.auth).send({}).expect(201);
    const list = async (auth: Auth) =>
      (await request(app).get('/users/me/chapter-volunteers').set(auth).expect(200)).body.volunteers.map((v: { name: string; photoUrl: string | null }) => [v.name, !!v.photoUrl]).sort();
    expect(await list(adult.auth)).toEqual([]);
    expect(await list(a.auth)).toEqual([['child-b', false], ['grown-up', true]]);

    await prisma.gemClaim.create({ data: { userId: a.id, clubId: districtClub, title: 'Kind', description: 'Kind', happenedOn: new Date(), status: 'APPROVED', gems: 5, reviewedAt: new Date() } });
    const photo = async (auth: Auth) => (await request(app).get('/users/me/leaderboards').set(auth).expect(200)).body.gemEarners.top[0].imageUrl;
    expect(await photo(adult.auth)).toBeNull();
    expect(await photo(a.auth)).toBe('https://example.org/p.jpg');
  });

  it('keeps the email of someone under 18 off the public profile', async () => {
    const child = await volunteer('child', 'SCHOOL_STUDENT', '2014-01-01');
    const adult = await volunteer('adult', 'PROFESSIONAL');
    const { publicProfile } = await import('../../services/publicProfileService');
    const email = async (auth: Auth) => (await publicProfile((await request(app).get('/users/me/public-profile').set(auth).expect(200)).body.code)).email;
    expect(await email(child.auth)).toBeNull();
    expect(await email(adult.auth)).toBe('adult@example.org');
  });

  describe('changing club', () => {
    const join = (auth: Auth, clubId: string, body: object = {}) => request(app).post(`/clubs/${clubId}/join`).set(auth).send(body);
    const studies = { faculty: 'Science', studyYear: 1 };

    it('moves at once between any kinds of club, keeping marks, plans and history, and tells both clubs', async () => {
      const school = (await request(app).post('/portal/clubs').set(admin).send({ districtId: colombo, type: 'SCHOOL', name: 'Royal College' }).expect(201)).body.id;
      const leader = async (email: string, clubId: string) =>
        (await prisma.portalUser.create({ data: { email, name: email, roles: { create: [{ scope: 'CLUB', scopeId: clubId, isClubAdmin: true }] } } })).id;
      const schoolLeader = await leader('school@example.org', school);
      const uniLeader = await leader('uni@example.org', uni);
      const v = await volunteer('mover', 'SCHOOL_STUDENT', aged(18));
      await join(v.auth, school).expect(201);
      const p = await project(school, 'School clean-up');
      await request(app).put(`/projects/${p.id}/rsvp`).set(v.auth).send({ status: 'GOING', answers: { transport: 'OWN', agreeGuidelines: true } }).expect(200);
      const points = (await request(app).get('/users/me/points').set(v.auth).expect(200)).body.points;

      await join(v.auth, uni).expect(400);
      expect((await state(v.auth)).current.clubId).toBe(school);
      await join(v.auth, uni, studies).expect(201);
      expect((await state(v.auth)).current).toMatchObject({ clubId: uni, clubType: 'UNIVERSITY' });
      expect((await request(app).get('/users/me').set(v.auth)).body.profile.volunteerType).toBe('UNIVERSITY_STUDENT');
      expect((await request(app).get('/users/me/points').set(v.auth)).body.points).toBe(points);
      expect(await prisma.rsvp.count({ where: { userId: v.id, status: 'GOING' } })).toBe(1);
      expect(await prisma.clubMembership.findFirst({ where: { userId: v.id, clubId: school } })).toMatchObject({ status: 'LEFT', reason: 'Moved to UoC Club' });
      expect(await prisma.notification.findFirst({ where: { portalUserId: schoolLeader, title: 'A Volunteer left your club' } })).toMatchObject({ body: 'mover moved to UoC Club.' });
      expect(await prisma.notification.findFirst({ where: { portalUserId: uniLeader, title: 'New volunteer joined' } })).toMatchObject({ body: 'mover moved from Royal College to UoC Club.' });

      await join(v.auth, uni, studies).expect(409);
      await join(v.auth, districtClub).expect(201);
      await join(v.auth, school).expect(201);
      expect(await prisma.clubMembership.count({ where: { userId: v.id, status: 'ACTIVE' } })).toBe(1);
    });

    it('ends this year’s positions in the club they leave and keeps them as history', async () => {
      const v = await volunteer('president', 'PROFESSIONAL');
      await join(v.auth, districtClub).expect(201);
      const year = new Date().getFullYear();
      const base = { clubId: districtClub, userId: v.id, kind: 'EXCO' as const, title: 'President', appointedById: adminId };
      await prisma.clubPosition.createMany({ data: [{ ...base, term: year }, { ...base, term: year - 1 }] });
      await join(v.auth, uni, studies).expect(201);
      const { current, history } = (await request(app).get('/users/me/positions').set(v.auth).expect(200)).body;
      expect(current).toEqual([]);
      expect(history.map((x: { term: number; status: string }) => [x.term, x.status])).toEqual([[year, 'REMOVED'], [year - 1, 'ACTIVE']]);
    });

    it('keeps a verified student verified when they come back to the same university, not in another one', async () => {
      const other = (await prisma.club.create({ data: { districtId: galle, type: 'UNIVERSITY', name: 'Ruhuna Club', university: 'University of Ruhuna' } })).id;
      const v = await volunteer('verified', 'UNIVERSITY_STUDENT');
      await join(v.auth, uni, studies).expect(201);
      await prisma.clubMembership.updateMany({ where: { userId: v.id }, data: { verifyStatus: 'VERIFIED', verifiedAt: new Date() } });
      const status = async () => (await request(app).get('/clubs/me/student-verification').set(v.auth).expect(200)).body.status;
      await join(v.auth, other, studies).expect(201);
      expect(await status()).toBe('NOT_VERIFIED');
      await join(v.auth, uni, studies).expect(201);
      expect(await status()).toBe('VERIFIED');
    });

    it('a suspended Volunteer can’t leave their club', async () => {
      const v = await volunteer('suspended', 'PROFESSIONAL');
      await join(v.auth, districtClub).expect(201);
      await prisma.clubMembership.updateMany({ where: { userId: v.id }, data: { status: 'SUSPENDED' } });
      await join(v.auth, uni, studies).expect(403);
      await request(app).post('/clubs/me/independent').set(v.auth).expect(403);
      await suggest(v.auth, 'Some School').expect(403);
    });

    it('two taps at the same time still leave one club', async () => {
      const v = await volunteer('double', 'PROFESSIONAL');
      await join(v.auth, districtClub).expect(201);
      const r = await Promise.all([join(v.auth, uni, studies), join(v.auth, uni, studies)]);
      expect(r.map((x) => x.status).sort()).toEqual([201, 409]);
      expect(await prisma.clubMembership.count({ where: { userId: v.id, status: 'ACTIVE' } })).toBe(1);
    });

    it('someone in a club who suggests a school stays there until its club opens, or cancels', async () => {
      const v = await volunteer('waits', 'PROFESSIONAL', aged(17));
      await join(v.auth, districtClub).expect(201);
      await suggest(v.auth, 'Ananda College').expect(201);
      expect(await state(v.auth)).toMatchObject({ state: 'ACTIVE', current: { clubId: districtClub }, schoolRequest: { name: 'Ananda College' } });
      expect((await request(app).get('/users/me').set(v.auth)).body.profile.volunteerType).toBe('PROFESSIONAL');
      await request(app).delete('/clubs/me/request').set(v.auth).expect(204);
      expect((await state(v.auth)).schoolRequest).toBeNull();
      await request(app).delete('/clubs/me/request').set(v.auth).expect(404);

      await suggest(v.auth, 'Ananda College').expect(201);
      const [s] = await waiting(admin);
      const made = await request(app).post(`/portal/school-suggestions/${s.id}/create-club`).set(admin).send({ name: 'Ananda College', districtId: colombo }).expect(201);
      expect(made.body.joined).toBe(1);
      expect(await state(v.auth)).toMatchObject({ state: 'ACTIVE', current: { clubId: made.body.id }, schoolRequest: null });
      expect((await request(app).get('/users/me').set(v.auth)).body.profile.volunteerType).toBe('SCHOOL_STUDENT');
    });
  });
});
