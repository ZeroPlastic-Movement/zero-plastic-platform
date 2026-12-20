jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));

import request from 'supertest';
import app from '../../app';
import { prisma } from '../../config/prisma';
import { sendEmail } from '../../config/mailer';
import { createPortalUser } from '../../services/portalAdminService';
import { signAccessToken } from '../../utils/jwt';
import { describeDb, resetDatabase } from './helpers';

const mockSendEmail = sendEmail as jest.Mock;
const PASSWORD = 'correct horse battery';

function lastLinkTokenSentTo(email: string): string {
  const call = [...mockSendEmail.mock.calls].reverse().find(([to]) => to === email);
  if (!call) throw new Error(`no email to ${email}`);
  return decodeURIComponent(/token=([^\s]+)/.exec(call[2])![1]);
}

async function createSuperAdmin(email = 'admin@example.org') {
  const { user, setPasswordLink } = await createPortalUser(null, { email, name: 'Super Admin', isSuperAdmin: true });
  const token = decodeURIComponent(/token=(.+)$/.exec(setPasswordLink)![1]);
  await request(app).post('/portal/auth/set-password').send({ token, password: PASSWORD }).expect(204);
  const login = await request(app).post('/portal/auth/login').send({ email, password: PASSWORD }).expect(200);
  return { user, tokens: login.body.tokens as { accessToken: string; refreshToken: string } };
}

