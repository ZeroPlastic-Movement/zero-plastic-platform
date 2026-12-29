jest.mock('../../config/mailer', () => ({ sendEmail: jest.fn(async () => undefined) }));
jest.mock('../../services/identityProviders', () => ({
  verifyGoogleIdToken: jest.fn(),
  verifyAppleIdentityToken: jest.fn(),
}));

import request from 'supertest';
import app from '../../app';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { sendEmail } from '../../config/mailer';
import { verifyAppleIdentityToken, verifyGoogleIdToken } from '../../services/identityProviders';
import { publicProfile } from '../../services/publicProfileService';
import { UnauthorizedError } from '../../utils/errors';
import { describeDb, resetDatabase } from './helpers';

const mockSendEmail = sendEmail as jest.Mock;
const mockGoogle = verifyGoogleIdToken as jest.Mock;
const mockApple = verifyAppleIdentityToken as jest.Mock;

function lastCodeSentTo(email: string): string {
  const call = [...mockSendEmail.mock.calls].reverse().find(([to]) => to === email);
  if (!call) throw new Error(`no email to ${email}`);
  return /(\d{6})/.exec(call[1])![1];
}

/** Lets the "wait 60 seconds" rule pass by ageing earlier codes. */
async function ageCodes(email: string): Promise<void> {
  await prisma.emailCode.updateMany({ where: { email }, data: { createdAt: new Date(Date.now() - 61_000) } });
}

