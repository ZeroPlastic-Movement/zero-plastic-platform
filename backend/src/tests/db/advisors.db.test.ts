jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { sendEmail } from '../../config/mailer';
import { signPortalAccessToken } from '../../utils/jwt';
import { currentTerm } from '../../services/positionService';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const sent = sendEmail as jest.Mock;
const token = (sub: string, superAdmin = false): Auth => ({ Authorization: `Bearer ${signPortalAccessToken({ sub, superAdmin })}` });

describeDb('Club Coordinator and Advisor (database)', () => {
  let admin: Auth;
  let uni: { id: string };
  let otherUni: { id: string };
  let districtClub: { id: string };
  let student: { id: string };

  const portal = (email: string, roles: object[] = [], extra: object = {}) =>
    prisma.portalUser.create({ data: { email, name: email.split('@')[0], roles: { create: roles as never }, ...extra } });
  const volunteer = async (email: string, clubId: string, name = email) => {
    const u = await prisma.user.create({ data: { email, detailsCompletedAt: new Date(), profile: { create: { name } } } });
    await prisma.clubMembership.create({ data: { clubId, userId: u.id, status: 'ACTIVE', joinedAt: new Date() } });
    return u;
  };
  const appoint = (clubId: string, body: object, auth = admin) => request(app).post(`/portal/admin/clubs/${clubId}/leaders`).set(auth).send(body);
  const authOf = async (email: string) => token((await prisma.portalUser.findUniqueOrThrow({ where: { email } })).id);

  beforeEach(async () => {
    await resetDatabase();
    sent.mockClear();
    admin = token((await portal('admin@example.org', [], { isSuperAdmin: true })).id, true);
    const d = await prisma.district.create({ data: { name: 'Kandy' } });
    districtClub = await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Kandy District Club' } });
    uni = await prisma.club.create({ data: { districtId: d.id, type: 'UNIVERSITY', name: 'Peradeniya Club', university: 'University of Peradeniya' } });
    otherUni = await prisma.club.create({ data: { districtId: d.id, type: 'UNIVERSITY', name: 'Other Club', university: 'Other' } });
    student = await volunteer('student@example.org', uni.id);
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('appoints a lecturer from another club: new account, same access as the Coordinator, that club only', async () => {
    const lecturer = await volunteer('lecturer@example.org', districtClub.id, 'Dr Silva');
    const found = await request(app).get('/portal/admin/appointees?q=silva').set(admin).expect(200);
    expect(found.body).toEqual([expect.objectContaining({ name: 'Dr Silva', email: 'lecturer@example.org', hasAccount: false, clubName: 'Kandy District Club' })]);

    expect((await appoint(uni.id, { role: 'ADVISOR', email: 'lecturer@example.org' })).status).toBe(400); // no account yet: name needed
    const res = await appoint(uni.id, { role: 'ADVISOR', email: 'Lecturer@example.org', name: 'Dr Silva' }).expect(201);
    expect(res.body).toMatchObject({ accountCreated: true, name: 'Dr Silva' });
    expect(sent.mock.calls.at(-1)![2]).toContain('/set-password');
    // Their own club doesn't change.
    const memberships = await prisma.clubMembership.findMany({ where: { userId: lecturer.id } });
    expect(memberships.map((m) => m.clubId)).toEqual([districtClub.id]);

    const advisor = await authOf('lecturer@example.org');
    for (const path of ['', '/volunteers', '/positions', '/leaders', '/messages']) {
      expect([path, (await request(app).get(`/portal/clubs/${uni.id}${path}`).set(advisor)).status]).toEqual([path, 200]);
      expect([path, (await request(app).get(`/portal/clubs/${otherUni.id}${path}`).set(advisor)).status]).toEqual([path, 403]);
    }
    expect((await request(app).get(`/portal/dashboard/clubs/${uni.id}`).set(advisor)).status).toBe(200);

    // What only the Coordinator and above may do.
    const position = { userId: student.id, term: currentTerm(), kind: 'EXCO', title: 'President' };
    await request(app).post(`/portal/clubs/${uni.id}/positions`).set(advisor).send(position).expect(201);
    await request(app).post(`/portal/clubs/${uni.id}/messages`).set(advisor).send({ title: 'Hello', body: 'Meeting today', audience: 'ALL', push: true }).expect(201);
    const page = await request(app).get(`/portal/clubs/${uni.id}/messages`).set(advisor).expect(200);
    expect(page.body).toMatchObject({ canApprove: true, coordinators: ['Dr Silva'] });

    const leaders = await request(app).get(`/portal/clubs/${uni.id}/leaders`).set(advisor).expect(200);
    expect(leaders.body.leaders).toEqual([expect.objectContaining({ title: 'Advisor', isAdvisor: true, isCoordinator: false })]);
  });

  it('gives an existing account the role, keeps a President’s own role, and refuses a second one', async () => {
    const pres = await portal('pres@example.org', [{ scope: 'CLUB', scopeId: uni.id, title: 'President', isClubAdmin: true }]);
    const res = await appoint(uni.id, { role: 'COORDINATOR', email: 'pres@example.org' }).expect(201);
    expect(res.body.accountCreated).toBe(false);
    const roles = await prisma.portalRole.findMany({ where: { portalUserId: pres.id } });
    expect(roles).toEqual([expect.objectContaining({ title: 'President', isClubAdmin: true, isCoordinator: true })]);
    expect((await appoint(uni.id, { role: 'ADVISOR', email: 'pres@example.org' })).status).toBe(409);

    // Removing the Coordinator role leaves them President.
    await request(app).delete(`/portal/admin/clubs/${uni.id}/leaders/${roles[0].id}`).set(admin).expect(204);
    expect(await prisma.portalRole.findMany({ where: { portalUserId: pres.id } })).toEqual([expect.objectContaining({ isClubAdmin: true, isCoordinator: false })]);
    expect((await request(app).delete(`/portal/admin/clubs/${uni.id}/leaders/${roles[0].id}`).set(admin)).status).toBe(404);
  });

  it('removing an advisor ends access at once; disabled accounts can’t be appointed', async () => {
    await portal('adv@example.org');
    const { body } = await appoint(uni.id, { role: 'ADVISOR', email: 'adv@example.org' }).expect(201);
    const advisor = await authOf('adv@example.org');
    await request(app).get(`/portal/clubs/${uni.id}`).set(advisor).expect(200);
    await request(app).delete(`/portal/admin/clubs/${uni.id}/leaders/${body.id}`).set(admin).expect(204);
    await request(app).get(`/portal/clubs/${uni.id}`).set(advisor).expect(403);

    await portal('off@example.org', [], { status: 'DISABLED' });
    expect((await appoint(uni.id, { role: 'ADVISOR', email: 'off@example.org' })).status).toBe(400);
  });

  it('only the super admin appoints or removes; only university clubs have an advisor', async () => {
    const coord = token((await portal('coord@example.org', [{ scope: 'CLUB', scopeId: uni.id, title: 'Coordinator', isCoordinator: true, isClubAdmin: true }])).id);
    expect((await appoint(uni.id, { role: 'ADVISOR', email: 'x@example.org', name: 'New One' }, coord)).status).toBe(403);
    expect((await request(app).get('/portal/admin/appointees?q=stu').set(coord)).status).toBe(403);
    expect((await appoint(districtClub.id, { role: 'ADVISOR', email: 'x@example.org', name: 'New One' })).status).toBe(400);
    await appoint(districtClub.id, { role: 'COORDINATOR', email: 'x@example.org', name: 'New One' }).expect(201);

    // A President can't change or remove the advisor from Club settings.
    const { body } = await appoint(uni.id, { role: 'ADVISOR', email: 'adv@example.org', name: 'The Advisor' }).expect(201);
    expect((await request(app).delete(`/portal/clubs/${uni.id}/leaders/${body.id}`).set(coord)).status).toBe(403);
  });
});
