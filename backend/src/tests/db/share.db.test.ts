jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import sharp from 'sharp';
import app from '../../app';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import * as pictures from '../../services/sharePicture';
import { signAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

const DAY = 24 * 60 * 60 * 1000;
type Auth = Record<string, string>;

describeDb('Sharing on social media (database)', () => {
  let clubId: string;
  let leadId: string;

  beforeEach(async () => {
    await resetDatabase();
    const d = await prisma.district.create({ data: { name: 'Colombo' } });
    clubId = (await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Colombo District Club' } })).id;
    leadId = (await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead' } })).id;
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function volunteer(name: string, createdAt = new Date()) {
    const u = await prisma.user.create({ data: { email: `${name.split(' ')[0].toLowerCase()}@example.org`, createdAt, profile: { create: { name } } } });
    await prisma.clubMembership.create({ data: { clubId, userId: u.id, status: 'ACTIVE', joinedAt: createdAt } });
    return { id: u.id, auth: { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` } as Auth };
  }
  async function attended(userId: string, points: number, minutes: number) {
    const p = await prisma.project.create({
      data: { clubId, status: 'APPROVED', title: 'Beach clean-up', format: 'IN_PERSON', startAt: new Date(Date.now() - 3 * DAY), durationMinutes: 120, createdById: leadId },
    });
    return prisma.pointsEntry.create({ data: { userId, projectId: p.id, minutes, points } });
  }
  const share = async (auth: Auth) => (await request(app).get('/users/me/share').set(auth).expect(200)).body;
  const seen = (auth: Auth, level: string) => request(app).post('/users/me/share/seen').set(auth).send({ level });

  it('gives a new Volunteer without a level a welcome pop-up once', async () => {
    const u = await volunteer('Kasun Silva');
    const s = await share(u.auth);
    expect(s.popup).toEqual({ level: 'ROOKIE', title: 'You’re a ZeroPlastic Volunteer!', body: 'Your picture is ready. Share the good news with your friends.' });
    expect(s.cards.map((c: { key: string }) => c.key)).toEqual(['level']);
    await seen(u.auth, 'ROOKIE').expect(204);
    expect((await share(u.auth)).popup).toBeNull();
  });

  it('shows the pop-up again at a higher level only, also when marks go down and up', async () => {
    const u = await volunteer('Sanduni Perera', new Date('2023-04-02'));
    const first = await attended(u.id, 1200, 1230);
    const s = await share(u.auth);
    expect(s.popup).toMatchObject({ level: 'HERO', title: 'You’re a Hero Volunteer!', body: 'You’ve passed 1,000 marks. Let people know what you’ve done.' });
    expect(s.cards.map((c: { key: string }) => c.key)).toEqual(['level', 'hours', 'start']);
    // 20.5 hours: rounded down.
    const draw = jest.spyOn(pictures, 'drawSharePicture');
    await request(app).get('/users/me/share/level/picture').set(u.auth).expect(200);
    expect(draw.mock.calls[0][0]).toMatchObject({ look: 'HERO', headline: ['Hero', 'Volunteer'], stat: { value: '20', lines: ['hours volunteered', 'across 1 project'] } });
    await seen(u.auth, 'HERO').expect(204);
    await seen(u.auth, 'CERTIFIED').expect(204); // a late answer never lowers it
    expect((await share(u.auth)).popup).toBeNull();

    await prisma.pointsEntry.update({ where: { id: first.id }, data: { points: 600 } });
    expect((await share(u.auth)).popup).toBeNull();
    await prisma.pointsEntry.update({ where: { id: first.id }, data: { points: 1200 } });
    expect((await share(u.auth)).popup).toBeNull();
    await attended(u.id, 900, 600);
    const next = await share(u.auth);
    expect(next.popup).toMatchObject({ level: 'SUPER_HERO' });
    expect(next.cards[0].version).not.toBe(s.cards[0].version);
    await seen(u.auth, 'SUPER_HERO').expect(204);
    await attended(u.id, 3000, 3000);
    expect((await share(u.auth)).popup).toMatchObject({ level: 'TITAN', title: 'You’re a Titan Volunteer!' });
  });

  it('does not call someone new who joined long ago, and holds the pop-up while suspended', async () => {
    const u = await volunteer('Nimal Fernando', new Date(Date.now() - 200 * DAY));
    expect((await share(u.auth)).popup.title).toBe('Thank you, Nimal!');
    await prisma.clubMembership.updateMany({ where: { userId: u.id }, data: { status: 'SUSPENDED' } });
    expect((await share(u.auth)).popup).toBeNull();
  });

  it('draws the picture, with a photo only from our own storage', async () => {
    const u = await volunteer('Sanduni Perera');
    env.storage.publicUrl = 'https://media.example.org';
    const jpeg = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#ff00ff' } }).jpeg().toBuffer();
    const get = jest.spyOn(global, 'fetch').mockImplementation(async () => new Response(new Uint8Array(jpeg)));
    const middle = async () => {
      const res = await request(app).get('/users/me/share/level/picture').set(u.auth).expect(200).expect('Content-Type', 'image/jpeg');
      const { data, info } = await sharp(res.body).raw().toBuffer({ resolveWithObject: true });
      expect([info.width, info.height]).toEqual([1080, 1350]);
      const at = (300 * info.width + 778) * info.channels;
      return [...data.subarray(at, at + 3)];
    };
    await prisma.profile.update({ where: { userId: u.id }, data: { imageUrl: 'https://elsewhere.example.com/a.jpg' } });
    expect((await middle())[1]).toBeGreaterThan(200); // the pale background behind the initials
    expect(get).not.toHaveBeenCalled();
    await prisma.profile.update({ where: { userId: u.id }, data: { imageUrl: 'https://media.example.org/profile-photos/a.jpg' } });
    expect((await middle())[1]).toBeLessThan(40);
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('asks for a photo first, also with a level, and stops asking once there is one', async () => {
    const u = await volunteer('Kasun Silva', new Date('2026-12-26T20:00:00Z'));
    expect((await share(u.auth)).addPhoto).toEqual({ title: 'Add your photo', body: 'Your social media picture is almost ready. It only needs you in it.', note: null });
    const draw = jest.spyOn(pictures, 'drawSharePicture');
    const drawn = async (query = '') => {
      await request(app).get(`/users/me/share/level/picture${query}`).set(u.auth).expect(200);
      return draw.mock.calls[draw.mock.calls.length - 1][0];
    };
    // The joining day is the day in Sri Lanka.
    expect(await drawn('?ask=photo')).toMatchObject({ askPhoto: true, lead: 'Happy to be a', headline: ['ZeroPlastic', 'Volunteer'], stat: { lines: ['Joined', '27 December 2026'] } });
    expect(await drawn()).toMatchObject({ askPhoto: false });
    await attended(u.id, 1200, 1230);
    expect((await share(u.auth)).addPhoto.title).toBe('You’re a Hero Volunteer!');
    await seen(u.auth, 'HERO').expect(204);
    expect((await share(u.auth)).addPhoto.title).toBe('Add your photo');
    await request(app).patch('/users/me').set(u.auth).send({ imageUrl: 'https://media.example.org/profile-photos/a.jpg' }).expect(200);
    expect((await share(u.auth)).addPhoto).toBeNull();
    expect(await drawn('?ask=photo')).toMatchObject({ askPhoto: false });
  });

  it('puts only the first name of someone under 18 on the picture, without their club', async () => {
    const u = await volunteer('W.M. Nethmi Perera');
    const draw = jest.spyOn(pictures, 'drawSharePicture');
    const born = (years: number) => prisma.profile.update({ where: { userId: u.id }, data: { birthday: new Date(Date.now() - years * 365.25 * DAY - 2 * DAY) } });
    await born(15);
    expect((await share(u.auth)).addPhoto.note).toContain('parent or guardian');
    await request(app).get('/users/me/share/level/picture').set(u.auth).expect(200);
    expect(draw.mock.calls[0][0]).toMatchObject({ name: 'Nethmi', club: null });
    await born(18);
    expect((await share(u.auth)).addPhoto.note).toBeNull();
    await request(app).get('/users/me/share/level/picture').set(u.auth).expect(200);
    expect(draw.mock.calls[1][0]).toMatchObject({ name: 'W.M. Nethmi Perera', club: 'Colombo District Club' });
  });

  it('refuses unknown pictures and levels, and people who are not signed in', async () => {
    const u = await volunteer('Kasun Silva');
    await request(app).get('/users/me/share/hours/picture').set(u.auth).expect(404);
    await seen(u.auth, 'NOPE').expect(400);
    await request(app).get('/users/me/share').expect(401);
    await request(app).get('/users/me/share/level/picture').expect(401);
  });
});

describe('Share picture', () => {
  it('works without a readable photo, with long names and with Sinhala and Tamil names', async () => {
    for (const name of ['Wickramasinghe Mudiyanselage Tharushi Dilhani Karunanayake', 'සඳුනි පෙරේරා', 'கவிதா சிவகுமார்', '🌊']) {
      const out = await pictures.drawSharePicture({ look: 'HERO', headline: ['Hero', 'Volunteer'], stat: null, name, club: null, photo: Buffer.from('not a picture') });
      expect((await sharp(out).metadata()).format).toBe('jpeg');
    }
    expect(pictures.initials('Sanduni Dilhani Perera')).toBe('SP');
    expect(pictures.initials('Kasun')).toBe('K');
  });
});