describeDb('Volunteer sign-in (database)', () => {
  beforeEach(async () => {
    await resetDatabase();
    jest.clearAllMocks();
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe('app store review account', () => {
    const email = 'store.review@example.org';
    const verify = (code: string, as = email) => request(app).post('/auth/email/verify').send({ email: as, code });
    beforeEach(() => {
      env.reviewAccount = { email, code: '482913' };
    });
    afterEach(() => {
      env.reviewAccount = { email: '', code: '' };
    });

    it('signs in with the fixed code, more than once, and sends no email', async () => {
      const sent = await request(app).post('/auth/email/request-code').send({ email });
      expect(sent.status).toBe(202);
      expect(mockSendEmail).not.toHaveBeenCalled();
      const first = await verify('482913');
      expect(first.status).toBe(200);
      const again = await verify('482913', 'Store.Review@Example.org');
      expect(again.status).toBe(200);
      expect(again.body.user.id).toBe(first.body.user.id);
    });

    it('never opens another account with the fixed code', async () => {
      await request(app).post('/auth/email/request-code').send({ email: 'v@example.org' });
      const code = lastCodeSentTo('v@example.org');
      if (code !== '482913') expect((await verify('482913', 'v@example.org')).status).toBe(400);
    });

    it('stops after 10 wrong tries in an hour, even with the right code', async () => {
      for (let i = 0; i < 10; i += 1) expect((await verify('000000')).status).toBe(400);
      expect((await verify('482913')).status).toBe(429);
    });

    it('does not delete the account from the web page with the fixed code', async () => {
      await verify('482913');
      const del = await request(app).post('/auth/email/delete-account').send({ email, code: '482913' });
      expect(del.status).toBe(400);
      expect(await prisma.user.count({ where: { email, deletedAt: null } })).toBe(1);
    });

    it('is refused for a portal user and off when the code is missing or not 6 digits', async () => {
      await prisma.portalUser.create({ data: { email, name: 'Leader' } });
      expect((await verify('482913')).status).toBe(400);
      await prisma.portalUser.deleteMany({ where: { email } });
      env.reviewAccount = { email, code: '' };
      expect((await verify('482913')).status).toBe(400);
      await request(app).post('/auth/email/request-code').send({ email });
      expect(mockSendEmail).toHaveBeenCalledTimes(1);
    });
  });

  describe('email code', () => {
    it('counts tries that are sent at the same moment', async () => {
      const email = 'burst@example.org';
      await request(app).post('/auth/email/request-code').send({ email });
      const right = lastCodeSentTo(email);
      const wrong = right === '000000' ? '111111' : '000000';
      const tries = await Promise.all(Array.from({ length: 20 }, () => request(app).post('/auth/email/verify').send({ email, code: wrong })));
      expect(tries.filter((r) => r.status === 400)).toHaveLength(5);
      expect(tries.filter((r) => r.status === 429)).toHaveLength(15);
      expect((await request(app).post('/auth/email/verify').send({ email, code: right })).status).toBe(429);
    });

    it('lets one of two sign-ins with the same code through', async () => {
      const email = 'twice@example.org';
      await request(app).post('/auth/email/request-code').send({ email });
      const code = lastCodeSentTo(email);
      const both = await Promise.all([1, 2].map(() => request(app).post('/auth/email/verify').send({ email, code })));
      expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
    });

    it('signs up a new volunteer, then signs them back in to the same account', async () => {
      const email = 'New.Volunteer@Example.org';
      const sent = await request(app).post('/auth/email/request-code').send({ email });
      expect(sent.status).toBe(202);
      expect(sent.body.resendAfterSeconds).toBe(60);

      const code = lastCodeSentTo('new.volunteer@example.org');
      const first = await request(app).post('/auth/email/verify').send({ email, code });
      expect(first.status).toBe(200);
      expect(first.body.isNewUser).toBe(true);
      expect(first.body.needsDetails).toBe(true);
      expect(first.body.user.email).toBe('new.volunteer@example.org');
      expect(first.body.tokens.accessToken).toBeTruthy();

      // Code is single-use.
      const reuse = await request(app).post('/auth/email/verify').send({ email, code });
      expect(reuse.status).toBe(400);

      await ageCodes('new.volunteer@example.org');
      await request(app).post('/auth/email/request-code').send({ email: 'new.volunteer@example.org' });
      const again = await request(app)
        .post('/auth/email/verify')
        .send({ email, code: lastCodeSentTo('new.volunteer@example.org') });
      expect(again.status).toBe(200);
      expect(again.body.isNewUser).toBe(false);
      expect(again.body.user.id).toBe(first.body.user.id);
    });

    it('lets a Volunteer delete their own account; the same email then starts a new account', async () => {
      const email = 'leaving@example.org';
      await request(app).post('/auth/email/request-code').send({ email });
      const first = await request(app).post('/auth/email/verify').send({ email, code: lastCodeSentTo(email) });
      const token = first.body.tokens.accessToken;

      const del = await request(app).delete('/users/me').set('Authorization', `Bearer ${token}`);
      expect(del.status).toBe(204);
      const gone = await prisma.user.findUniqueOrThrow({ where: { id: first.body.user.id }, include: { profile: true } });
      expect(gone.deletedAt).not.toBeNull();
      expect(gone.email).toBeNull();
      expect(gone.profile?.name).toBe('Deleted Volunteer');
      expect(await prisma.refreshToken.count({ where: { userId: gone.id } })).toBe(0);

      // The old refresh token no longer works.
      const refresh = await request(app).post('/auth/refresh').send({ refreshToken: first.body.tokens.refreshToken });
      expect(refresh.status).toBe(401);

      await ageCodes(email);
      await request(app).post('/auth/email/request-code').send({ email });
      const again = await request(app).post('/auth/email/verify').send({ email, code: lastCodeSentTo(email) });
      expect(again.status).toBe(200);
      expect(again.body.isNewUser).toBe(true);
      expect(again.body.user.id).not.toBe(first.body.user.id);
    });

    it('rejects a wrong code and locks the code after 5 wrong tries', async () => {
      const email = 'v@example.org';
      await request(app).post('/auth/email/request-code').send({ email });
      const right = lastCodeSentTo(email);
      const wrong = right === '000000' ? '111111' : '000000';

      for (let i = 0; i < 5; i += 1) {
        const res = await request(app).post('/auth/email/verify').send({ email, code: wrong });
        expect(res.status).toBe(400);
      }
      const locked = await request(app).post('/auth/email/verify').send({ email, code: right });
      expect(locked.status).toBe(429);
    });

    it('rejects an expired code', async () => {
      const email = 'v@example.org';
      await request(app).post('/auth/email/request-code').send({ email });
      await prisma.emailCode.updateMany({ where: { email }, data: { expiresAt: new Date(Date.now() - 1000) } });
      const res = await request(app).post('/auth/email/verify').send({ email, code: lastCodeSentTo(email) });
      expect(res.status).toBe(400);
      expect(res.body.message ?? JSON.stringify(res.body)).toMatch(/expired/i);
    });

    it('makes people wait 60 seconds before a new code, and caps 5 codes an hour', async () => {
      const email = 'v@example.org';
      await request(app).post('/auth/email/request-code').send({ email });
      const tooSoon = await request(app).post('/auth/email/request-code').send({ email });
      expect(tooSoon.status).toBe(429);

      for (let i = 0; i < 4; i += 1) {
        await ageCodes(email);
        const ok = await request(app).post('/auth/email/request-code').send({ email });
        expect(ok.status).toBe(202);
      }
      await ageCodes(email);
      const capped = await request(app).post('/auth/email/request-code').send({ email });
      expect(capped.status).toBe(429);
    });

    it('only the newest code works', async () => {
      const email = 'v@example.org';
      await request(app).post('/auth/email/request-code').send({ email });
      const oldCode = lastCodeSentTo(email);
      await ageCodes(email);
      await request(app).post('/auth/email/request-code').send({ email });
      const newCode = lastCodeSentTo(email);
      if (oldCode !== newCode) {
        const old = await request(app).post('/auth/email/verify').send({ email, code: oldCode });
        expect(old.status).toBe(400);
      }
      const ok = await request(app).post('/auth/email/verify').send({ email, code: newCode });
      expect(ok.status).toBe(200);
    });

    it('validates input', async () => {
      expect((await request(app).post('/auth/email/request-code').send({ email: 'nope' })).status).toBe(400);
      expect(
        (await request(app).post('/auth/email/verify').send({ email: 'a@b.org', code: '12ab56' })).status,
      ).toBe(400);
    });
  });

  describe('Google and Apple', () => {
    it('links Google to an existing email account with the same verified email', async () => {
      const email = 'same@example.org';
      await request(app).post('/auth/email/request-code').send({ email });
      const viaEmail = await request(app).post('/auth/email/verify').send({ email, code: lastCodeSentTo(email) });

      mockGoogle.mockResolvedValue({ providerUserId: 'g-123', email, emailVerified: true, name: 'Same Person' });
      const viaGoogle = await request(app).post('/auth/google').send({ idToken: 'token' });
      expect(viaGoogle.status).toBe(200);
      expect(viaGoogle.body.isNewUser).toBe(false);
      expect(viaGoogle.body.user.id).toBe(viaEmail.body.user.id);
      expect(await prisma.authIdentity.count({ where: { userId: viaEmail.body.user.id } })).toBe(2);
    });

    it('does not link on an unverified email and creates a separate account', async () => {
      const email = 'same@example.org';
      await request(app).post('/auth/email/request-code').send({ email });
      const viaEmail = await request(app).post('/auth/email/verify').send({ email, code: lastCodeSentTo(email) });

      mockGoogle.mockResolvedValue({ providerUserId: 'g-999', email, emailVerified: false, name: null });
      const viaGoogle = await request(app).post('/auth/google').send({ idToken: 'token' });
      expect(viaGoogle.body.isNewUser).toBe(true);
      expect(viaGoogle.body.user.id).not.toBe(viaEmail.body.user.id);
      expect(viaGoogle.body.user.email).toBeNull();
    });

    it('creates an Apple account using the name the app passes on first sign-in', async () => {
      mockApple.mockResolvedValue({
        providerUserId: 'apple-1',
        email: 'relay@privaterelay.appleid.com',
        emailVerified: true,
        name: null,
      });
      const res = await request(app).post('/auth/apple').send({ identityToken: 't', name: 'Kasun Silva' });
      expect(res.status).toBe(200);
      expect(res.body.isNewUser).toBe(true);
      const profile = await prisma.profile.findUnique({ where: { userId: res.body.user.id } });
      expect(profile?.name).toBe('Kasun Silva');

      const again = await request(app).post('/auth/apple').send({ identityToken: 't' });
      expect(again.body.user.id).toBe(res.body.user.id);
      expect(again.body.isNewUser).toBe(false);
    });

    describe("Apple's hidden email", () => {
      const relay = 'abc123@privaterelay.appleid.com';
      const mine = 'kasun@example.org';
      async function appleUser() {
        mockApple.mockResolvedValue({ providerUserId: 'apple-1', email: relay, emailVerified: true, name: null });
        const res = await request(app).post('/auth/apple').send({ identityToken: 't' });
        return { id: res.body.user.id as string, auth: { Authorization: `Bearer ${res.body.tokens.accessToken}` } };
      }
      const ask = (auth: Record<string, string>, email: string) => request(app).post('/users/me/email/request-code').set(auth).send({ email });
      const verify = (auth: Record<string, string>, email: string, code: string) => request(app).post('/users/me/email/verify').set(auth).send({ email, code });

      it('saves the normal email after its code, and every sign-in opens the same account', async () => {
        const { id, auth } = await appleUser();
        expect((await request(app).get('/users/me').set(auth)).body.needsEmail).toBe(true);
        expect((await ask(auth, 'Kasun@Example.org')).status).toBe(202);
        const code = lastCodeSentTo(mine);
        expect((await verify(auth, mine, code === '000000' ? '111111' : '000000')).status).toBe(400);
        expect((await prisma.user.findUniqueOrThrow({ where: { id } })).email).toBe(relay);

        const done = await verify(auth, mine, code);
        expect(done.status).toBe(200);
        expect(done.body).toMatchObject({ email: mine, needsEmail: false });
        expect((await request(app).post('/auth/apple').send({ identityToken: 't' })).body.user).toMatchObject({ id, email: mine });
        mockGoogle.mockResolvedValue({ providerUserId: 'g-1', email: mine, emailVerified: true, name: null });
        expect((await request(app).post('/auth/google').send({ idToken: 't' })).body.user.id).toBe(id);
        // A normal email can't be swapped this way.
        expect((await ask(auth, 'other@example.org')).status).toBe(409);
      });

      it("refuses another account's email without changing either, and says so only after the code", async () => {
        const owner = await prisma.user.create({ data: { email: mine } });
        const { id, auth } = await appleUser();
        expect((await ask(auth, mine)).status).toBe(202);
        const res = await verify(auth, mine, lastCodeSentTo(mine));
        expect(res.status).toBe(409);
        expect((await prisma.user.findUniqueOrThrow({ where: { id } })).email).toBe(relay);
        expect((await prisma.user.findUniqueOrThrow({ where: { id: owner.id } })).email).toBe(mine);
      });

      it("doesn't ask when a joined account already has a normal email", async () => {
        const { id, auth } = await appleUser();
        await prisma.user.create({ data: { email: mine, mergedIntoId: id } });
        expect((await request(app).get('/users/me').set(auth)).body.needsEmail).toBe(false);
        expect((await ask(auth, mine)).status).toBe(409);
      });

      it('needs a sign-in and refuses another hidden address', async () => {
        const { auth } = await appleUser();
        expect((await ask({}, mine)).status).toBe(401);
        expect((await ask(auth, 'zzz@privaterelay.appleid.com')).status).toBe(400);
        expect(mockSendEmail).not.toHaveBeenCalled();
      });

      it('links the old app record, and keeps the email off the public page', async () => {
        await prisma.appSetting.create({ data: { key: 'OLD_APP_LIVE', value: true } });
        await prisma.oldAppVolunteer.create({ data: { id: 7, firstName: 'Kasun', lastName: 'Silva', email: mine } });
        const { id, auth } = await appleUser();
        await prisma.user.update({ where: { id }, data: { detailsCompletedAt: new Date() } });
        await prisma.profile.update({ where: { userId: id }, data: { name: 'Kasun Silva' } });
        await ask(auth, mine);
        expect((await verify(auth, mine, lastCodeSentTo(mine))).status).toBe(200);
        expect((await prisma.oldAppVolunteer.findUniqueOrThrow({ where: { id: 7 } })).userId).toBe(id);
        const code = (await request(app).get('/users/me/public-profile').set(auth)).body.code;
        expect((await publicProfile(code)).email).toBeNull();
      });
    });

    it('returns 401 when the provider token is not valid', async () => {
      mockGoogle.mockRejectedValue(new UnauthorizedError('Google sign-in could not be verified'));
      const res = await request(app).post('/auth/google').send({ idToken: 'bad' });
      expect(res.status).toBe(401);
    });

    it('blocks banned and deleted accounts, but lets suspended volunteers in (view only)', async () => {
      mockGoogle.mockResolvedValue({ providerUserId: 'g-1', email: 'b@example.org', emailVerified: true, name: null });
      const first = await request(app).post('/auth/google').send({ idToken: 't' });
      const id = first.body.user.id;

      await prisma.user.update({ where: { id }, data: { status: 'SUSPENDED' } });
      const suspended = await request(app).post('/auth/google').send({ idToken: 't' });
      expect(suspended.status).toBe(200);
      expect(suspended.body.user.status).toBe('SUSPENDED');

      await prisma.user.update({ where: { id }, data: { status: 'BANNED' } });
      expect((await request(app).post('/auth/google').send({ idToken: 't' })).status).toBe(403);

      await prisma.user.update({ where: { id }, data: { status: 'ACTIVE', deletedAt: new Date() } });
      expect((await request(app).post('/auth/google').send({ idToken: 't' })).status).toBe(403);
    });
  });

  describe('tokens and onboarding details', () => {
    async function signIn(email = 'd@example.org') {
      mockGoogle.mockResolvedValue({ providerUserId: `g-${email}`, email, emailVerified: true, name: null });
      return (await request(app).post('/auth/google').send({ idToken: 't' })).body;
    }

    it('rotates refresh tokens and revokes on logout', async () => {
      const { tokens } = await signIn();
      const refreshed = await request(app).post('/auth/refresh').send({ refreshToken: tokens.refreshToken });
      expect(refreshed.status).toBe(200);

      const reused = await request(app).post('/auth/refresh').send({ refreshToken: tokens.refreshToken });
      expect(reused.status).toBe(401);

      await request(app).post('/auth/logout').send({ refreshToken: refreshed.body.refreshToken });
      const afterLogout = await request(app).post('/auth/refresh').send({ refreshToken: refreshed.body.refreshToken });
      expect(afterLogout.status).toBe(401);
      expect((await request(app).post('/auth/refresh').send({ refreshToken: 'garbage' })).status).toBe(401);
    });

    it('completes "Your details" once; the name can still be changed in the profile', async () => {
      const { tokens } = await signIn();
      const auth = { Authorization: `Bearer ${tokens.accessToken}` };

      // Under 13 is refused, from the day before the 13th birthday down.
      const young = new Date();
      young.setUTCFullYear(young.getUTCFullYear() - 13);
      young.setUTCDate(young.getUTCDate() + 2);
      const refused = await request(app)
        .post('/users/me/details')
        .set(auth)
        .send({ name: 'Dilini Fernando', phone: '+94771234567', birthday: young.toISOString().slice(0, 10) });
      expect(refused.status).toBe(400);
      expect(refused.body.error.message).toContain('13 and over');

      const done = await request(app)
        .post('/users/me/details')
        .set(auth)
        .send({ name: 'Dilini Fernando', phone: '+94771234567', birthday: '1999-03-15' });
      expect(done.status).toBe(200);
      expect(done.body.detailsCompleted).toBe(true);
      expect(done.body.profile.certificateName).toBeNull();

      // Going back during sign-up: everything can still be corrected, with the same invite code.
      const friend = await prisma.user.create({ data: { email: 'friend@example.org', inviteCode: 'FRIEND1', detailsCompletedAt: new Date() } });
      for (const name of ['Dilini Fernand', 'Dilini Fernando']) {
        const again = await request(app)
          .post('/users/me/details')
          .set(auth)
          .send({ name, phone: '71 234 5678', birthday: '1999-03-16', inviteCode: 'friend1' });
        expect(again.status).toBe(200);
        expect(again.body).toMatchObject({ phone: '+94712345678', profile: { name, birthday: '1999-03-16T00:00:00.000Z' } });
      }
      const saved = await prisma.user.findUniqueOrThrow({ where: { id: done.body.id } });
      expect(saved.invitedById).toBe(friend.id);
      expect(await prisma.gemAward.count({ where: { userId: saved.id, activity: { key: 'WELCOME' } } })).toBeLessThanOrEqual(1);

      // Once in a club, the details are final.
      const district = await prisma.district.create({ data: { name: 'Colombo' } });
      const club = await prisma.club.create({ data: { name: 'Colombo District Club', type: 'DISTRICT', districtId: district.id } });
      await prisma.clubMembership.create({ data: { userId: saved.id, clubId: club.id, status: 'ACTIVE' } });
      const twice = await request(app)
        .post('/users/me/details')
        .set(auth)
        .send({ name: 'Other', phone: '+94771234568', birthday: '1999-03-15' });
      expect(twice.status).toBe(409);

      const rename = await request(app).patch('/users/me').set(auth).send({ name: 'Someone Else' });
      expect(rename.status).toBe(200);
      expect(rename.body.profile.name).toBe('Someone Else');

      const photo = await request(app).patch('/users/me').set(auth).send({ imageUrl: 'https://media.example.org/p.jpg' });
      expect(photo.status).toBe(200);
      expect(photo.body.profile.imageUrl).toBe('https://media.example.org/p.jpg');

      const me = await request(app).get('/auth/me').set(auth);
      expect(me.status).toBe(200);
    });

    it('lets under-18s share a parent\'s mobile number, and keeps an adult\'s number to one adult', async () => {
      const birthday = (age: number) => `${new Date().getUTCFullYear() - age - 1}-06-15`;
      const signUp = async (email: string, age: number, phone: string) => {
        const auth = { Authorization: `Bearer ${(await signIn(email)).tokens.accessToken}` };
        const res = await request(app).post('/users/me/details').set(auth).send({ name: 'Test Person', phone, birthday: birthday(age) });
        return { auth, status: res.status };
      };
      const family = '0771234567';
      // Children first, then the parent with their own number, then one more child.
      expect((await signUp('child1@example.org', 13, family)).status).toBe(200);
      const second = await signUp('child2@example.org', 15, family);
      expect(second.status).toBe(200);
      expect((await signUp('parent@example.org', 45, family)).status).toBe(200);
      expect((await signUp('child3@example.org', 14, family)).status).toBe(200);
      expect(await prisma.user.count({ where: { phone: '+94771234567' } })).toBe(4);

      // Another adult can't use it, at sign-up or later in the profile.
      expect((await signUp('other@example.org', 30, family)).status).toBe(409);
      const adult = await signUp('other@example.org', 30, '0777654321');
      expect(adult.status).toBe(200);
      expect((await request(app).patch('/users/me').set(adult.auth).send({ phone: family })).status).toBe(409);
      // A child can change to a parent's number in the profile.
      expect((await request(app).patch('/users/me').set(second.auth).send({ phone: '0777654321' })).status).toBe(200);
    });
  });
  describe('delete account from the web page', () => {
    it('deletes the account for the emailed code, without creating accounts for unknown emails', async () => {
      const email = 'leaving@example.org';
      await request(app).post('/auth/email/request-code').send({ email });
      const signedIn = await request(app).post('/auth/email/verify').send({ email, code: lastCodeSentTo(email) });
      expect(signedIn.status).toBe(200);
      const userId = signedIn.body.user.id;

      await ageCodes(email);
      await request(app).post('/auth/email/request-code').send({ email });
      expect((await request(app).post('/auth/email/delete-account').send({ email, code: '000000' })).status).toBe(400);
      await request(app).post('/auth/email/delete-account').send({ email, code: lastCodeSentTo(email) }).expect(204);

      const user = await prisma.user.findUnique({ where: { id: userId } });
      expect(user?.deletedAt).toBeTruthy();
      expect(user?.email).toBeNull();
      // The old session is gone.
      const refresh = await request(app).post('/auth/refresh').send({ refreshToken: signedIn.body.tokens.refreshToken });
      expect(refresh.status).toBe(401);

      // An email with no account gets the same answer and no account is made.
      const stranger = 'nobody@example.org';
      await request(app).post('/auth/email/request-code').send({ email: stranger });
      await request(app).post('/auth/email/delete-account').send({ email: stranger, code: lastCodeSentTo(stranger) }).expect(204);
      expect(await prisma.user.count({ where: { email: stranger } })).toBe(0);
    });
  });
});