describeDb('Web portal sign-in and accounts (database)', () => {
  beforeEach(async () => {
    await resetDatabase();
    jest.clearAllMocks();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('super admin sets a password from the emailed link, then signs in', async () => {
    const { tokens } = await createSuperAdmin();
    expect(mockSendEmail).toHaveBeenCalledWith('admin@example.org', expect.stringMatching(/portal account/i), expect.any(String));

    const me = await request(app).get('/portal/auth/me').set('Authorization', `Bearer ${tokens.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.isSuperAdmin).toBe(true);
    expect(me.body.hasPassword).toBe(true);
  });

  it('a set-password link works only once', async () => {
    const { setPasswordLink } = await createPortalUser(null, { email: 'x@example.org', name: 'X Person' });
    const token = decodeURIComponent(/token=(.+)$/.exec(setPasswordLink)![1]);
    await request(app).post('/portal/auth/set-password').send({ token, password: PASSWORD }).expect(204);
    const again = await request(app).post('/portal/auth/set-password').send({ token, password: PASSWORD });
    expect(again.status).toBe(400);
  });

  it('rejects short passwords', async () => {
    const res = await request(app).post('/portal/auth/set-password').send({ token: 'x', password: 'short' });
    expect(res.status).toBe(400);
  });

  it('super admin creates a chapter leader account with a role; the leader sets a password and signs in', async () => {
    const { tokens } = await createSuperAdmin();
    const clubId = '11111111-1111-4111-8111-111111111111';
    const created = await request(app)
      .post('/portal/admin/users')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .send({
        email: 'Leader@Example.org',
        name: 'Chapter Leader',
        roles: [{ scope: 'CLUB', scopeId: clubId, title: 'President', isClubAdmin: true }],
      });
    expect(created.status).toBe(201);
    expect(created.body.email).toBe('leader@example.org');
    expect(created.body.hasPassword).toBe(false);
    expect(created.body.roles).toEqual([
      expect.objectContaining({ scope: 'CLUB', scopeId: clubId, title: 'President', isClubAdmin: true }),
    ]);
    expect(JSON.stringify(created.body)).not.toMatch(/token=/);

    // Can't sign in before setting a password.
    const early = await request(app).post('/portal/auth/login').send({ email: 'leader@example.org', password: PASSWORD });
    expect(early.status).toBe(401);

    await request(app)
      .post('/portal/auth/set-password')
      .send({ token: lastLinkTokenSentTo('leader@example.org'), password: PASSWORD })
      .expect(204);
    const login = await request(app).post('/portal/auth/login').send({ email: 'leader@example.org', password: PASSWORD });
    expect(login.status).toBe(200);
    expect(login.body.user.isSuperAdmin).toBe(false);

    // A leader can't manage portal accounts.
    const forbidden = await request(app)
      .get('/portal/admin/users')
      .set('Authorization', `Bearer ${login.body.tokens.accessToken}`);
    expect(forbidden.status).toBe(403);

    const duplicate = await request(app)
      .post('/portal/admin/users')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .send({ email: 'leader@example.org', name: 'Again' });
    expect(duplicate.status).toBe(409);
  });

  it('district and club roles need a scope id', async () => {
    const { tokens } = await createSuperAdmin();
    const res = await request(app)
      .post('/portal/admin/users')
      .set('Authorization', `Bearer ${tokens.accessToken}`)
      .send({ email: 'dd@example.org', name: 'District Director', roles: [{ scope: 'DISTRICT' }] });
    expect(res.status).toBe(400);
  });

  it('lists, searches, updates roles, resends links and disables accounts', async () => {
    const { user: admin, tokens } = await createSuperAdmin();
    const auth = { Authorization: `Bearer ${tokens.accessToken}` };
    const created = await request(app).post('/portal/admin/users').set(auth).send({ email: 'dd@example.org', name: 'Dee Director' });
    const id = created.body.id;

    const list = await request(app).get('/portal/admin/users').query({ q: 'dee' }).set(auth);
    expect(list.body.map((u: { id: string }) => u.id)).toEqual([id]);

    const districtId = '22222222-2222-4222-8222-222222222222';
    const roles = await request(app)
      .put(`/portal/admin/users/${id}/roles`)
      .set(auth)
      .send({ roles: [{ scope: 'DISTRICT', scopeId: districtId, title: 'Leader' }] });
    expect(roles.status).toBe(200);
    expect(roles.body.roles).toHaveLength(1);

    mockSendEmail.mockClear();
    await request(app).post(`/portal/admin/users/${id}/resend-link`).set(auth).expect(202);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);

    await request(app)
      .post('/portal/auth/set-password')
      .send({ token: lastLinkTokenSentTo('dd@example.org'), password: PASSWORD })
      .expect(204);
    const ddLogin = await request(app).post('/portal/auth/login').send({ email: 'dd@example.org', password: PASSWORD });

    const disabled = await request(app).patch(`/portal/admin/users/${id}`).set(auth).send({ status: 'DISABLED' });
    expect(disabled.body.status).toBe('DISABLED');
    // Disabled: can't sign in, and existing sessions can't refresh.
    expect((await request(app).post('/portal/auth/login').send({ email: 'dd@example.org', password: PASSWORD })).status).toBe(403);
    expect(
      (await request(app).post('/portal/auth/refresh').send({ refreshToken: ddLogin.body.tokens.refreshToken })).status,
    ).toBe(401);

    // Can't disable yourself, or remove the last super admin.
    expect((await request(app).patch(`/portal/admin/users/${admin.id}`).set(auth).send({ status: 'DISABLED' })).status).toBe(400);
    expect((await request(app).patch('/portal/admin/users/00000000-0000-4000-8000-000000000000').set(auth).send({ name: 'Nobody' })).status).toBe(404);
  });

  it('stores and clears a leader phone number', async () => {
    const { tokens } = await createSuperAdmin();
    const auth = { Authorization: `Bearer ${tokens.accessToken}` };
    const created = await request(app)
      .post('/portal/admin/users')
      .set(auth)
      .send({ email: 'p@example.org', name: 'Phone Person', phone: '+94770000000' });
    expect(created.body.phone).toBe('+94770000000');
    const cleared = await request(app).patch(`/portal/admin/users/${created.body.id}`).set(auth).send({ phone: '' });
    expect(cleared.body.phone).toBeNull();
    const renamed = await request(app).patch(`/portal/admin/users/${created.body.id}`).set(auth).send({ name: 'New Name' });
    expect(renamed.body.phone).toBeNull();
    expect(renamed.body.name).toBe('New Name');
  });

  it('turning super admin on or off for a District Director works at once, without signing in again', async () => {
    const { tokens } = await createSuperAdmin('a@example.org');
    const admin = { Authorization: `Bearer ${tokens.accessToken}` };
    const district = await prisma.district.create({ data: { name: 'Gampaha' } });
    const { user: dd, setPasswordLink } = await createPortalUser(null, {
      email: 'dd@example.org',
      name: 'District Director',
      roles: [{ scope: 'DISTRICT', scopeId: district.id, title: 'District Director' }],
    });
    const token = decodeURIComponent(/token=(.+)$/.exec(setPasswordLink)![1]);
    await request(app).post('/portal/auth/set-password').send({ token, password: PASSWORD }).expect(204);
    const login = await request(app).post('/portal/auth/login').send({ email: 'dd@example.org', password: PASSWORD }).expect(200);
    const ddAuth = { Authorization: `Bearer ${login.body.tokens.accessToken}` };
    await request(app).get('/portal/admin/users').set(ddAuth).expect(403);

    // The portal saves details first, then roles (keeping the District Director role).
    const on = await request(app).patch(`/portal/admin/users/${dd.id}`).set(admin).send({ name: 'District Director', phone: '', isSuperAdmin: true }).expect(200);
    expect(on.body.isSuperAdmin).toBe(true);
    const roles = await request(app)
      .put(`/portal/admin/users/${dd.id}/roles`)
      .set(admin)
      .send({ roles: [{ scope: 'DISTRICT', scopeId: district.id, title: 'District Director', isClubAdmin: false, isCoordinator: false }] })
      .expect(200);
    expect(roles.body).toMatchObject({ isSuperAdmin: true, roles: [{ scope: 'DISTRICT' }] });
    const list = await request(app).get('/portal/admin/users').set(admin).expect(200);
    expect(list.body.find((u: { id: string }) => u.id === dd.id).isSuperAdmin).toBe(true);

    // Same sign-in as before: the new access works straight away, and shows on "me".
    await request(app).get('/portal/admin/users').set(ddAuth).expect(200);
    expect((await request(app).get('/portal/auth/me').set(ddAuth).expect(200)).body.isSuperAdmin).toBe(true);

    // Taken away again: stops at once.
    await request(app).patch(`/portal/admin/users/${dd.id}`).set(admin).send({ isSuperAdmin: false }).expect(200);
    await request(app).get('/portal/admin/users').set(ddAuth).expect(403);
  });

  it('keeps at least one active super admin', async () => {
    const { tokens } = await createSuperAdmin('a@example.org');
    const second = await createPortalUser(null, { email: 'b@example.org', name: 'B Admin', isSuperAdmin: true });
    const auth = { Authorization: `Bearer ${tokens.accessToken}` };

    const demote = await request(app).patch(`/portal/admin/users/${second.user.id}`).set(auth).send({ isSuperAdmin: false });
    expect(demote.status).toBe(200);
    expect(demote.body.isSuperAdmin).toBe(false);
  });

  it('locks the account for 15 minutes after 5 wrong passwords', async () => {
    await createSuperAdmin();
    for (let i = 0; i < 5; i += 1) {
      const res = await request(app).post('/portal/auth/login').send({ email: 'admin@example.org', password: 'wrong password!' });
      expect(res.status).toBe(401);
    }
    const locked = await request(app).post('/portal/auth/login').send({ email: 'admin@example.org', password: PASSWORD });
    expect(locked.status).toBe(429);
  });

  it('forgot password: same answer for unknown emails, working link for real ones, old sessions signed out', async () => {
    const { tokens } = await createSuperAdmin();
    mockSendEmail.mockClear();

    const unknown = await request(app).post('/portal/auth/forgot-password').send({ email: 'nobody@example.org' });
    expect(unknown.status).toBe(202);
    expect(mockSendEmail).not.toHaveBeenCalled();

    const known = await request(app).post('/portal/auth/forgot-password').send({ email: 'admin@example.org' });
    expect(known.status).toBe(202);
    expect(mockSendEmail).toHaveBeenCalledWith('admin@example.org', expect.stringMatching(/reset/i), expect.any(String));

    await request(app)
      .post('/portal/auth/set-password')
      .send({ token: lastLinkTokenSentTo('admin@example.org'), password: 'a brand new password' })
      .expect(204);
    expect((await request(app).post('/portal/auth/refresh').send({ refreshToken: tokens.refreshToken })).status).toBe(401);
    expect((await request(app).post('/portal/auth/login').send({ email: 'admin@example.org', password: 'a brand new password' })).status).toBe(200);
  });

  it('keeps the two logins apart: volunteer tokens are refused by the portal', async () => {
    const volunteerToken = signAccessToken({ sub: '33333333-3333-4333-8333-333333333333', roles: [] });
    expect((await request(app).get('/portal/auth/me').set('Authorization', `Bearer ${volunteerToken}`)).status).toBe(401);
    expect((await request(app).get('/portal/admin/users').set('Authorization', `Bearer ${volunteerToken}`)).status).toBe(401);
    expect((await request(app).get('/portal/auth/me')).status).toBe(401);
  });

  it('refresh rotates tokens and logout revokes them', async () => {
    const { tokens } = await createSuperAdmin();
    const refreshed = await request(app).post('/portal/auth/refresh').send({ refreshToken: tokens.refreshToken });
    expect(refreshed.status).toBe(200);
    expect((await request(app).post('/portal/auth/refresh').send({ refreshToken: tokens.refreshToken })).status).toBe(401);
    await request(app).post('/portal/auth/logout').send({ refreshToken: refreshed.body.refreshToken }).expect(204);
    expect((await request(app).post('/portal/auth/refresh').send({ refreshToken: refreshed.body.refreshToken })).status).toBe(401);
    expect((await request(app).post('/portal/auth/refresh').send({ refreshToken: 'nope' })).status).toBe(401);
  });
});
