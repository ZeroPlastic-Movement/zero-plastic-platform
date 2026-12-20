import { generateKeyPairSync } from 'crypto';
import { env } from '../../config/env';
import { pushConfigured, resetPushForTests, sendFcm } from '../../config/push';

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const serviceAccount = {
  project_id: 'zp-test',
  client_email: 'push@zp-test.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
};

describe('Firebase push', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    env.push.firebaseServiceAccount = '';
    resetPushForTests();
  });

  it('only logs when no service account is set', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
    expect(pushConfigured()).toBe(false);
    expect(await sendFcm(['t1'], { title: 'Hi', body: 'There' })).toEqual({ sent: 0, deadTokens: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('signs in once, sends to each token and reports tokens that are gone', async () => {
    env.push.firebaseServiceAccount = JSON.stringify(serviceAccount);
    const calls: { url: string; body: string }[] = [];
    global.fetch = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      calls.push({ url: u, body: String(init?.body ?? '') });
      if (u.includes('oauth2')) return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }), { status: 200 });
      const token = JSON.parse(String(init?.body)).message.token;
      if (token === 'gone') return new Response(JSON.stringify({ error: { status: 'NOT_FOUND', details: [{ errorCode: 'UNREGISTERED' }] } }), { status: 404 });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch;

    const res = await sendFcm(['ok1', 'gone', 'ok2'], { title: 'Project tomorrow', body: 'See you there', link: 'project:abc' });
    expect(res).toEqual({ sent: 2, deadTokens: ['gone'] });
    expect(calls.filter((c) => c.url.includes('oauth2'))).toHaveLength(1);
    const sends = calls.filter((c) => c.url.includes('fcm.googleapis.com/v1/projects/zp-test/messages:send'));
    expect(sends).toHaveLength(3);
    expect(JSON.parse(sends[0].body).message).toMatchObject({ notification: { title: 'Project tomorrow' }, data: { link: 'project:abc' } });

    // Access token is cached for the next send.
    await sendFcm(['ok3'], { title: 'Again', body: 'x' });
    expect(calls.filter((c) => c.url.includes('oauth2'))).toHaveLength(1);
  });

  it('accepts the service account as base64 too', () => {
    env.push.firebaseServiceAccount = Buffer.from(JSON.stringify(serviceAccount)).toString('base64');
    expect(pushConfigured()).toBe(true);
  });
});
