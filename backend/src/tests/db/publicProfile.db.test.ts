jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { signAccessToken } from '../../utils/jwt';
import { currentTerm } from '../../services/positionService';
import { describeDb, resetDatabase } from './helpers';

const DAY = 24 * 60 * 60 * 1000;

describeDb('Public Volunteer profile (database)', () => {
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('gives each Volunteer a share link and shows their profile without the mobile number', async () => {
    await resetDatabase();
    const d = await prisma.district.create({ data: { name: 'Colombo' } });
    const club = await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Colombo District Club' } });
    const lead = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead' } });
    const user = await prisma.user.create({
      data: {
        email: 'sanduni@example.org',
        phone: '+94771234567',
        profile: { create: { name: 'Sanduni Perera', bio: 'Beach lover', birthday: new Date('2001-05-04'), skills: ['Photography'] } },
      },
    });
    await prisma.clubMembership.create({ data: { clubId: club.id, userId: user.id, status: 'ACTIVE', joinedAt: new Date() } });
    await prisma.clubPosition.create({
      data: { clubId: club.id, userId: user.id, term: currentTerm(), kind: 'EXCO', title: 'President', appointedById: lead.id },
    });
    const project = (title: string, days: number) =>
      prisma.project.create({
        data: { clubId: club.id, status: 'APPROVED', title, format: 'IN_PERSON', startAt: new Date(Date.now() + days * DAY), durationMinutes: 120, createdById: lead.id },
      });
    const done = await project('Beach clean-up', -10);
    const waiting = await project('Mangrove planting', -2);
    await prisma.pointsEntry.create({ data: { userId: user.id, projectId: done.id, minutes: 120, points: 20 } });
    await prisma.projectRole.create({ data: { projectId: waiting.id, userId: user.id, title: 'Project head', createdById: lead.id } });

    const auth = { Authorization: `Bearer ${signAccessToken({ sub: user.id, roles: [] })}` };
    const link = await request(app).get('/users/me/public-profile').set(auth).expect(200);
    expect(link.body.code).toMatch(/^[a-z2-9]{10}$/);
    expect(link.body.url).toBe(`https://api.zeroplasticmovement.org/v/${link.body.code}`);
    expect(link.body.shareText).toContain('Sanduni Perera');
    // Same link every time.
    const again = await request(app).get('/users/me/public-profile').set(auth).expect(200);
    expect(again.body.code).toBe(link.body.code);

    const res = await request(app).get(`/public/volunteers/${link.body.code}`).expect(200);
    expect(res.body).toMatchObject({
      name: 'Sanduni Perera',
      title: 'President, Colombo District Club',
      email: 'sanduni@example.org',
      bio: 'Beach lover',
      club: { name: 'Colombo District Club', district: 'Colombo' },
      stats: { points: 20, hours: 2, projects: 1, level: 'Rookie', certificate: false },
    });
    expect(res.body.projectsTakenPart.map((p: { title: string }) => p.title)).toEqual(['Beach clean-up']);
    expect(res.body.projectRoles).toEqual([expect.objectContaining({ title: 'Project head', projectTitle: 'Mangrove planting' })]);
    expect(res.body.positions).toEqual([{ title: 'President', clubName: 'Colombo District Club', kind: 'EXCO', term: currentTerm(), current: true }]);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('771234567');
    expect(text).not.toContain('2001-05-04');
    expect(text).not.toContain(user.id);

    // The shared link: preview tags, then on to the portal page.
    const page = await request(app).get(`/v/${link.body.code}`).expect(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.text).toContain('og:title" content="Sanduni Perera · Zero Plastic Movement Volunteer"');
    expect(page.text).toContain(`/volunteer/?id=${link.body.code}`);
    expect(page.text).not.toContain('771234567');

    // Unknown, malformed and blacklisted: not found.
    await request(app).get('/public/volunteers/abcdefghjk').expect(404);
    await request(app).get('/public/volunteers/..%2Fx').expect(404);
    const bad = await request(app).get('/v/abcdefghjk').expect(404);
    expect(bad.text).toContain('Profile not found');
    await prisma.user.update({ where: { id: user.id }, data: { status: 'BANNED' } });
    await request(app).get(`/public/volunteers/${link.body.code}`).expect(404);
  });
});
