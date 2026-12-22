import { EventEmitter } from 'events';
import http2 from 'http2';
import { generateKeyPairSync } from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { apnsConfigured, apnsPayload, checkApns, parseApnsKey, resetApnsForTests, sendApns } from '../../config/apns';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });

function fakeSession(replies: Record<string, { status: number; body?: string }>, seen: Record<string, unknown>[]) {
  const session = new EventEmitter() as EventEmitter & { request: jest.Mock; close: jest.Mock };
  session.close = jest.fn();
  session.request = jest.fn((headers: Record<string, string>) => {
    seen.push(headers);
    const token = headers[':path'].split('/').pop()!;
    const reply = replies[token] ?? { status: 200 };
    const req = new EventEmitter() as EventEmitter & { end: jest.Mock; setTimeout: jest.Mock; close: jest.Mock };
    req.setTimeout = jest.fn();
    req.close = jest.fn();
    req.end = jest.fn(() => {
      setImmediate(() => {
        req.emit('response', { ':status': reply.status });
        if (reply.body) req.emit('data', reply.body);
        req.emit('end');
      });
    });
    return req;
  });
  return session;
}

describe('Apple push (APNs)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    env.push.apnsKey = '';
    env.push.apnsKeyId = '';
    env.push.apnsTeamId = '';
    resetApnsForTests();
  });

  it('only logs when no key is set', async () => {
    const connect = jest.spyOn(http2, 'connect');
    expect(apnsConfigured()).toBe(false);
    expect(await sendApns(['a'], { title: 'Hi', body: 'x' })).toEqual({ sent: 0, deadTokens: [] });
    expect(connect).not.toHaveBeenCalled();
  });

  it('signs with the key, sends to each token and reports gone tokens', async () => {
    env.push.apnsKey = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    env.push.apnsKeyId = 'KEY123';
    env.push.apnsTeamId = 'TEAM123';
    const seen: Record<string, unknown>[] = [];
    const session = fakeSession({ gone: { status: 410, body: '{"reason":"Unregistered"}' } }, seen);
    jest.spyOn(http2, 'connect').mockReturnValue(session as unknown as http2.ClientHttp2Session);

    const res = await sendApns(['ok1', 'gone'], { title: 'Project tomorrow', body: 'See you', link: 'project:abc' });
    expect(res).toEqual({ sent: 1, deadTokens: ['gone'] });
    expect(seen[0]).toMatchObject({ ':path': '/3/device/ok1', 'apns-topic': 'lk.zeroplastic', 'apns-push-type': 'alert' });
    const token = String(seen[0].authorization).replace('bearer ', '');
    const decoded = jwt.verify(token, publicKey.export({ type: 'spki', format: 'pem' }).toString(), { complete: true });
    expect(decoded.header).toMatchObject({ alg: 'ES256', kid: 'KEY123' });
    // Apple refuses a token without its issue time (InvalidProviderToken).
    expect(decoded.payload).toEqual({ iss: 'TEAM123', iat: expect.any(Number) });
    expect(session.close).toHaveBeenCalled();
  });

  it('puts the link where the app reads it on a tap', () => {
    expect(JSON.parse(apnsPayload({ title: 'Hi', body: 'x', link: 'message:abc' }))).toEqual({
      aps: { alert: { title: 'Hi', body: 'x' }, sound: 'default' },
      body: { link: 'message:abc' },
    });
    expect(JSON.parse(apnsPayload({ title: 'Hi', body: 'x' }))).not.toHaveProperty('body');
  });

  it('tries the other Apple server for a refused token, and gives up only when both refuse it', async () => {
    env.push.apnsKey = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    env.push.apnsKeyId = 'KEY123';
    env.push.apnsTeamId = 'TEAM123';
    const bad = { status: 400, body: '{"reason":"BadDeviceToken"}' };
    const production: Record<string, unknown>[] = [];
    const sandbox: Record<string, unknown>[] = [];
    jest.spyOn(http2, 'connect').mockImplementation(((host: string) =>
      host.includes('sandbox') ? fakeSession({ junk: bad }, sandbox) : fakeSession({ dev: bad, junk: bad }, production)) as unknown as typeof http2.connect);

    expect(await sendApns(['ok1', 'dev', 'junk'], { title: 'Hi', body: 'x' })).toEqual({ sent: 2, deadTokens: ['junk'] });
    expect(production.map((h) => h[':path'])).toEqual(['/3/device/ok1', '/3/device/dev', '/3/device/junk']);
    expect(sandbox.map((h) => h[':path'])).toEqual(['/3/device/dev', '/3/device/junk']);
  });

  it('keeps the token when Apple refuses for another reason', async () => {
    env.push.apnsKey = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    env.push.apnsKeyId = 'KEY123';
    env.push.apnsTeamId = 'TEAM123';
    const connect = jest
      .spyOn(http2, 'connect')
      .mockReturnValue(fakeSession({ a: { status: 403, body: '{"reason":"InvalidProviderToken"}' } }, []) as unknown as http2.ClientHttp2Session);
    expect(await sendApns(['a'], { title: 'Hi', body: 'x' })).toEqual({ sent: 0, deadTokens: [] });
    expect(connect).toHaveBeenCalledTimes(1);
  });

  describe('reads the key however it was pasted', () => {
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
    const body = pem.split('\n').filter((l) => l && !l.includes('PRIVATE KEY'));
    it.each([
      ['the file as it is', pem],
      ['Windows line breaks', pem.replace(/\n/g, '\r\n')],
      ['line breaks turned into spaces', pem.replace(/\n/g, ' ')],
      ['line breaks removed', pem.replace(/\n/g, '')],
      ['line breaks written as \\n, in quotes', `"${pem.replace(/\n/g, '\\n')}"`],
      ['no BEGIN and END lines', body.join('\n')],
      ['no BEGIN and END lines, on one line', body.join('')],
      ['base64 of the file', Buffer.from(pem).toString('base64')],
    ])('%s', (_name, raw) => {
      expect(parseApnsKey(raw).equals(privateKey)).toBe(true);
    });

    it('refuses something that is not a key', () => {
      expect(() => parseApnsKey('577UC2B2ZC')).toThrow();
      expect(() => parseApnsKey(pem.slice(0, 90))).toThrow();
    });
  });

  it('checks the key with Apple without a real phone', async () => {
    env.push.apnsKey = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString().replace(/\n/g, ' ');
    env.push.apnsKeyId = 'KEY123';
    env.push.apnsTeamId = 'TEAM123';
    const reply = (status: number, reason: string) =>
      jest.spyOn(http2, 'connect').mockReturnValue(fakeSession({ ['0'.repeat(64)]: { status, body: JSON.stringify({ reason }) } }, []) as unknown as http2.ClientHttp2Session);
    reply(400, 'BadDeviceToken');
    expect(await checkApns()).toBe(true);
    reply(403, 'InvalidProviderToken');
    expect(await checkApns()).toBe(false);
  });
});
