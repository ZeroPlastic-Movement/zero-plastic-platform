jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { sendEmail } from '../../config/mailer';
import { signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const sent = sendEmail as jest.Mock;

/** Pulls the token out of the newest email that contains `path`. */
function tokenFromEmail(path: string): string {
  const body = [...sent.mock.calls].reverse().map((c) => String(c[2])).find((b) => b.includes(path))!;
  return decodeURIComponent(body.match(/token=([^\s]+)/)![1]);
}

describeDb('Leader self-registration (database)', () => {
  let admin: Auth;
  let adminId: string;
  let colombo: { id: string };
  let uoc: { id: string };
  let sliit: { id: string };

  const form = {
    email: 'Kamal@Example.org',
    firstName: 'Kamal',
    lastName: 'Perera',
    whatsapp: '+94771234567',
    mobile: '+94771234567',
    address: '12 Lake Road, Colombo 5',
    nicNumber: '200012345678',
    university: 'University of Colombo',
    studyStatus: 'GRADUATED',
    workplace: 'Green Bank PLC',
  };

  beforeEach(async () => {
    await resetDatabase();
    sent.mockClear();
    const a = await prisma.portalUser.create({ data: { email: 'admin@example.org', name: 'Admin', isSuperAdmin: true } });
    adminId = a.id;
    admin = { Authorization: `Bearer ${signPortalAccessToken({ sub: a.id, superAdmin: true })}` };
    colombo = await prisma.district.create({ data: { name: 'Colombo' } });
    uoc = await prisma.club.create({ data: { districtId: colombo.id, type: 'UNIVERSITY', name: 'UoC Club', university: 'University of Colombo' } });
    sliit = await prisma.club.create({ data: { districtId: colombo.id, type: 'UNIVERSITY', name: 'SLIIT Club', university: 'SLIIT' } });
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function newLink(days = 14) {
    const res = await request(app).post('/portal/admin/signup-links').set(admin).send({ label: 'Coordinators 2027', expiresInDays: days }).expect(201);
    return { id: res.body.id as string, token: new URL(res.body.url).searchParams.get('token')! };
  }

  async function registerAndVerify(token: string, extra: object = {}) {
    await request(app).post('/portal/register').send({ token, ...form, ...extra }).expect(201);
    const verify = tokenFromEmail('/register/verify');
    await request(app).post('/portal/register/verify').send({ token: verify }).expect(200);
  }

  it('sign up with a link, confirm email, approve as Coordinator of two chapters, then set a password and sign in', async () => {
    // Only the super admin makes links.
    const dd = await prisma.portalUser.create({ data: { email: 'dd@example.org', name: 'DD', roles: { create: { scope: 'DISTRICT', scopeId: colombo.id } } } });
    const ddAuth = { Authorization: `Bearer ${signPortalAccessToken({ sub: dd.id, superAdmin: false })}` };
    expect((await request(app).post('/portal/admin/signup-links').set(ddAuth).send({ label: 'x' })).status).toBe(403);

    const link = await newLink();
    expect((await request(app).post('/portal/register/check').send({ token: link.token })).body.valid).toBe(true);
    expect((await request(app).post('/portal/register/check').send({ token: 'nope' })).status).toBe(404);
    expect((await request(app).post('/portal/register').send({ token: link.token, ...form, nicNumber: '' })).status).toBe(400);

    await request(app).post('/portal/register').send({ token: link.token, ...form }).expect(201);
    // Not shown to the super admin until the email is confirmed.
    expect((await request(app).get('/portal/admin/registrations').set(admin)).body).toHaveLength(0);
    const verify = tokenFromEmail('/register/verify');
    await request(app).post('/portal/register/verify').send({ token: verify }).expect(200);
    expect((await request(app).post('/portal/register/verify').send({ token: verify })).status).toBe(400);

    const list = (await request(app).get('/portal/admin/registrations?status=PENDING').set(admin)).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ email: 'kamal@example.org', nicNumber: '200012345678', studyStatus: 'GRADUATED', linkLabel: 'Coordinators 2027' });
    expect(list[0].verifyTokenHash).toBeUndefined();
    expect(await prisma.notification.count({ where: { portalUserId: adminId, type: 'REGISTRATION_WAITING', needsAction: true } })).toBe(1);

    // A second sign-up with the same email waits for this one.
    expect((await request(app).post('/portal/register').send({ token: link.token, ...form })).status).toBe(409);

    const id = list[0].id;
    expect((await request(app).post(`/portal/admin/registrations/${id}/approve`).set(admin).send({ as: 'COORDINATOR' })).status).toBe(400);
    const approved = await request(app)
      .post(`/portal/admin/registrations/${id}/approve`)
      .set(admin)
      .send({ as: 'COORDINATOR', clubIds: [uoc.id, sliit.id] })
      .expect(200);
    expect(approved.body.name).toBe('Kamal Perera');
    expect(approved.body.roles).toHaveLength(2);
    expect(approved.body.roles.every((r: { isCoordinator: boolean; title: string }) => r.isCoordinator && r.title === 'Coordinator')).toBe(true);
    expect((await request(app).post(`/portal/admin/registrations/${id}/approve`).set(admin).send({ as: 'COORDINATOR', clubIds: [uoc.id] })).status).toBe(409);

    // Access starts once they set a password from the emailed link.
    const setToken = tokenFromEmail('/set-password');
    await request(app).post('/portal/auth/set-password').send({ token: setToken, password: 'CorrectHorse99' }).expect(204);
    const login = await request(app).post('/portal/auth/login').send({ email: 'kamal@example.org', password: 'CorrectHorse99' }).expect(200);
    const auth = { Authorization: `Bearer ${login.body.tokens.accessToken}` };
    expect((await request(app).get(`/portal/clubs/${sliit.id}/volunteers`).set(auth)).status).toBe(200);

    // Registering again once they have an account is refused.
    expect((await request(app).post('/portal/register').send({ token: link.token, ...form })).status).toBe(409);
  });

  it('approve as District Director, or reject with a reason', async () => {
    const link = await newLink();
    await registerAndVerify(link.token);
    await registerAndVerify(link.token, { email: 'nimal@example.org', firstName: 'Nimal', studyStatus: 'UNDERGRADUATE', workplace: '' });
    const [nimal, kamal] = (await request(app).get('/portal/admin/registrations').set(admin)).body;
    expect(nimal.firstName).toBe('Nimal');

    const dd = await request(app).post(`/portal/admin/registrations/${kamal.id}/approve`).set(admin).send({ as: 'DISTRICT_DIRECTOR', districtIds: [colombo.id] }).expect(200);
    expect(dd.body.roles).toEqual([expect.objectContaining({ scope: 'DISTRICT', scopeId: colombo.id, title: 'District Director' })]);

    await request(app).post(`/portal/admin/registrations/${nimal.id}/reject`).set(admin).send({ reason: 'Not a club leader' }).expect(204);
    expect(sent.mock.calls.at(-1)![2]).toContain('Not a club leader');
    expect(await prisma.portalUser.count({ where: { email: 'nimal@example.org' } })).toBe(0);
    const rejected = (await request(app).get('/portal/admin/registrations?status=REJECTED').set(admin)).body;
    expect(rejected.map((r: { email: string }) => r.email)).toEqual(['nimal@example.org']);
  });

  it('a turned-off or expired link stops working', async () => {
    const link = await newLink();
    const res = await request(app).post(`/portal/admin/signup-links/${link.id}/revoke`).set(admin).expect(200);
    expect(res.body.state).toBe('TURNED_OFF');
    expect((await request(app).post('/portal/register').send({ token: link.token, ...form })).status).toBe(404);

    const old = await newLink();
    await prisma.portalSignupLink.update({ where: { id: old.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await request(app).post('/portal/register/check').send({ token: old.token })).status).toBe(404);

    const links = (await request(app).get('/portal/admin/signup-links').set(admin)).body;
    expect(links.map((l: { state: string }) => l.state).sort()).toEqual(['EXPIRED', 'TURNED_OFF']);
  });
});
