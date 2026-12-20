jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import { S3Client } from '@aws-sdk/client-s3';
import app from '../../app';
import { prisma } from '../../config/prisma';
import * as storage from '../../services/storageService';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const KEY = 'founder-inbox/2b1f3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d.pdf';

describeDb('Complaints and suggestions to the founder (database)', () => {
  let founder: Auth;
  let founderId: string;
  let volunteer: Auth;
  let other: Auth;
  let leader: Auth;
  let director: Auth;

  beforeEach(async () => {
    await resetDatabase();
    const f = await prisma.portalUser.create({ data: { email: 'founder@example.org', name: 'Founder', isSuperAdmin: true } });
    founderId = f.id;
    founder = { Authorization: `Bearer ${signPortalAccessToken({ sub: f.id, superAdmin: true })}` };
    const district = await prisma.district.create({ data: { name: 'Colombo' } });
    const club = await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Colombo District Club' } });
    const v = await prisma.user.create({ data: { email: 'v@example.org', profile: { create: { name: 'Amaya Silva' } } } });
    await prisma.clubMembership.create({ data: { userId: v.id, clubId: club.id, status: 'ACTIVE' } });
    volunteer = { Authorization: `Bearer ${signAccessToken({ sub: v.id, roles: [] })}` };
    const o = await prisma.user.create({ data: { email: 'o@example.org' } });
    other = { Authorization: `Bearer ${signAccessToken({ sub: o.id, roles: [] })}` };
    const l = await prisma.portalUser.create({
      data: { email: 'pres@example.org', name: 'Pres', roles: { create: { scope: 'CLUB', scopeId: club.id, isClubAdmin: true, isCoordinator: true } } },
    });
    leader = { Authorization: `Bearer ${signPortalAccessToken({ sub: l.id, superAdmin: false })}` };
    const d = await prisma.portalUser.create({ data: { email: 'dd@example.org', name: 'DD', roles: { create: { scope: 'NATIONAL' } } } });
    director = { Authorization: `Bearer ${signPortalAccessToken({ sub: d.id, superAdmin: false })}` };
  });
  afterAll(async () => {
    storage.setClient(null);
    await prisma.$disconnect();
  });

  it('a Volunteer writes to the founder; only the founder can read it', async () => {
    // Attachments must be uploaded to the private folder first.
    const bad = await request(app)
      .post('/users/me/founder-messages')
      .set(volunteer)
      .send({ kind: 'COMPLAINT', subject: 'Unfair treatment', body: 'Something happened at the beach clean-up.', attachments: [{ key: 'profile-photos/x.jpg', name: 'x.jpg' }] });
    expect(bad.status).toBe(400);

    const sent = await request(app)
      .post('/users/me/founder-messages')
      .set(volunteer)
      .send({ kind: 'COMPLAINT', subject: 'Unfair treatment', body: 'Something happened at the beach clean-up.', attachments: [{ key: KEY, name: 'statement.pdf' }] })
      .expect(201);
    expect(sent.body).toMatchObject({ kind: 'COMPLAINT', status: 'NEW', attachments: [{ name: 'statement.pdf' }] });
    expect(sent.body.attachments[0].key).toBeUndefined();

    // The alert reaches only the founder and says nothing of what was written.
    const alerts = await prisma.notification.findMany({ where: { type: 'FOUNDER_MESSAGE' } });
    expect(alerts.map((a) => a.portalUserId)).toEqual([founderId]);
    expect(alerts[0].body).not.toContain('beach');
    expect(alerts[0].needsAction).toBe(true);

    // The Volunteer sees their own; nobody else's.
    expect((await request(app).get('/users/me/founder-messages').set(volunteer)).body).toHaveLength(1);
    expect((await request(app).get('/users/me/founder-messages').set(other)).body).toHaveLength(0);

    // Chapter leaders, Coordinators and the national team can't read it.
    for (const auth of [leader, director]) {
      expect((await request(app).get('/portal/admin/founder-inbox').set(auth)).status).toBe(403);
      expect((await request(app).get(`/portal/admin/founder-inbox/${sent.body.id}`).set(auth)).status).toBe(403);
    }
    expect((await request(app).get('/portal/admin/founder-inbox').set(volunteer)).status).toBe(401);

    const box = await request(app).get('/portal/admin/founder-inbox').set(founder).expect(200);
    expect(box.body.newCount).toBe(1);
    expect(box.body.items[0].volunteer).toMatchObject({ name: 'Amaya Silva', email: 'v@example.org', chapter: { name: 'Colombo District Club', district: 'Colombo' } });

    const opened = await request(app).get(`/portal/admin/founder-inbox/${sent.body.id}`).set(founder).expect(200);
    expect(opened.body.status).toBe('READ');

    const sign = jest.spyOn(storage, 'privateDownloadUrl').mockResolvedValue('https://signed.example/file');
    const file = await request(app).get(`/portal/admin/founder-inbox/${sent.body.id}/attachments/0`).set(founder).expect(200);
    expect(file.body.url).toBe('https://signed.example/file');
    expect(sign).toHaveBeenCalledWith(KEY, 'statement.pdf');
    sign.mockRestore();
    expect((await request(app).get(`/portal/admin/founder-inbox/${sent.body.id}/attachments/3`).set(founder)).status).toBe(404);

    const closed = await request(app)
      .patch(`/portal/admin/founder-inbox/${sent.body.id}`)
      .set(founder)
      .send({ status: 'CLOSED', founderNote: 'Spoke to the chapter.' })
      .expect(200);
    expect(closed.body).toMatchObject({ status: 'CLOSED', founderNote: 'Spoke to the chapter.' });
    // The Volunteer sees it was closed, but never the founder's private note.
    const mine = (await request(app).get('/users/me/founder-messages').set(volunteer)).body[0];
    expect(mine.status).toBe('CLOSED');
    expect(mine.founderNote).toBeUndefined();
  });

  it('upload tickets for the private folder have no public URL, and downloads are short-lived signed links', async () => {
    storage.setClient(new S3Client({ region: 'auto', endpoint: 'https://storage.example', credentials: { accessKeyId: 'a', secretAccessKey: 'b' } }));
    const res = await request(app).post('/media/upload-url').set(volunteer).send({ folder: 'founder-inbox', contentType: 'application/pdf', sizeBytes: 1000 }).expect(201);
    expect(res.body.publicUrl).toBe('');
    expect(res.body.key).toMatch(/^founder-inbox\/[0-9a-f-]{36}\.pdf$/);
    const url = await storage.privateDownloadUrl(res.body.key, 'my statement.pdf');
    expect(url).toContain('X-Amz-Expires=300');
    expect(url).toContain('my_statement.pdf');
  });
});
