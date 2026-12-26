jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import http from 'http';
import { AddressInfo } from 'net';
import request from 'supertest';
import sharp from 'sharp';
import app from '../../app';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { setClient } from '../../services/storageService';
import { REBLOOM, SCENT_OF_SIGIRIYA, addPastProject } from '../../services/pastProjects';
import { articleHtml, forgetConnected, linkedInText, publishingIdle } from '../../services/publishingService';
import { signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;
const DAY = 24 * 60 * 60 * 1000;
const ALL_PAGES = 'ZEROPLASTIC:FACEBOOK,ZEROPLASTIC:LINKEDIN,ZEROPLASTIC:WEBSITE,IMPACT_CENTER:FACEBOOK,IMPACT_CENTER:INSTAGRAM';

describe('Texts for each page', () => {
  it('escapes what LinkedIn reads as markup, but not hashtags', () => {
    expect(linkedInText('Clean-up (north) *now* #YouthLead')).toBe('Clean-up \\(north\\) \\*now\\* #YouthLead');
  });
  it('makes safe web paragraphs and adds the other photos', () => {
    const html = articleHtml('One <b>\ntwo\n\nThree', 'A "title"', ['https://x/2.jpg']);
    expect(html).toContain('<p>One &lt;b&gt;<br>two</p>\n<p>Three</p>');
    expect(html).toContain('<img src="https://x/2.jpg" alt="A &quot;title&quot;"');
  });
});

describeDb('Publishing finished projects (database)', () => {
  let server: http.Server;
  let base: string;
  /** Stands in for the Make scenario: what it was asked, and what it answers. */
  let asked: Array<Record<string, any>>;
  let answers: Record<string, { status?: number; text: string }>;
  const stored: Record<string, Buffer> = {};
  let manager: Auth;
  let admin: Auth;
  let national: Auth;
  let dd: Auth;
  let club: { id: string };
  let managerId: string;

  const auth = (id: string, superAdmin = false): Auth => ({ Authorization: `Bearer ${signPortalAccessToken({ sub: id, superAdmin })}` });

  beforeAll(async () => {
    const jpeg = await sharp({ create: { width: 1600, height: 900, channels: 3, background: '#2a7' } }).jpeg().toBuffer();
    server = http.createServer((req, res) => {
      if (req.url === '/make') {
        let body = '';
        req.on('data', (d) => (body += d));
        req.on('end', () => {
          const p = JSON.parse(body);
          asked.push(p);
          const a = answers[p.action] ?? { text: 'FAILED: nothing set up' };
          res.writeHead(a.status ?? 200).end(a.text);
        });
        return;
      }
      if (req.url?.startsWith('/media/report-photos/')) return void res.writeHead(200, { 'content-type': 'image/jpeg' }).end(jpeg);
      res.writeHead(404).end();
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    env.make.webhookUrl = `${base}/make`;
    env.storage.publicUrl = `${base}/media`;
    setClient({ send: async (c: { input: { Key: string; Body: Buffer } }) => void (stored[c.input.Key] = c.input.Body) } as never);
  });
  afterAll(async () => {
    setClient(null);
    env.make.webhookUrl = '';
    env.storage.publicUrl = '';
    await new Promise((r) => server.close(r));
    await prisma.$disconnect();
  });

  beforeEach(async () => {
    await publishingIdle();
    await resetDatabase();
    forgetConnected();
    asked = [];
    answers = {
      pages: { text: ALL_PAGES },
      'write-caption': { text: 'A caption.\n\n#YouthLead' },
      'write-title': { text: '"Volunteers clean the beach"' },
      'write-article': { text: 'First paragraph.\n\nSecond **paragraph**.' },
      'post-facebook': { text: '100_200' },
      'post-linkedin': { text: 'urn:li:share:7' },
      'post-website': { text: 'volunteers-clean-the-beach' },
      'post-instagram': { text: 'https://www.instagram.com/p/abc/' },
    };
    const district = await prisma.district.create({ data: { name: 'Colombo' } });
    club = await prisma.club.create({ data: { districtId: district.id, type: 'UNIVERSITY', name: 'SLIIT Club', performing: true } });
    const make = (email: string, extra: object) => prisma.portalUser.create({ data: { email, name: email.split('@')[0], ...extra } });
    managerId = (await make('social@example.org', { roles: { create: [{ scope: 'SOCIAL_MEDIA', title: 'Social Media Manager' }] } })).id;
    manager = auth(managerId);
    admin = auth((await make('admin@example.org', { isSuperAdmin: true })).id, true);
    national = auth((await make('national@example.org', { roles: { create: [{ scope: 'NATIONAL' }] } })).id);
    dd = auth((await make('dd@example.org', { roles: { create: [{ scope: 'DISTRICT', scopeId: district.id }] } })).id);
  });

  async function project(title = 'Beach clean-up', status: 'APPROVED' | 'WAITING_FOR_REVIEW' = 'APPROVED') {
    return prisma.project.create({
      data: {
        clubId: club.id, status: 'APPROVED', markingPolicy: 1, title, format: 'IN_PERSON', startAt: new Date(Date.now() - 2 * DAY), durationMinutes: 180,
        locationName: 'Mount Lavinia', description: 'We cleaned the beach.', createdById: managerId,
        partners: { create: [{ name: 'Local hotel', status: 'APPROVED' }, { name: 'Refused brand', status: 'REJECTED' }] },
        report: {
          create: {
            status, createdById: managerId, plasticKg: 12.5, bags: 4, highlights: 'The north end is clean.', problems: 'A secret problem.',
            photoUrls: [`${base}/media/report-photos/1.jpg`, `${base}/media/report-photos/2.jpg`, 'https://elsewhere.example.org/3.jpg'],
            ...(status === 'APPROVED' ? { approvedAt: new Date() } : {}),
          },
        },
      },
    });
  }
  const url = (id: string, rest = '') => `/portal/publishing/${id}${rest}`;

  async function written(id: string) {
    await request(app).post(url(id, '/write')).set(manager).expect(200);
    await publishingIdle();
    return (await request(app).get(url(id)).set(manager).expect(200)).body;
  }

  it('is only for Social Media Managers and super admins, and managers get nothing else', async () => {
    const p = await project();
    for (const who of [national, dd]) {
      await request(app).get('/portal/publishing').set(who).expect(403);
      await request(app).post(url(p.id, '/publish')).set(who).send({ channels: ['FACEBOOK'] }).expect(403);
    }
    await request(app).get('/portal/publishing').set(admin).expect(200);
    await request(app).get('/portal/publishing').set(manager).expect(200);
    await request(app).get('/portal/clubs/sides').set(manager).expect(200);
    await request(app).get('/portal/notifications').set(manager).expect(200);
    await request(app).get('/portal/auth/me').set(manager).expect(200);
    for (const path of ['/portal/projects', `/portal/projects/${p.id}`, '/portal/clubs', '/portal/districts', '/portal/volunteers', '/portal/reports', '/portal/partners', '/portal/gem-activities', '/portal/excellence/frameworks', '/portal/old-app', '/portal/Projects', '/portal/admin/users']) {
      expect([path, (await request(app).get(path).set(manager)).status]).toEqual([path, 403]);
    }
    await request(app).post('/portal/media/upload?folder=project-photos').set(manager).set('Content-Type', 'image/jpeg').send(Buffer.from('x')).expect(403);
    await request(app).post('/portal/media/upload?folder=publish-photos').set(manager).set('Content-Type', 'image/jpeg').send(Buffer.from('x')).expect(201);
    // With a second role they work as before.
    await prisma.portalRole.create({ data: { portalUserId: managerId, scope: 'CLUB', scopeId: club.id } });
    await request(app).get('/portal/projects').set(manager).expect(200);
  });

  it('can be given on Portal users and to someone waiting for access', async () => {
    const res = await request(app)
      .post('/portal/admin/users')
      .set(admin)
      .send({ email: 'new@example.org', name: 'New Manager', roles: [{ scope: 'SOCIAL_MEDIA', title: 'Social Media Manager' }] })
      .expect(201);
    expect((res.body.user ?? res.body).roles[0]).toMatchObject({ scope: 'SOCIAL_MEDIA', scopeId: null });
    const link = await prisma.portalSignupLink.create({ data: { tokenHash: 'h', label: 'x', expiresAt: new Date(Date.now() + DAY), createdById: managerId } });
    const reg = await prisma.portalRegistration.create({
      data: { linkId: link.id, email: 'kamal@example.org', firstName: 'Kamal', lastName: 'P', whatsapp: '1', mobile: '1', address: 'a', nicNumber: '1', studyStatus: 'GRADUATED', status: 'PENDING' },
    });
    const ok = await request(app).post(`/portal/admin/registrations/${reg.id}/approve`).set(admin).send({ as: 'SOCIAL_MEDIA_MANAGER' }).expect(200);
    expect(ok.body.roles).toEqual([expect.objectContaining({ scope: 'SOCIAL_MEDIA', title: 'Social Media Manager' })]);
  });

  it('writes the texts when a report is approved, from the facts only, and tells the manager', async () => {
    const p = await project('Beach clean-up', 'WAITING_FOR_REVIEW');
    expect((await request(app).get('/portal/publishing').set(manager)).body.total).toBe(0);
    await request(app).post(`/portal/projects/${p.id}/report/approve`).set(dd).send({}).expect(200);
    await publishingIdle();
    const got = (await request(app).get(url(p.id)).set(manager).expect(200)).body;
    expect(got).toMatchObject({
      brand: 'ZEROPLASTIC', caption: 'A caption.\n\n#YouthLead', blogTitle: 'Volunteers clean the beach', blogPost: 'First paragraph.\n\nSecond paragraph.', textStatus: 'READY',
      photoUrls: [`${base}/media/report-photos/1.jpg`, `${base}/media/report-photos/2.jpg`],
    });
    const facts = asked.find((a) => a.action === 'write-caption')!;
    expect(facts.partners).toBe('Local hotel');
    expect(facts.summary).toContain('Waste collected: 12.5 kg');
    expect(JSON.stringify(facts)).not.toContain('secret problem');
    // Nothing is posted by itself.
    expect(asked.some((a) => a.action.startsWith('post-'))).toBe(false);
    const alerts = await prisma.notification.findMany({ where: { type: 'PUBLISH_READY' } });
    expect(alerts.map((a) => a.portalUserId)).toEqual([managerId]);
  });

  it('posts what was saved, once per page, and keeps the links', async () => {
    const p = await project();
    const now = await written(p.id);
    const { caption: _c, ...rest } = { brand: now.brand, caption: now.caption, blogTitle: now.blogTitle, blogPost: now.blogPost, photoUrls: now.photoUrls };
    await request(app).put(url(p.id)).set(manager).send({ ...rest, caption: 'Checked (by a person).' }).expect(200);
    await request(app).put(url(p.id)).set(manager).send({ ...rest, caption: 'x', photoUrls: ['https://elsewhere.example.org/3.jpg'] }).expect(400);

    const send = () => request(app).post(url(p.id, '/publish')).set(manager).send({ channels: ['FACEBOOK', 'LINKEDIN', 'WEBSITE'] });
    const both = await Promise.all([send(), send()]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    await publishingIdle();
    const posts = asked.filter((a) => a.action.startsWith('post-'));
    expect(posts.map((a) => a.action).sort()).toEqual(['post-facebook', 'post-linkedin', 'post-website']);
    const by = (a: string) => posts.find((x) => x.action === a)!;
    expect(by('post-facebook')).toMatchObject({ brand: 'ZEROPLASTIC', text: 'Checked (by a person).', photoCount: 2 });
    expect(by('post-linkedin')).toMatchObject({ text: 'Checked \\(by a person\\).', photoCount: 1 });
    expect(by('post-website').title).toBe('Volunteers clean the beach');
    expect(by('post-website').text).toContain('<figure');

    const after = (await request(app).get(url(p.id)).set(manager)).body;
    expect(Object.fromEntries(after.posts.map((x: any) => [x.channel, [x.status, x.link]]))).toEqual({
      FACEBOOK: ['POSTED', 'https://www.facebook.com/100_200'],
      LINKEDIN: ['POSTED', 'https://www.linkedin.com/feed/update/urn:li:share:7/'],
      WEBSITE: ['POSTED', 'https://www.zeroplastic.lk/volunteers-clean-the-beach/'],
    });
    expect((await request(app).get('/portal/publishing?tab=PUBLISHED').set(manager)).body).toMatchObject({ total: 1, counts: { READY: 0, PUBLISHED: 1 } });

    // Also for the other brand, where Instagram gets portrait copies.
    await request(app).put(url(p.id)).set(manager).send({ ...rest, caption: 'Hi', brand: 'IMPACT_CENTER' }).expect(200);
    await request(app).post(url(p.id, '/publish')).set(manager).send({ channels: ['INSTAGRAM'] }).expect(200);
    await publishingIdle();
    const ig = asked.find((a) => a.action === 'post-instagram')!;
    const copy = await sharp(stored[ig.files[0].image_url.replace(`${base}/media/`, '')]).metadata();
    expect([copy.format, copy.width, copy.height]).toEqual(['jpeg', 1080, 1350]);

    const log = await prisma.auditLog.findFirst({ where: { action: 'POST /portal/publishing/:projectId/publish' }, orderBy: { id: 'desc' } });
    expect(log).toMatchObject({ targetLabel: 'Beach clean-up', clubId: club.id });
  });

  it('lets a failed post be tried again, but an unclear one only after a person checked', async () => {
    const p = await project();
    await written(p.id);
    const go = (channel: string) => request(app).post(url(p.id, '/publish')).set(manager).send({ channels: [channel] });
    answers['post-facebook'] = { status: 502, text: 'FAILED: The page is not connected' };
    answers['post-linkedin'] = { status: 500, text: 'Scenario failed to complete.' };
    await go('FACEBOOK').expect(200);
    await go('LINKEDIN').expect(200);
    await publishingIdle();
    let posts = (await request(app).get(url(p.id)).set(manager)).body.posts;
    expect(posts.find((x: any) => x.channel === 'FACEBOOK')).toMatchObject({ status: 'FAILED', error: 'The page is not connected' });
    const unclear = posts.find((x: any) => x.channel === 'LINKEDIN');
    expect(unclear.status).toBe('UNSURE');
    expect((await request(app).get('/portal/publishing').set(manager)).body.counts.READY).toBe(1);

    answers['post-facebook'] = { text: '1_2' };
    answers['post-linkedin'] = { text: 'urn:li:share:8' };
    await go('FACEBOOK').expect(200);
    await go('LINKEDIN').expect(409);
    await request(app).post(`/portal/publication-posts/${unclear.id}/check`).set(manager).send({ online: false }).expect(200);
    await request(app).post(`/portal/publication-posts/${unclear.id}/check`).set(manager).send({ online: true }).expect(409);
    await go('LINKEDIN').expect(200);
    await publishingIdle();
    posts = (await request(app).get(url(p.id)).set(manager)).body.posts;
    expect(posts.every((x: any) => x.status === 'POSTED')).toBe(true);
  });

  it('says what is missing before anything is sent', async () => {
    const p = await project();
    const go = (id: string, channels: string[]) => request(app).post(url(id, '/publish')).set(manager).send({ channels });
    expect((await go(p.id, ['FACEBOOK'])).status).toBe(400);
    await written(p.id);
    const notConnected = await go(p.id, ['FACEBOOK', 'INSTAGRAM']);
    expect([notConnected.status, notConnected.body.error.message]).toEqual([400, 'ZeroPlastic isn’t connected to Instagram in Make yet.']);
    const demo = await project('Demo: clean-up');
    await written(demo.id);
    expect((await go(demo.id, ['FACEBOOK'])).body.error.message).toContain('demo project');
    await prisma.project.update({ where: { id: p.id }, data: { status: 'SUSPENDED' } });
    expect((await go(p.id, ['FACEBOOK'])).status).toBe(404);
    expect(asked.some((a) => a.action.startsWith('post-'))).toBe(false);
  });

  it('keeps earlier texts when writing fails, and closes requests that never got an answer', async () => {
    const p = await project();
    await written(p.id);
    answers['write-title'] = { status: 502, text: 'FAILED: out of credits' };
    const got = await written(p.id);
    expect(got).toMatchObject({ textStatus: 'FAILED', caption: 'A caption.\n\n#YouthLead' });

    const old = new Date(Date.now() - 10 * 60 * 1000);
    await prisma.projectPublication.update({ where: { projectId: p.id }, data: { textStatus: 'WRITING', textStartedAt: old } });
    await prisma.publicationPost.create({ data: { projectId: p.id, brand: 'ZEROPLASTIC', channel: 'FACEBOOK', text: 'x', createdById: managerId, createdAt: old } });
    const later = (await request(app).get(url(p.id)).set(manager)).body;
    expect([later.textStatus, later.posts[0].status]).toEqual(['FAILED', 'UNSURE']);
  });

  it('follows active and pending clubs, and projects can be set aside', async () => {
    const p = await project();
    const list = async (qs: string) => (await request(app).get(`/portal/publishing?${qs}`).set(manager).expect(200)).body;
    expect((await list('clubs=active')).total).toBe(1);
    expect((await list('clubs=pending')).total).toBe(0);
    await request(app).put(url(p.id, '/not-publishing')).set(manager).send({ notPublishing: true }).expect(200);
    expect((await list('clubs=active')).counts).toEqual({ READY: 0, PUBLISHED: 0, NOT_PUBLISHING: 1 });
    expect((await list('tab=NOT_PUBLISHING')).items[0].title).toBe('Beach clean-up');
  });

  it('adds the project held before the portal once, ready to publish, without alerts or marks for Volunteers', async () => {
    expect(await addPastProject(REBLOOM)).toBeNull();
    const ruhuna = await prisma.club.create({
      data: { districtId: (await prisma.district.findFirstOrThrow()).id, type: 'UNIVERSITY', name: 'Ruhuna Club', university: REBLOOM.university, performing: true },
    });
    const id = (await addPastProject(REBLOOM))!;
    await publishingIdle();
    expect(await addPastProject(REBLOOM)).toBeNull();
    expect(await prisma.project.count({ where: { clubId: ruhuna.id } })).toBe(1);

    const view = (await request(app).get(url(id)).set(manager).expect(200)).body;
    expect(view).toMatchObject({ project: { title: REBLOOM.title, organiser: 'Ruhuna Club' }, textStatus: 'READY', photoUrls: [] });
    const facts = asked.find((a) => a.action === 'write-caption')!;
    expect(facts.partners).toBe('Seetha Holdings Company');
    expect(facts.summary).toContain('Date: 1 August 2026');
    expect(facts.summary).not.toContain('Volunteers who took part');
    expect(await prisma.pointsEntry.count()).toBe(0);
    expect(await prisma.auditLog.count({ where: { targetId: id, action: 'SYSTEM past-project' } })).toBe(1);
  });

  it('adds a project without a club, with its photo and texts in place, and publishes it for the Impact Center', async () => {
    const past = { ...SCENT_OF_SIGIRIYA, photo: `${base}/media/report-photos/scent.jpg` };
    answers.pages.text = `${ALL_PAGES},IMPACT_CENTER:WEBSITE`;
    await expect(addPastProject({ ...past, photo: `${base}/gone.jpg` })).rejects.toThrow('photo');
    expect(await prisma.project.count()).toBe(0);

    const id = (await addPastProject(past))!;
    await publishingIdle();
    expect(await addPastProject(past)).toBeNull();
    const view = (await request(app).get(url(id)).set(manager).expect(200)).body;
    expect(view).toMatchObject({ brand: 'IMPACT_CENTER', textStatus: 'READY', caption: past.texts.caption, blogTitle: past.texts.blogTitle, project: { organiser: 'ZeroPlastic National Movement' } });
    expect(view.photoUrls).toHaveLength(1);
    expect(asked.some((a) => a.action.startsWith('write-'))).toBe(false);

    await request(app).post(`${url(id)}/publish`).set(manager).send({ channels: ['WEBSITE'] }).expect(200);
    await publishingIdle();
    expect(asked.find((a) => a.action === 'post-website')).toMatchObject({ brand: 'IMPACT_CENTER', title: past.texts.blogTitle, photoCount: 1 });
  });
});
