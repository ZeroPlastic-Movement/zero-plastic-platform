jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { sendEmail } from '../../config/mailer';
import { signAccessToken, signPortalAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';
import { cleanDomains, emailOnDomains } from '../../services/studentVerificationService';

type Auth = Record<string, string>;
const sent = sendEmail as jest.Mock;

function lastCode(): string {
  const subject = sent.mock.calls[sent.mock.calls.length - 1][1] as string;
  return subject.slice(0, 6);
}

describe('university email domain rules', () => {
  it('matches the domain and its subdomains only', () => {
    expect(emailOnDomains('a@pdn.ac.lk', ['pdn.ac.lk'])).toBe(true);
    expect(emailOnDomains('a@eng.PDN.ac.lk', ['pdn.ac.lk'])).toBe(true);
    expect(emailOnDomains('a@notpdn.ac.lk', ['pdn.ac.lk'])).toBe(false);
    expect(emailOnDomains('a@pdn.ac.lk.evil.com', ['pdn.ac.lk'])).toBe(false);
    expect(emailOnDomains('a@gmail.com', ['pdn.ac.lk'])).toBe(false);
  });
  it('cleans typed domains and refuses public mail', () => {
    expect(cleanDomains([' @PDN.ac.lk ', 'pdn.ac.lk', 'eng.pdn.ac.lk'])).toEqual(['pdn.ac.lk', 'eng.pdn.ac.lk']);
    expect(() => cleanDomains(['gmail.com'])).toThrow(/public/);
    expect(() => cleanDomains(['not a domain'])).toThrow(/not an email domain/);
  });
});

describeDb('Verified student profiles (database)', () => {
  let uni: { id: string };
  let district: { id: string };
  let leader: Auth;
  let dd: Auth;

  beforeEach(async () => {
    await resetDatabase();
    sent.mockClear();
    const d = await prisma.district.create({ data: { name: 'Kandy' } });
    uni = await prisma.club.create({
      data: { districtId: d.id, type: 'UNIVERSITY', name: 'Peradeniya Club', university: 'University of Peradeniya', emailDomains: ['pdn.ac.lk'] },
    });
    district = await prisma.club.create({ data: { districtId: d.id, type: 'DISTRICT', name: 'Kandy District Club' } });
    const l = await prisma.portalUser.create({ data: { email: 'lead@example.org', name: 'Lead', roles: { create: [{ scope: 'CLUB', scopeId: uni.id }] } } });
    const p = await prisma.portalUser.create({ data: { email: 'dd@example.org', name: 'DD', roles: { create: [{ scope: 'DISTRICT', scopeId: d.id }] } } });
    leader = { Authorization: `Bearer ${signPortalAccessToken({ sub: l.id, superAdmin: false })}` };
    dd = { Authorization: `Bearer ${signPortalAccessToken({ sub: p.id, superAdmin: false })}` };
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function student(email: string, clubId = uni.id) {
    const u = await prisma.user.create({ data: { email, detailsCompletedAt: new Date(), profile: { create: { name: 'Nimal Perera', volunteerType: 'UNIVERSITY_STUDENT' } } } });
    const auth = { Authorization: `Bearer ${signAccessToken({ sub: u.id, roles: [] })}` };
    const joined = await request(app).post(`/clubs/${clubId}/join`).set(auth).send({ faculty: 'Engineering', studyYear: 2 }).expect(201);
    return { id: u.id, auth, membershipId: joined.body.membershipId as string };
  }

  it('university email code verifies at once; the domain must match; one email per Volunteer', async () => {
    const s = await student('s@example.org');
    let state = (await request(app).get('/clubs/me/student-verification').set(s.auth).expect(200)).body;
    expect(state).toMatchObject({ required: true, status: 'NOT_VERIFIED', emailDomains: ['pdn.ac.lk'], university: 'University of Peradeniya' });

    const wrong = await request(app).post('/clubs/me/student-verification/email').set(s.auth).send({ email: 's@gmail.com' });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error?.message ?? wrong.body.message).toMatch(/@pdn\.ac\.lk/);

    await request(app).post('/clubs/me/student-verification/email').set(s.auth).send({ email: 'E19001@eng.pdn.ac.lk' }).expect(200);
    expect(sent.mock.calls[0][0]).toBe('e19001@eng.pdn.ac.lk');
    // Too soon for another code.
    expect((await request(app).post('/clubs/me/student-verification/email').set(s.auth).send({ email: 'e19001@eng.pdn.ac.lk' })).status).toBe(429);
    expect((await request(app).post('/clubs/me/student-verification/email/confirm').set(s.auth).send({ code: lastCode() === '000000' ? '111111' : '000000' })).status).toBe(400);
    state = (await request(app).post('/clubs/me/student-verification/email/confirm').set(s.auth).send({ code: lastCode() }).expect(200)).body;
    expect(state).toMatchObject({ required: false, status: 'VERIFIED', method: 'UNIVERSITY_EMAIL', universityEmail: 'e19001@eng.pdn.ac.lk' });
    expect((await request(app).post('/clubs/me/student-verification/email').set(s.auth).send({ email: 'x@pdn.ac.lk' })).status).toBe(409);

    // Another Volunteer can't reuse the same university email.
    const t = await student('t@example.org');
    expect((await request(app).post('/clubs/me/student-verification/email').set(t.auth).send({ email: 'e19001@eng.pdn.ac.lk' })).status).toBe(409);

    // Portal shows the badge.
    const list = await request(app).get(`/portal/clubs/${uni.id}/volunteers`).query({ verify: 'VERIFIED' }).set(leader).expect(200);
    expect(list.body.items.map((i: { membershipId: string }) => i.membershipId)).toEqual([s.membershipId]);
  });

  it('student ID goes to leaders, who verify or send it back with a reason', async () => {
    const s = await student('s@example.org');
    await request(app).post('/clubs/me/student-verification/student-id').set(s.auth).send({ studentId: 'e/19/001' }).expect(200);
    expect(await prisma.notification.count({ where: { type: 'STUDENT_ID_WAITING' } })).toBe(1);

    const waiting = await request(app).get(`/portal/clubs/${uni.id}/volunteers`).query({ verify: 'WAITING' }).set(leader).expect(200);
    expect(waiting.body).toMatchObject({ studentIdsWaiting: 1, items: [{ studentId: 'E/19/001', verifyStatus: 'WAITING' }] });

    const member = `/portal/clubs/${uni.id}/volunteers/${s.membershipId}`;
    expect((await request(app).post(`${member}/reject-student-id`).set(leader).send({})).status).toBe(400);
    await request(app).post(`${member}/reject-student-id`).set(leader).send({ reason: 'No such ID in our list' }).expect(204);
    let state = (await request(app).get('/clubs/me/student-verification').set(s.auth)).body;
    expect(state).toMatchObject({ status: 'REJECTED', reason: 'No such ID in our list', required: true });

    await request(app).post('/clubs/me/student-verification/student-id').set(s.auth).send({ studentId: 'E/19/010' }).expect(200);
    expect((await request(app).post(`${member}/verify-student`).set(leader).send({})).status).toBe(400);
    await request(app).post(`${member}/verify-student`).set(leader).send({ note: 'Checked photo and student card' }).expect(204);
    expect((await request(app).post(`${member}/verify-student`).set(leader).send({ note: 'again' })).status).toBe(409);
    state = (await request(app).get('/clubs/me/student-verification').set(s.auth)).body;
    expect(state).toMatchObject({ status: 'VERIFIED', method: 'STUDENT_ID', studentId: 'E/19/010', required: false });

    const view = await request(app).get(member).set(leader).expect(200);
    expect(view.body).toMatchObject({ verifyStatus: 'VERIFIED', verifyReason: 'Checked photo and student card' });

    // Leaders can take it back with a reason.
    await request(app).post(`${member}/unverify-student`).set(leader).send({ reason: 'Wrong person' }).expect(204);
    expect((await request(app).get('/clubs/me/student-verification').set(s.auth)).body.required).toBe(true);
  });

  it('the verified tick follows the student check, never the sign-in email', async () => {
    const s = await student('s@example.org');
    const d = await student('d@example.org', district.id);
    const member = `/portal/clubs/${uni.id}/volunteers/${s.membershipId}`;
    const tick = async (auth: Auth) => (await request(app).get('/users/me').set(auth).expect(200)).body.verified;
    const rows = async () =>
      Object.fromEntries((await request(app).get('/portal/volunteers').set(dd).expect(200)).body.items.map((i: { userId: string; verified: boolean }) => [i.userId, i.verified]));
    expect(await tick(s.auth)).toBe(false);

    await request(app).post(`${member}/verify-student`).set(leader).send({ note: 'Checked student card' }).expect(204);
    expect(await tick(s.auth)).toBe(true);
    expect(await tick(d.auth)).toBe(false);
    expect(await rows()).toEqual({ [s.id]: true, [d.id]: false });
    const list = await request(app).get(`/portal/clubs/${uni.id}/volunteers`).set(leader).expect(200);
    expect(list.body.items[0].verified).toBe(true);
    const { code } = (await request(app).get('/users/me/public-profile').set(s.auth).expect(200)).body;
    expect((await request(app).get(`/public/volunteers/${code}`).expect(200)).body.verified).toBe(true);

    // Taken back, or no longer in the university club: no tick.
    await request(app).post(`${member}/unverify-student`).set(leader).send({ reason: 'Wrong person' }).expect(204);
    expect(await tick(s.auth)).toBe(false);
    await prisma.clubMembership.update({ where: { id: s.membershipId }, data: { verifyStatus: 'VERIFIED', status: 'REMOVED' } });
    expect(await tick(s.auth)).toBe(false);
    expect((await request(app).get(`/public/volunteers/${code}`).expect(200)).body.verified).toBe(false);
  });

  it('leaders can mark any Volunteer verified with a comment, without a student ID', async () => {
    const s = await student('s@example.org');
    await request(app).post(`/portal/clubs/${uni.id}/volunteers/${s.membershipId}/verify-student`).set(leader).send({ note: 'Known to the Exco, profile photo matches' }).expect(204);
    expect((await request(app).get('/clubs/me/student-verification').set(s.auth)).body).toMatchObject({ status: 'VERIFIED', required: false });
    expect((await request(app).get('/users/me/letters').set(s.auth)).body.needsStudentVerification).toBe(false);
  });

  it('certificate and letters need a verified profile in a university chapter; district clubs never need it', async () => {
    const s = await student('s@example.org');
    const cert = await request(app).get('/users/me/certificate').set(s.auth);
    expect(cert.status).toBe(403);
    expect(cert.body.error?.code ?? cert.body.code).toBe('STUDENT_NOT_VERIFIED');
    const letter = await request(app).post('/users/me/letters').set(s.auth).send({ purpose: 'a scholarship' });
    expect(letter.status).toBe(403);
    expect(letter.body.error?.code ?? letter.body.code).toBe('STUDENT_NOT_VERIFIED');
    expect((await request(app).get('/users/me/letters').set(s.auth)).body.needsStudentVerification).toBe(true);
    expect((await request(app).get('/users/me/points').set(s.auth)).body.certificate.needsStudentVerification).toBe(true);

    const d = await student('d@example.org', district.id);
    expect((await request(app).get('/clubs/me/student-verification').set(d.auth)).body).toEqual({ required: false, status: 'NOT_NEEDED' });
    expect((await request(app).post('/clubs/me/student-verification/student-id').set(d.auth).send({ studentId: '123' })).status).toBe(400);
    expect((await request(app).get('/users/me/letters').set(d.auth)).body.needsStudentVerification).toBe(false);
  });

  it('only the District Director and above set the university email domains', async () => {
    expect((await request(app).patch(`/portal/clubs/${uni.id}`).set(leader).send({ emailDomains: ['pdn.ac.lk'] })).status).toBe(403);
    expect((await request(app).patch(`/portal/clubs/${uni.id}`).set(dd).send({ emailDomains: ['gmail.com'] })).status).toBe(400);
    const ok = await request(app).patch(`/portal/clubs/${uni.id}`).set(dd).send({ emailDomains: ['@PDN.ac.lk', 'sci.pdn.ac.lk'] }).expect(200);
    expect(ok.body.emailDomains).toEqual(['pdn.ac.lk', 'sci.pdn.ac.lk']);
  });
});
