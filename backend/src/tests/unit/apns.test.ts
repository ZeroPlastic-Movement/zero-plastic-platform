import { EventEmitter } from 'events';
import http2 from 'http2';
import { generateKeyPairSync } from 'crypto';
import jwt from 'jsonwebtoken';
import { env } from '../../config/env';
import { apnsConfigured, resetApnsForTests, sendApns } from '../../config/apns';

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
    expect(decoded.payload).toMatchObject({ iss: 'TEAM123' });
    expect(session.close).toHaveBeenCalled();
  });
});
