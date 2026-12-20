jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { describeDb, resetDatabase } from './helpers';

const DAY = 24 * 60 * 60 * 1000;

describeDb('Public projects map (database)', () => {
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('lists approved projects from the last 7 days and the next 14, without login or private data', async () => {
    await resetDatabase();
    const d = await prisma.district.create({ data: { name: 'Colombo' } });
    const club = await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Colombo District Club' } });
    const lead = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead' } });
    const head = await prisma.user.create({
      data: { email: 'head@example.org', phone: '+94771234567', profile: { create: { name: 'Kasun Perera' } } },
    });
    const make = (title: string, days: number, status: 'APPROVED' | 'PENDING_REVIEW' | 'CANCELLED' = 'APPROVED') =>
      prisma.project.create({
        data: {
          clubId: club.id,
          status,
          title,
          format: 'IN_PERSON',
          startAt: new Date(Date.now() + days * DAY),
          durationMinutes: 120,
          locationName: 'Mount Lavinia beach',
          latitude: 6.8301,
          longitude: 79.8636,
          meetingUrl: 'https://meet.example.org/secret',
          createdById: lead.id,
        },
      });
    const past = await make('Last week', -5);
    await make('Too old', -9);
    await make('Next week', 6);
    await make('Too far', 20);
    await make('Waiting review', 3, 'PENDING_REVIEW');
    await prisma.projectRole.create({ data: { projectId: past.id, userId: head.id, title: 'Project head', createdById: lead.id } });
    await prisma.rsvp.create({ data: { projectId: past.id, userId: head.id, status: 'GOING' } });

    const res = await request(app).get('/public/projects').expect(200);
    expect(res.body.projects.map((p: { title: string }) => p.title)).toEqual(['Last week', 'Next week']);
    const p = res.body.projects[0];
    expect(p).toMatchObject({ locationName: 'Mount Lavinia beach', latitude: 6.8301, club: { name: 'Colombo District Club' } });
    expect(p.committee).toEqual([{ title: 'Project head', name: 'Kasun Perera', photoUrl: null, contactPhone: '+94771234567' }]);
    const text = JSON.stringify(res.body);
    expect(text).not.toContain('meet.example.org');
    expect(text).not.toContain('head@example.org');
    expect(text).not.toContain(head.id);
    expect(res.body.appLinks).toEqual({ ios: null, android: null });
  });
});
