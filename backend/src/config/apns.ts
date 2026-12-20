import http2 from 'http2';
import jwt from 'jsonwebtoken';
import { env } from './env';
import { logger } from '../utils/logger';
import type { PushMessage, PushResult } from './push';

// iPhone push straight to Apple (APNs, token-based auth). The app registers the raw APNs device
// token, so no Firebase iOS setup is needed. Switched on by APNS_KEY_P8 + APNS_KEY_ID + APNS_TEAM_ID.

let cachedJwt: { value: string; issuedAt: number } | null = null;

function keyPem(): string {
  const raw = env.push.apnsKey.trim();
  if (!raw) return '';
  return raw.includes('BEGIN PRIVATE KEY') ? raw : Buffer.from(raw, 'base64').toString('utf8');
}

export function apnsConfigured() {
  return Boolean(env.push.apnsKey && env.push.apnsKeyId && env.push.apnsTeamId);
}

function providerToken(): string {
  const now = Math.floor(Date.now() / 1000);
  // Apple wants a token between 20 and 60 minutes old at most.
  if (cachedJwt && now - cachedJwt.issuedAt < 40 * 60) return cachedJwt.value;
  const value = jwt.sign({ iss: env.push.apnsTeamId, iat: now }, keyPem(), {
    algorithm: 'ES256',
    header: { alg: 'ES256', kid: env.push.apnsKeyId },
    noTimestamp: true,
  });
  cachedJwt = { value, issuedAt: now };
  return value;
}

/** Sends one message to each iPhone token. Never throws. */
export async function sendApns(tokens: string[], msg: PushMessage): Promise<PushResult> {
  const result: PushResult = { sent: 0, deadTokens: [] };
  if (!tokens.length) return result;
  if (!apnsConfigured()) {
    logger.info(`iPhone push not configured; would send "${msg.title}" to ${tokens.length} device(s)`);
    return result;
  }
  let bearer: string;
  try {
    bearer = providerToken();
  } catch (err) {
    logger.error(`iPhone push skipped: ${(err as Error).message}`);
    return result;
  }
  const host = env.push.apnsSandbox ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';
  const payload = JSON.stringify({ aps: { alert: { title: msg.title, body: msg.body }, sound: 'default' }, ...(msg.link ? { link: msg.link } : {}) });
  let session: http2.ClientHttp2Session;
  try {
    session = http2.connect(host);
  } catch (err) {
    logger.warn(`iPhone push failed: ${(err as Error).message}`);
    return result;
  }
  session.on('error', (err) => logger.warn(`iPhone push connection error: ${err.message}`));
  try {
    for (let i = 0; i < tokens.length; i += 50) {
      await Promise.all(
        tokens.slice(i, i + 50).map(
          (token) =>
            new Promise<void>((resolve) => {
              const req = session.request({
                ':method': 'POST',
                ':path': `/3/device/${token}`,
                authorization: `bearer ${bearer}`,
                'apns-topic': env.push.apnsBundleId,
                'apns-push-type': 'alert',
                'content-type': 'application/json',
              });
              let status = 0;
              let body = '';
              req.on('response', (h) => (status = Number(h[':status'])));
              req.on('data', (c) => (body += c));
              req.on('end', () => {
                if (status === 200) result.sent++;
                else {
                  const reason = (() => {
                    try {
                      return (JSON.parse(body) as { reason?: string }).reason;
                    } catch {
                      return undefined;
                    }
                  })();
                  if (status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered') result.deadTokens.push(token);
                  else logger.warn(`iPhone push failed (${status} ${reason ?? ''})`);
                }
                resolve();
              });
              req.on('error', (err) => {
                logger.warn(`iPhone push failed: ${err.message}`);
                resolve();
              });
              req.setTimeout(10_000, () => req.close());
              req.end(payload);
            }),
        ),
      );
    }
  } finally {
    session.close();
  }
  return result;
}

/** For tests only. */
export function resetApnsForTests() {
  cachedJwt = null;
}
