jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase, resetGemTable } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;

describeDb('Recommendation letters and award rules (database)', () => {
  let club: { id: string };
  let other: { id: string };
  let leader: Auth;
  let otherLeader: Auth;
  let admin: Auth;
  let leadId: string;

  beforeEach(async () => {
    await resetDatabase();
    await resetGemTable();
    const d = await prisma.district.create({ data: { name: 'Colombo' } });
    club = await prisma.club.create({ data: { districtId: d.id, type: 'UNIVERSITY', name: 'UoC Club', university: 'University of Colombo' } });
    other = await prisma.club.create({ data: { districtId: d.id, type: 'UNIVERSITY', name: 'SLIIT Club', university: 'SLIIT' } });
    const l = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Kamal Silva', roles: { create: [{ scope: 'CLUB', scopeId: club.id, isClubAdmin: true }] } } });
    const o = await prisma.portalUser.create({ data: { email: 'o@example.org', name: 'Other', roles: { create: [{ scope: 'CLUB', scopeId: other.id }] } } });
    const a = await prisma.portalUser.create({ data: { email: 'admin@example.org', name: 'Admin', isSuperAdmin: true } });
    leadId = l.id;
    leader = { Authorization: `Bearer ${signPortalAccessToken({ sub: l.id, superAdmin: false })}` };
    otherLeader = { Authorization: `Bearer ${signPortalAccessToken({ sub: o.id, superAdmin: false })}` };
    admin = { Authorization: `Bearer ${signPortalAccessToken({ sub: a.id, superAdmin: true })}` };
  });
  afterAll(async () => {
    await resetGemTable();
    await prisma.$disconnect();
  });

  async function volunteerWithPoints(email: string, projects: number) {
    const u = await prisma.user.create({ data: { email, detailsCompletedAt: new Date(), profile: { create: { name: 'Amaya Perera' } } } });
    await prisma.clubMembership.create({ data: { clubId: club.id, userId: u.id, status: 'ACTIVE', joinedAt: new Date('2026-03-01'), verifyStatus: 'VERIFIED' } });
    for (let i = 0; i < projects; i++) {
      const p = await prisma.project.create({
        data: { clubId: club.id, status: 'APPROVED', title: `Beach clean-up ${i + 1}`, format: 'IN_PERSON', startAt: new Date(Date.now() - (i + 2) * DAY), durationMinutes: 360, createdById: leadId },
      });
      await prisma.pointsEntry.create({ data: { userId: u.id, projectId: p.id, minutes: 360, points: 60 } });
      if (i === 0) await prisma.projectRole.create({ data: { projectId: p.id, userId: u.id, title: 'Project head', createdById: leadId } });
    }
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  }

  it('rules, request, leader approval and the PDF', async () => {
    const few = await volunteerWithPoints('few@example.org', 1);
    const mine = (await request(app).get('/users/me/letters').set(few.auth).expect(200)).body;
    expect(mine).toMatchObject({ canAsk: false, minPoints: 100, minProjects: 2 });
    expect(mine.missing).toEqual(['100 volunteer points (you have 60)', '2 projects attended (you have 1)']);
    expect((await request(app).post('/users/me/letters').set(few.auth).send({ purpose: 'a scholarship' })).status).toBe(403);

    // The super admin lowers the rules.
    expect((await request(app).put('/portal/admin/settings').set(leader).send({ values: { LETTER_MIN_POINTS: 50 } })).status).toBe(403);
    const s = await request(app).put('/portal/admin/settings').set(admin).send({ values: { LETTER_MIN_POINTS: 50, LETTER_MIN_PROJECTS: 1 } }).expect(200);
    expect(s.body.settings.map((x: { value: number }) => x.value)).toEqual([50, 1]);
    expect((await request(app).get('/users/me/letters').set(few.auth)).body.canAsk).toBe(true);

    // A compulsory gem activity blocks it.
    await prisma.gemActivity.updateMany({ where: { name: 'Complete orientation' }, data: { compulsory: true } });
    expect((await request(app).get('/users/me/letters').set(few.auth)).body.missing).toEqual(['Gem activity: Complete orientation']);
    await prisma.gemActivity.updateMany({ data: { compulsory: false } });

    const v = await volunteerWithPoints('v@example.org', 2);
    const asked = await request(app).post('/users/me/letters').set(v.auth).send({ purpose: 'the Fulbright scholarship', addressedTo: 'the Selection Committee' }).expect(201);
    expect(asked.body).toMatchObject({ status: 'WAITING', pdfReady: false });
    expect((await request(app).post('/users/me/letters').set(v.auth).send({ purpose: 'again' })).status).toBe(409);
    expect(await prisma.notification.count({ where: { type: 'LETTER_REQUEST' } })).toBe(1);

    // Leaders see it; only this chapter's leaders sign.
    const list = await request(app).get('/portal/letters').set(leader).expect(200);
    expect(list.body).toMatchObject({ waiting: 1, items: [{ id: asked.body.id, canReview: true, volunteer: { name: 'Amaya Perera' } }] });
    expect((await request(app).get(`/portal/letters/${asked.body.id}`).set(otherLeader)).status).toBe(403);
    const page = await request(app).get(`/portal/letters/${asked.body.id}`).set(leader).expect(200);
    expect(page.body.facts).toMatchObject({ points: 120, minutes: 720, projectCount: 2, roles: [{ title: 'Project head' }], chapter: 'UoC Club' });
    expect((await request(app).get(`/portal/letters/${asked.body.id}/pdf`).set(leader)).status).toBe(409);

    const ok = await request(app).post(`/portal/letters/${asked.body.id}/approve`).set(leader).send({ note: 'Amaya led our biggest clean-up.' }).expect(200);
    expect(ok.body).toMatchObject({ status: 'APPROVED', signerName: 'Kamal Silva', signerTitle: 'President, UoC Club', pdfReady: true });
    expect((await request(app).post(`/portal/letters/${asked.body.id}/reject`).set(leader).send({ reason: 'late' })).status).toBe(409);
    const pdf = await request(app).get(`/users/me/letters/${asked.body.id}/pdf`).set(v.auth).buffer(true).expect(200);
    expect(pdf.headers['content-type']).toBe('application/pdf');
    expect(pdf.body.slice(0, 4).toString()).toBe('%PDF');
    expect((await request(app).get(`/users/me/letters/${asked.body.id}/pdf`).set(few.auth)).status).toBe(404);
    expect(await prisma.notification.count({ where: { userId: v.id, type: 'LETTER_UPDATE' } })).toBe(1);
  });
});
