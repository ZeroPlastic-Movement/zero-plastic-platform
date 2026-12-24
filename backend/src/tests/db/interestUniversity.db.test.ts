jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

describeDb('Interest university (database)', () => {
  let districtId: string;
  let districtClub: string;
  let uni: string;
  let otherUni: string;
  let director: Auth;
  let directorId: string;

  const volunteer = async (name: string, type: 'PROFESSIONAL' | 'UNIVERSITY_STUDENT', clubId?: string) => {
    const u = await prisma.user.create({
      data: { email: `${name}@example.org`, detailsCompletedAt: new Date(), profile: { create: { name, volunteerType: type } } },
    });
    if (clubId) await prisma.clubMembership.create({ data: { clubId, userId: u.id, status: 'ACTIVE', joinedAt: new Date() } });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  };
  const project = (clubId: string, title: string, status: 'APPROVED' | 'PENDING_REVIEW' = 'APPROVED') =>
    prisma.project.create({
      data: { clubId, title, status, startAt: new Date(Date.now() + 10 * DAY), durationMinutes: 120, format: 'IN_PERSON', createdById: directorId },
    });
  const titles = async (auth: Auth, where?: string) =>
    (await request(app).get('/projects').query(where ? { where } : {}).set(auth).expect(200)).body.map((p: { title: string }) => p.title).sort();

  beforeEach(async () => {
    await resetDatabase();
    districtId = (await prisma.district.create({ data: { name: 'Colombo' } })).id;
    districtClub = (await prisma.club.create({ data: { districtId, type: 'DISTRICT', name: 'Colombo District Club' } })).id;
    uni = (await prisma.club.create({ data: { districtId, type: 'UNIVERSITY', name: 'UoC Club', university: 'University of Colombo' } })).id;
    otherUni = (await prisma.club.create({ data: { districtId, type: 'UNIVERSITY', name: 'Other Club', university: 'Other' } })).id;
    const dd = await prisma.portalUser.create({
      data: { email: 'dd@example.org', name: 'DD', roles: { create: [{ scope: 'DISTRICT', scopeId: districtId }] } },
    });
    directorId = dd.id;
    director = { Authorization: `Bearer ${signPortalAccessToken({ sub: dd.id, superAdmin: false })}` };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('a lecturer keeps the district club and also sees the projects of the chosen university', async () => {
    const v = await volunteer('lecturer', 'PROFESSIONAL', districtClub);
    await project(districtClub, 'District');
    await project(uni, 'Uni');
    await project(otherUni, 'Other');
    expect(await titles(v.auth)).toEqual(['District']);
    expect(await titles(v.auth, 'INTEREST')).toEqual([]);

    const saved = await request(app).patch('/users/me').set(v.auth).send({ interestClubId: uni }).expect(200);
    expect(saved.body.profile.interestClub).toEqual({ id: uni, name: 'UoC Club', university: 'University of Colombo', logoUrl: null });
    expect(await titles(v.auth)).toEqual(['District', 'Uni']);
    expect(await titles(v.auth, 'INTEREST')).toEqual(['Uni']);

    // Not a membership: still one club, and not counted in the university club.
    expect((await request(app).get('/clubs/me/state').set(v.auth)).body.current.clubId).toBe(districtClub);
    const clubs = (await request(app).get('/clubs?type=UNIVERSITY').set(v.auth)).body;
    expect(clubs.find((c: { id: string }) => c.id === uni).volunteerCount).toBe(0);

    // Shown on the public profile and to the leaders.
    const link = (await request(app).get('/users/me/public-profile').set(v.auth).expect(200)).body;
    const { publicProfile } = await import('../../services/publicProfileService');
    expect((await publicProfile(link.code)).interestUniversity).toEqual({ name: 'University of Colombo', logoUrl: null });
    const m = await prisma.clubMembership.findFirstOrThrow({ where: { userId: v.id } });
    const seen = await request(app).get(`/portal/clubs/${districtClub}/volunteers/${m.id}`).set(director).expect(200);
    expect(seen.body.interestUniversity).toBe('UoC Club');

    await request(app).patch('/users/me').set(v.auth).send({ interestClubId: null }).expect(200);
    expect(await titles(v.auth)).toEqual(['District']);
  });

  it('is refused for students, district clubs and hidden clubs; becoming a student removes it', async () => {
    const student = await volunteer('student', 'UNIVERSITY_STUDENT', uni);
    await request(app).patch('/users/me').set(student.auth).send({ interestClubId: otherUni }).expect(400);

    const v = await volunteer('pro', 'PROFESSIONAL', districtClub);
    await request(app).patch('/users/me').set(v.auth).send({ interestClubId: districtClub }).expect(404);
    await prisma.club.update({ where: { id: otherUni }, data: { shownInApp: false } });
    await request(app).patch('/users/me').set(v.auth).send({ interestClubId: otherUni }).expect(404);

    // Already chosen before the club was hidden: kept, and the profile can still be saved.
    await request(app).patch('/users/me').set(v.auth).send({ interestClubId: uni }).expect(200);
    await prisma.club.update({ where: { id: uni }, data: { shownInApp: false } });
    const again = await request(app).patch('/users/me').set(v.auth).send({ skills: [], interestClubId: uni }).expect(200);
    expect(again.body.profile.interestClub.id).toBe(uni);

    const changed = await request(app).patch('/users/me').set(v.auth).send({ volunteerType: 'UNIVERSITY_STUDENT' }).expect(200);
    expect(changed.body.profile.interestClub).toBeNull();
  });

  it('can be chosen at sign-up, and stays optional', async () => {
    const signUp = async (email: string, phone: string, extra: object) => {
      const u = await prisma.user.create({ data: { email, profile: { create: {} } } });
      const auth = { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` };
      return request(app).post('/users/me/details').set(auth).send({ name: 'New Person', phone, birthday: '1980-01-01', ...extra });
    };
    const chosen = await signUp('a@example.org', '+94771234561', { volunteerType: 'PROFESSIONAL', interestClubId: uni });
    expect(chosen.body.profile.interestClub.id).toBe(uni);
    const without = await signUp('b@example.org', '+94771234562', { volunteerType: 'PROFESSIONAL' });
    expect(without.body.profile.interestClub).toBeNull();
    expect((await signUp('c@example.org', '+94771234563', { volunteerType: 'UNIVERSITY_STUDENT', interestClubId: uni })).status).toBe(400);
  });

  it('tells interested Volunteers about a new project of that university', async () => {
    const v = await volunteer('lecturer', 'PROFESSIONAL', districtClub);
    const student = await volunteer('student', 'UNIVERSITY_STUDENT', uni);
    const outsider = await volunteer('outsider', 'PROFESSIONAL', districtClub);
    await request(app).patch('/users/me').set(v.auth).send({ interestClubId: uni }).expect(200);
    const p = await project(uni, 'Campus clean-up', 'PENDING_REVIEW');
    await request(app).post(`/portal/projects/${p.id}/approve`).set(director).send({}).expect((r) => {
      if (r.status >= 300) throw new Error(`${r.status} ${JSON.stringify(r.body)}`);
    });
    const notes = async (auth: Auth) =>
      (await request(app).get('/notifications').set(auth).expect(200)).body.items
        .filter((n: { type: string }) => n.type === 'NEW_PROJECT')
        .map((n: { title: string }) => n.title);
    expect(await notes(v.auth)).toEqual(['New project at your interest university']);
    expect(await notes(student.auth)).toEqual(['New project in your club']);
    expect(await notes(outsider.auth)).toEqual([]);
  });
});
