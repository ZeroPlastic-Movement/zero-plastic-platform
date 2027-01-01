jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

describeDb('Partners and Volunteer types (database)', () => {
  let club: { id: string; districtId: string };
  let uni: { id: string };
  let district: { id: string };
  let projectId: string;
  let president: Auth;
  let coLeader: Auth;
  let director: Auth;
  let otherDirector: Auth;

  const portal = async (email: string, roles: object[]) => {
    const u = await prisma.portalUser.create({ data: { email, name: email.split('@')[0], roles: { create: roles as never } } });
    return { id: u.id, auth: { Authorization: `Bearer ${signPortalAccessToken({ sub: u.id, superAdmin: false })}` } as Auth };
  };
  const body = { name: 'Green Bank PLC', address: '1 Main St, Colombo', contactName: 'Ann Perera', email: 'ann@greenbank.example', phone: '+94771234567' };

  beforeEach(async () => {
    await resetDatabase();
    district = await prisma.district.create({ data: { name: 'Colombo' } });
    const d2 = await prisma.district.create({ data: { name: 'Kandy' } });
    club = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo North' } });
    uni = await prisma.club.create({ data: { districtId: district.id, type: 'UNIVERSITY', name: 'UoC Club', university: 'UoC' } });
    const pres = await portal('pres@example.org', [{ scope: 'CLUB', scopeId: club.id, title: 'President', isClubAdmin: true }]);
    president = pres.auth;
    coLeader = (await portal('co@example.org', [{ scope: 'CLUB', scopeId: club.id, title: 'Co-leader' }])).auth;
    director = (await portal('dd@example.org', [{ scope: 'DISTRICT', scopeId: district.id }])).auth;
    otherDirector = (await portal('dd2@example.org', [{ scope: 'DISTRICT', scopeId: d2.id }])).auth;
    const p = await prisma.project.create({
      data: { clubId: club.id, title: 'Beach', status: 'APPROVED', startAt: new Date(Date.now() + 5 * DAY), durationMinutes: 120, format: 'IN_PERSON', createdById: pres.id },
    });
    projectId = p.id;
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('President registers, District Director approves; edits wait for approval', async () => {
    expect((await request(app).post('/portal/partners').set(coLeader).send({ ...body, clubId: club.id })).status).toBe(403);
    const created = await request(app).post('/portal/partners').set(president).send({ ...body, clubId: club.id }).expect(201);
    expect(created.body).toMatchObject({ status: 'PENDING', districtName: 'Colombo' });
    expect((await request(app).post('/portal/partners').set(president).send({ ...body, clubId: club.id })).status).toBe(409);

    const approvals = await request(app).get('/portal/partner-approvals').set(director).expect(200);
    expect(approvals.body.partners).toHaveLength(1);
    expect((await request(app).post(`/portal/partners/${created.body.id}/approve`).set(otherDirector)).status).toBe(403);
    expect((await request(app).post(`/portal/partners/${created.body.id}/approve`).set(president)).status).toBe(403);
    await request(app).post(`/portal/partners/${created.body.id}/approve`).set(director).expect(204);

    // Edit waits; the approved name stays in use until approved.
    const edited = await request(app).patch(`/portal/partners/${created.body.id}`).set(president).send({ name: 'Green Bank' }).expect(200);
    expect(edited.body).toMatchObject({ name: 'Green Bank PLC', status: 'APPROVED', pendingChanges: { name: 'Green Bank' } });
    expect((await request(app).get('/portal/partner-approvals').set(director)).body.edits).toHaveLength(1);
    await request(app).post(`/portal/partners/${created.body.id}/approve`).set(director).expect(204);
    const list = await request(app).get('/portal/partners').set(coLeader).expect(200);
    expect(list.body).toEqual([expect.objectContaining({ name: 'Green Bank', pendingChanges: null })]);

    // Rejecting a new one.
    const other = await request(app).post('/portal/partners').set(director).send({ ...body, name: 'Shady Co', districtId: district.id }).expect(201);
    await request(app).post(`/portal/partners/${other.body.id}/reject`).set(director).send({ reason: 'Brand not allowed' }).expect(204);
    expect((await request(app).get('/portal/partners?status=REJECTED').set(director)).body[0]).toMatchObject({ rejectReason: 'Brand not allowed' });
  });

  it('project partners need an approved partner, a contribution and the DD’s approval before the app shows them', async () => {
    const partner = await request(app).post('/portal/partners').set(president).send({ ...body, clubId: club.id }).expect(201);
    const add = (who: Auth) =>
      request(app).post(`/portal/projects/${projectId}/partners`).set(who).send({ partnerId: partner.body.id, contributionType: 'MONEY', contribution: 'Sponsors gloves and bags', contributionValue: 50000 });
    expect((await add(president)).status).toBe(400); // not approved yet
    await request(app).post(`/portal/partners/${partner.body.id}/approve`).set(director).expect(204);
    expect((await request(app).post(`/portal/projects/${projectId}/partners`).set(president).send({ partnerId: partner.body.id })).status).toBe(400);
    expect((await add(coLeader)).status).toBe(403);
    const link = await add(president).expect(201);
    expect(link.body.status).toBe('PENDING');

    const vol = await prisma.user.create({ data: { email: 'v@example.org', detailsCompletedAt: new Date() } });
    await prisma.clubMembership.create({ data: { clubId: club.id, userId: vol.id, status: 'ACTIVE', joinedAt: new Date() } });
    const volAuth = { Authorization: `Bearer ${signAccessToken({ sub: vol.id, roles: [] })}` };
    expect((await request(app).get(`/projects/${projectId}`).set(volAuth)).body.partners).toHaveLength(0);
    expect((await request(app).get(`/portal/projects/${projectId}`).set(president)).body.partners[0]).toMatchObject({ status: 'PENDING', contributionValue: 50000 });

    expect((await request(app).get('/portal/partner-approvals').set(director)).body.projectPartners).toHaveLength(1);
    await request(app).post(`/portal/project-partners/${link.body.id}/approve`).set(director).expect(204);
    expect((await request(app).get(`/projects/${projectId}`).set(volAuth)).body.partners).toEqual([
      expect.objectContaining({ name: 'Green Bank PLC', contribution: 'Sponsors gloves and bags' }),
    ]);
  });

  it('partners can be added and changed while a project is edited; the approver’s own changes need no approval', async () => {
    const partner = (await request(app).post('/portal/partners').set(president).send({ ...body, clubId: club.id }).expect(201)).body;
    await request(app).post(`/portal/partners/${partner.id}/approve`).set(director).expect(204);
    const brings = { contributionType: 'VENUE', contribution: 'The hall', contributionValue: null };
    const add = (who: Auth) => request(app).post(`/portal/projects/${projectId}/partners`).set(who).send({ partnerId: partner.id, ...brings });
    const edit = (who: Auth, id: string, b: object) => request(app).put(`/portal/project-partners/${id}`).set(who).send(b);
    const waiting = async () => (await request(app).get('/portal/partner-approvals').set(director).expect(200)).body.projectPartners.length;
    const alerts = () => prisma.notification.count({ where: { type: 'PARTNER_APPROVAL', title: 'Project partner to approve' } });

    // On a draft: kept with it, and the District Director hears about it only once it's sent.
    await prisma.project.update({ where: { id: projectId }, data: { status: 'DRAFT' } });
    const link = (await add(president).expect(201)).body;
    expect(link.status).toBe('PENDING');
    expect([await waiting(), await alerts()]).toEqual([0, 0]);
    await prisma.project.update({ where: { id: projectId }, data: { status: 'APPROVED' } });
    expect(await waiting()).toBe(1);
    await request(app).post(`/portal/project-partners/${link.id}/approve`).set(director).expect(204);

    // Same details: stays approved. A change by the President waits again.
    expect((await edit(president, link.id, brings).expect(200)).body.status).toBe('APPROVED');
    expect((await edit(coLeader, link.id, brings)).status).toBe(403);
    expect((await edit(president, link.id, { ...brings, contribution: '' })).status).toBe(400);
    expect((await edit(president, link.id, { ...brings, contribution: 'The hall and chairs' }).expect(200)).body).toMatchObject({ status: 'PENDING', contribution: 'The hall and chairs' });
    expect(await alerts()).toBe(1);
    expect((await edit(director, link.id, { ...brings, contributionValue: 9000 }).expect(200)).body).toMatchObject({ status: 'APPROVED', contributionValue: 9000 });

    await request(app).delete(`/portal/project-partners/${link.id}`).set(president).expect(204);
    expect((await add(director).expect(201)).body.status).toBe('APPROVED');
    await prisma.project.update({ where: { id: projectId }, data: { status: 'CANCELLED' } });
    const last = await prisma.projectPartner.findFirstOrThrow({ where: { projectId } });
    expect((await edit(director, last.id, { ...brings, contribution: 'Late' })).status).toBe(409);
  });

  it('keeps the company of a corporate Volunteer in a district club', async () => {
    const u = await prisma.user.create({ data: { email: 'c@example.org', detailsCompletedAt: new Date(), profile: { create: { name: 'Corp', volunteerType: 'CORPORATE', companyName: 'Acme' } } } });
    const auth = { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` };
    await request(app).post(`/clubs/${club.id}/join`).set(auth).send({}).expect(201);
    const me = await request(app).get('/users/me').set(auth).expect(200);
    expect(me.body.profile).toMatchObject({ volunteerType: 'CORPORATE', companyName: 'Acme' });
    expect((await request(app).patch('/users/me').set(auth).send({ volunteerType: 'CORPORATE', companyName: '' })).status).toBe(400);
    await request(app).patch('/users/me').set(auth).send({ volunteerType: 'PROFESSIONAL' }).expect(200);
    expect((await request(app).get('/users/me').set(auth)).body.profile).toMatchObject({ volunteerType: 'PROFESSIONAL', companyName: null });
  });
});
