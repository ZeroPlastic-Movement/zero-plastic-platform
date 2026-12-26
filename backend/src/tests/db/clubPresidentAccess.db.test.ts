jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { sendEmail } from '../../config/mailer';
import { CLUB_EMAILS, setUpClubPresidentAccess } from '../../services/clubPresidentAccess';
import { describeDb, resetDatabase } from './helpers';

const sent = sendEmail as jest.Mock;
const PERA = 'pera@zeroplastic.lk';

describeDb('Club email addresses with President access (database)', () => {
  let districtId: string;
  const pera = () => prisma.club.findFirstOrThrow({ where: { university: 'University of Peradeniya' } });

  beforeEach(async () => {
    await resetDatabase();
    sent.mockReset().mockResolvedValue(undefined);
    districtId = (await prisma.district.create({ data: { name: 'Kandy' } })).id;
    await prisma.club.createMany({
      data: CLUB_EMAILS.map(({ university }) => ({ districtId, type: 'UNIVERSITY' as const, name: `${university} Club`, university })),
    });
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('sets the contact email, makes a President account for that club only and emails each address once', async () => {
    const results = await setUpClubPresidentAccess();
    expect(Object.keys(results)).toHaveLength(17);
    expect(Object.values(results).every((r) => r.status === 'SENT')).toBe(true);
    expect(sent.mock.calls.map((c) => c[0]).sort()).toEqual(CLUB_EMAILS.map((c) => c.email).sort());

    const club = await pera();
    expect(club.contactEmail).toBe(PERA);
    const link = /set-password\?token=(\S+)/.exec(sent.mock.calls.find((c) => c[0] === PERA)![2])![1];
    await request(app).post('/portal/auth/set-password').send({ token: decodeURIComponent(link), password: 'Clean-Beach-2027' }).expect(204);
    const login = await request(app).post('/portal/auth/login').send({ email: PERA, password: 'Clean-Beach-2027' }).expect(200);
    expect(login.body.user.roles).toEqual([expect.objectContaining({ scope: 'CLUB', scopeId: club.id, title: 'President', isClubAdmin: true, isCoordinator: false })]);
    expect(login.body.user.managedClubIds).toEqual([]);
    expect(await prisma.auditLog.count({ where: { clubId: club.id, action: 'SYSTEM club-president-access' } })).toBe(1);

    // A later start changes nothing, also when the portal changed something meanwhile.
    await prisma.club.update({ where: { id: club.id }, data: { contactEmail: 'new@example.org' } });
    sent.mockClear();
    await setUpClubPresidentAccess();
    expect(sent).not.toHaveBeenCalled();
    expect((await pera()).contactEmail).toBe('new@example.org');
  });

  it('keeps an earlier President and an existing account, and reports both', async () => {
    const club = await pera();
    await prisma.club.update({ where: { id: club.id }, data: { contactEmail: 'old@example.org' } });
    await prisma.portalUser.create({
      data: { email: 'president@example.org', name: 'P', roles: { create: [{ scope: 'CLUB', scopeId: club.id, title: 'President', isClubAdmin: true }] } },
    });
    await prisma.portalUser.create({ data: { email: 'uoc@zeroplastic.lk', name: 'Someone' } });

    const results = await setUpClubPresidentAccess();
    expect(results[PERA]).toMatchObject({ status: 'SENT', otherPresidents: 1, previousContact: 'old@example.org' });
    expect(await prisma.portalRole.count({ where: { scopeId: club.id, isClubAdmin: true } })).toBe(2);
    expect(results['uoc@zeroplastic.lk'].status).toBe('EMAIL_IN_USE');
    expect(await prisma.portalRole.count({ where: { portalUser: { email: 'uoc@zeroplastic.lk' } } })).toBe(0);
    expect(sent).toHaveBeenCalledTimes(16);
  });

  it('tries a failed email again at the next start, without a second account', async () => {
    sent.mockRejectedValueOnce(new Error('SMTP down'));
    const first = await setUpClubPresidentAccess();
    expect(Object.values(first).filter((r) => r.status === 'EMAIL_FAILED')).toHaveLength(1);
    sent.mockClear();
    const second = await setUpClubPresidentAccess();
    expect(Object.values(second).every((r) => r.status === 'SENT')).toBe(true);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(await prisma.portalUser.count()).toBe(17);
  });
});
