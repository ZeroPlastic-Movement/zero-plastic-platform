jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import { readFileSync } from 'fs';
import path from 'path';
import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { publicCodeFor, publicProfile } from '../../services/publicProfileService';
import { formatVolunteerNumber, giveMissingNumbers, giveNumber, parseVolunteerNumber } from '../../services/volunteerNumberService';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

type Auth = Record<string, string>;

describe('Volunteer number format', () => {
  it('formats, and reads what people type in a search box', () => {
    expect([formatVolunteerNumber(24), formatVolunteerNumber(123456), formatVolunteerNumber(null)]).toEqual(['ZP24', 'ZP123456', null]);
    expect(['ZP00024', 'zp24', ' 24 ', 'ZP-24'].map(parseVolunteerNumber)).toEqual([24, 24, 24, 24]);
    expect(['0771234567', 'Amaya', '', 'ZP0', null].map(parseVolunteerNumber)).toEqual([null, null, null, null, null]);
  });
});

describeDb('Volunteer numbers (database)', () => {
  let clubId: string;
  let admin: Auth;

  const auth = (id: string): Auth => ({ Authorization: `Bearer ${signAccessToken({ sub: id, roles: [] })}` });
  const old = (id: number, firstName: string, since: string, data: object = {}) =>
    prisma.oldAppVolunteer.create({ data: { id, firstName, lastName: 'Perera', email: `${id}@example.org`, since: new Date(since), ...data } });
  const user = (email: string, createdAt = '2026-12-24', data: object = {}) =>
    prisma.user.create({
      data: { email, createdAt: new Date(createdAt), detailsCompletedAt: new Date(), profile: { create: { name: email.split('@')[0] } }, memberships: { create: { clubId, status: 'ACTIVE', joinedAt: new Date() } }, ...data },
    });
  const numberOf = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })).volunteerNumber;
  /** The one-time numbering, as it runs on the live database: on data that has no numbers yet. */
  async function migrate() {
    await prisma.$executeRawUnsafe('ALTER TABLE "users" DROP COLUMN "volunteerNumber", DROP COLUMN "ownNumber"');
    await prisma.$executeRawUnsafe('ALTER TABLE "old_app_volunteers" DROP COLUMN "volunteerNumber"');
    await prisma.$executeRawUnsafe('DROP SEQUENCE "volunteer_number_seq"');
    // One connection, because of the temporary table.
    await prisma.$transaction(async (tx) => {
      for (const name of ['20261229030000_volunteer_numbers', '20261229120000_volunteer_numbers_by_registration']) {
        const sql = readFileSync(path.join(__dirname, `../../../prisma/migrations/${name}/migration.sql`), 'utf8').replace(/^--.*$/gm, '');
        for (const s of sql.split(';').filter((x) => x.trim())) await (/^\s*SELECT/.test(s) ? tx.$queryRawUnsafe(s) : tx.$executeRawUnsafe(s));
      }
    });
  }

  beforeEach(async () => {
    await resetDatabase();
    const district = await prisma.district.create({ data: { name: 'Galle' } });
    clubId = (await prisma.club.create({ data: { districtId: district.id, type: 'DISTRICT', name: 'Galle' } })).id;
    const a = await prisma.portalUser.create({ data: { email: 'admin@example.org', name: 'Admin', isSuperAdmin: true } });
    admin = { Authorization: `Bearer ${signPortalAccessToken({ sub: a.id, superAdmin: true })}` };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('numbers everyone by the date they registered, old records and new accounts together', async () => {
    const joined = await user('joined@example.org', '2026-12-22');
    const fresh = await user('fresh@example.org', '2026-12-23');
    const later = await user('later@example.org', '2026-12-25');
    const demo = await user('volunteer1.demo@example.org', '2026-12-01');
    const unfinished = await user('unfinished@example.org', '2026-12-01', { detailsCompletedAt: null });
    await old(1, 'ZeroPlastic admin', '2023-05-25');
    await old(5, 'Later', '2024-01-01', { userId: joined.id });
    // Registered first; a project date before someone else's registration doesn't count.
    await old(6, 'First', '2023-06-01');
    await old(7, 'Same time', '2024-01-01');
    await old(8, 'After the export', '2026-12-24');
    await old(9, 'Second account', '2023-01-01', { userId: joined.id, registeredAt: new Date('2025-01-01') });
    await migrate();

    const records = await prisma.oldAppVolunteer.findMany({ orderBy: { id: 'asc' }, select: { id: true, volunteerNumber: true } });
    expect(records.map((r) => [r.id, r.volunteerNumber])).toEqual([[1, null], [5, 2], [6, 1], [7, 3], [8, 6], [9, 4]]);
    expect(await Promise.all([joined, fresh, later, demo, unfinished].map((u) => numberOf(u.id)))).toEqual([2, 5, 7, null, null]);

    // The next Volunteer goes after everyone.
    const next = await user('next@example.org', '2026-12-29');
    await giveNumber(next.id);
    await giveNumber(next.id);
    expect(await numberOf(next.id)).toBe(8);
  });

  it('works on an empty database', async () => {
    await migrate();
    const u = await user('first@example.org');
    await giveNumber(u.id);
    expect(await numberOf(u.id)).toBe(1);
  });

  it('gives one number to one person, also when asked at the same moment, and fills missed ones in order', async () => {
    const a = await user('a@example.org', '2026-12-27');
    const b = await user('b@example.org', '2026-12-26');
    const demo = await user('volunteer2.demo@example.org');
    await Promise.all([giveNumber(a.id), giveNumber(a.id), giveNumber(a.id)]);
    const first = await numberOf(a.id);
    const c = await user('c@example.org', '2026-12-25');
    await giveMissingNumbers();
    const [na, nb, nc] = await Promise.all([a, b, c].map((u) => numberOf(u.id)));
    expect(na).toBe(first);
    expect(nc!).toBeLessThan(nb!);
    expect(await numberOf(demo.id)).toBeNull();
  });

  it('a linked old record brings its older number, and unlinking gives the own number back', async () => {
    const seq = async () => (await prisma.$queryRaw<{ n: number }[]>`SELECT nextval('"volunteer_number_seq"')::int AS n`)[0].n;
    const waiting = await seq();
    await old(20, 'Nimal', '2023-08-01', { volunteerNumber: waiting });
    const u = await user('nimal@example.org');
    await giveNumber(u.id);
    const own = (await numberOf(u.id))!;
    expect(own).toBeGreaterThan(waiting);

    await request(app).post(`/portal/volunteers/${u.id}/old-app/link`).set(admin).send({ oldId: 20, note: 'Known to the club' }).expect(200);
    expect(await numberOf(u.id)).toBe(waiting);
    const shown = formatVolunteerNumber(waiting);
    expect((await request(app).get('/users/me/points').set(auth(u.id)).expect(200)).body.volunteerNumber).toBe(shown);
    for (const url of ['/portal/volunteers', `/portal/clubs/${clubId}/volunteers`]) {
      const found = await request(app).get(url).query({ q: shown }).set(admin).expect(200);
      expect(found.body.items).toEqual([expect.objectContaining({ userId: u.id, volunteerNumber: shown })]);
    }

    await request(app).post(`/portal/volunteers/${u.id}/old-app/unlink`).set(admin).send({ oldId: 20, reason: 'Wrong person' }).expect(200);
    expect(await numberOf(u.id)).toBe(own);
    const list = await request(app).get('/portal/old-app/not-joined').query({ q: shown, projects: 'any' }).set(admin).expect(200);
    expect(list.body.items).toEqual([expect.objectContaining({ id: 20, volunteerNumber: shown })]);
  });

  it('two joined accounts have the earlier number, and undoing the join gives each its own back', async () => {
    const early = await user('early@example.org');
    const late = await user('late@example.org');
    await giveNumber(early.id);
    await giveNumber(late.id);
    const before = await Promise.all([early, late].map((u) => numberOf(u.id)));
    await request(app).post(`/portal/volunteers/${late.id}/join`).set(admin).send({ otherId: early.id, keepId: late.id, note: 'Met them at the club' }).expect(200);
    expect(await Promise.all([early, late].map((u) => numberOf(u.id)))).toEqual([null, before[0]]);
    const { id } = await prisma.accountMerge.findFirstOrThrow();
    await request(app).post(`/portal/volunteers/${late.id}/accounts/${id}/undo`).set(admin).send({ reason: 'Two people' }).expect(204);
    expect(await Promise.all([early, late].map((u) => numberOf(u.id)))).toEqual(before);
  });

  it('linking an old record or joining accounts changes the join date and number everywhere, and the new number stays unused', async () => {
    const seq = async () => (await prisma.$queryRaw<{ n: number }[]>`SELECT nextval('"volunteer_number_seq"')::int AS n`)[0].n;
    const linked = await user('linked@example.org');
    const kept = await user('kept@example.org');
    const other = await user('other@example.org');
    await old(40, 'Linked', '2023-08-01', { volunteerNumber: await seq() });
    await old(41, 'Other', '2023-09-01', { volunteerNumber: await seq() });
    for (const u of [linked, kept, other]) await giveNumber(u.id);
    const own = await Promise.all([linked, kept, other].map((u) => numberOf(u.id)));

    await request(app).post(`/portal/volunteers/${linked.id}/old-app/link`).set(admin).send({ oldId: 40, note: 'Known to the club' }).expect(200);
    await request(app).post(`/portal/volunteers/${other.id}/old-app/link`).set(admin).send({ oldId: 41, note: 'Known to the club' }).expect(200);
    // The new profile is kept; the old record comes with the other one.
    await request(app).post(`/portal/volunteers/${kept.id}/join`).set(admin).send({ otherId: other.id, keepId: kept.id, note: 'Met them at the club' }).expect(200);

    for (const [u, oldId, since] of [[linked, 40, '2023-08-01'], [kept, 41, '2023-09-01']] as const) {
      const { volunteerNumber } = await prisma.oldAppVolunteer.findUniqueOrThrow({ where: { id: oldId } });
      const expected = { volunteerNumber: formatVolunteerNumber(volunteerNumber), volunteerSince: `${since}T00:00:00.000Z` };
      const me = await request(app).get('/users/me/points').set(auth(u.id)).expect(200);
      expect(me.body).toMatchObject(expected);
      for (const url of ['/portal/volunteers', `/portal/clubs/${clubId}/volunteers`]) {
        const list = await request(app).get(url).query({ q: expected.volunteerNumber! }).set(admin).expect(200);
        expect(list.body.items).toEqual([expect.objectContaining({ userId: u.id, ...expected })]);
      }
      expect(await publicProfile(await publicCodeFor(u.id))).toMatchObject({ volunteerNumber: expected.volunteerNumber, volunteerSince: new Date(since) });
    }
    const next = await user('next@example.org');
    await giveNumber(next.id);
    expect(own).not.toContain(await numberOf(next.id));
  });

  it('finishing sign-up gives a number: the waiting one when the old record is recognised', async () => {
    await prisma.appSetting.create({ data: { key: 'OLD_APP_LIVE', value: true } });
    const [{ n }] = await prisma.$queryRaw<{ n: number }[]>`SELECT nextval('"volunteer_number_seq"')::int AS n`;
    await old(30, 'Amaya', '2023-08-01', { email: 'amaya@example.org', mobile: '+94771234567', volunteerNumber: n });
    const finish = async (email: string, name: string, phone: string) => {
      const u = await prisma.user.create({ data: { email, profile: { create: {} } } });
      const res = await request(app).post('/users/me/details').set(auth(u.id)).send({ name, phone, birthday: '1998-04-10' });
      expect(res.status).toBeLessThan(300);
      return res.body.volunteerNumber;
    };
    expect(await finish('amaya@example.org', 'Amaya Perera', '0771234567')).toBe(formatVolunteerNumber(n));
    expect(await finish('kasun@example.org', 'Kasun Silva', '0772223334')).toBe(formatVolunteerNumber(n + 1));
  });
});
