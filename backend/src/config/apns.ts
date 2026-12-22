import { createHash, createPrivateKey, createPublicKey, KeyObject } from 'crypto';
import http2 from 'http2';
import jwt from 'jsonwebtoken';
import { env } from './env';
import { logger } from '../utils/logger';
import type { PushMessage, PushResult } from './push';

// iPhone push straight to Apple (APNs, token-based auth). The app registers the raw APNs device
// token, so no Firebase iOS setup is needed. Switched on by APNS_KEY_P8 + APNS_KEY_ID + APNS_TEAM_ID.

let cachedJwt: { value: string; issuedAt: number } | null = null;

/**
 * Reads the .p8 key however it was pasted. Host settings pages often turn its line breaks into
 * spaces or "\\n", drop the BEGIN/END lines, or add quotes; base64 of the whole file works too.
 */
export function parseApnsKey(raw: string): KeyObject {
  let text = raw;
  if (!text.includes('PRIVATE KEY')) {
    const decoded = Buffer.from(text, 'base64').toString('utf8');
    if (decoded.includes('PRIVATE KEY')) text = decoded;
  }
  const body = text
    .replace(/-+\s*(BEGIN|END)[A-Z ]*PRIVATE KEY\s*-+/g, '')
    .replace(/\\[nr]/g, '')
    .replace(/[^A-Za-z0-9+/=]/g, '');
  const key = createPrivateKey({ key: Buffer.from(body, 'base64'), format: 'der', type: 'pkcs8' });
  if (key.asymmetricKeyType !== 'ec') throw new Error('not an Apple push key');
  return key;
}

function signingKey(): KeyObject {
  const raw = env.push.apnsKey;
  try {
    return parseApnsKey(raw);
  } catch {
    // Only the shape is logged, never the key: enough to tell a cut-off or wrong file.
    throw new Error(`APNS_KEY_P8 can't be read as an Apple .p8 key (${raw.length} characters, BEGIN line: ${raw.includes('BEGIN')}, END line: ${raw.includes('END')})`);
  }
}

export function apnsConfigured() {
  return Boolean(env.push.apnsKey && env.push.apnsKeyId && env.push.apnsTeamId);
}

function providerToken(): string {
  const now = Math.floor(Date.now() / 1000);
  // Apple wants a token between 20 and 60 minutes old at most.
  if (cachedJwt && now - cachedJwt.issuedAt < 40 * 60) return cachedJwt.value;
  const value = jwt.sign({ iss: env.push.apnsTeamId, iat: now }, signingKey(), {
    algorithm: 'ES256',
    header: { alg: 'ES256', kid: env.push.apnsKeyId },
  });
  cachedJwt = { value, issuedAt: now };
  return value;
}

const PRODUCTION_HOST = 'https://api.push.apple.com';
const SANDBOX_HOST = 'https://api.sandbox.push.apple.com';

type Outcome = 'sent' | 'gone' | 'badToken' | 'failed';

/** Sends to each token on one Apple server and says what happened to each. Never throws. */
async function sendToHost(host: string, tokens: string[], payload: string, bearer: string): Promise<Map<string, Outcome>> {
  const outcomes = new Map<string, Outcome>(tokens.map((t) => [t, 'failed']));
  let session: http2.ClientHttp2Session;
  try {
    session = http2.connect(host);
  } catch (err) {
    logger.warn(`iPhone push failed: ${(err as Error).message}`);
    return outcomes;
  }
  session.on('error', (err) => logger.warn(`iPhone push connection error: ${err.message}`));

  const sendOne = (token: string) =>
    new Promise<void>((resolve) => {
      const req = session.request({
        ':method': 'POST',
        ':path': `/3/device/${token}`,
        authorization: `bearer ${bearer}`,
        'apns-topic': env.push.apnsBundleId,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        'content-type': 'application/json',
      });
      let status = 0;
      let body = '';
      req.on('response', (h) => (status = Number(h[':status'])));
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        let reason: string | undefined;
        try {
          reason = (JSON.parse(body) as { reason?: string }).reason;
        } catch {
          // Apple sends no body on success.
        }
        if (status === 200) outcomes.set(token, 'sent');
        else if (status === 410 || reason === 'Unregistered') outcomes.set(token, 'gone');
        else if (reason === 'BadDeviceToken') outcomes.set(token, 'badToken');
        else logger.warn(`iPhone push failed (${status} ${reason ?? 'no reason'})`);
        resolve();
      });
      req.on('error', (err) => {
        logger.warn(`iPhone push failed: ${err.message}`);
        resolve();
      });
      req.setTimeout(10_000, () => {
        logger.warn('iPhone push failed: Apple did not answer in 10 seconds');
        req.close();
        resolve();
      });
      req.end(payload);
    });

  try {
    for (let i = 0; i < tokens.length; i += 50) await Promise.all(tokens.slice(i, i + 50).map(sendOne));
  } catch (err) {
    // The connection can close between batches; whatever wasn't sent stays 'failed'.
    logger.warn(`iPhone push failed: ${(err as Error).message}`);
  } finally {
    session.close();
  }
  return outcomes;
}

/**
 * What Apple delivers. The link sits inside "body" because the app (expo-notifications) only hands
 * that key to a tap on iPhone; anywhere else the tap just opens Home.
 */
export function apnsPayload(msg: PushMessage): string {
  return JSON.stringify({ aps: { alert: { title: msg.title, body: msg.body }, sound: 'default' }, ...(msg.link ? { body: { link: msg.link } } : {}) });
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
  const payload = apnsPayload(msg);
  const [host, otherHost] = env.push.apnsSandbox ? [SANDBOX_HOST, PRODUCTION_HOST] : [PRODUCTION_HOST, SANDBOX_HOST];

  const collect = (outcomes: Map<string, Outcome>) => {
    const bad: string[] = [];
    for (const [token, outcome] of outcomes) {
      if (outcome === 'sent') result.sent++;
      else if (outcome === 'gone') result.deadTokens.push(token);
      else if (outcome === 'badToken') bad.push(token);
    }
    return bad;
  };

  // A token only works on the Apple server its build was signed for, and the wrong server calls
  // it a bad token. So a token is only given up when both servers refuse it.
  const refused = collect(await sendToHost(host, tokens, payload, bearer));
  if (refused.length) {
    logger.warn(`iPhone push: ${refused.length} token(s) refused by ${new URL(host).hostname}, trying ${new URL(otherHost).hostname}`);
    result.deadTokens.push(...collect(await sendToHost(otherHost, refused, payload, bearer)));
  }
  return result;
}

/**
 * Asks Apple whether it accepts our key, without sending anything to a phone: a made-up token gets
 * "BadDeviceToken" when the key, team and app ID are right, and a different reason when they aren't.
 */
export async function checkApns(): Promise<boolean> {
  if (!apnsConfigured()) {
    logger.info('iPhone push check: not configured');
    return false;
  }
  try {
    const token = '0'.repeat(64);
    const host = env.push.apnsSandbox ? SANDBOX_HOST : PRODUCTION_HOST;
    const outcome = (await sendToHost(host, [token], JSON.stringify({ aps: { alert: 'check' } }), providerToken())).get(token);
    const ok = outcome === 'badToken';
    if (ok) logger.info('iPhone push check: Apple accepts the key');
    else {
      // InvalidProviderToken nearly always means the key file, key ID and team ID don't belong
      // together. The IDs aren't secret, and the fingerprint is of the public half of the key: it
      // tells which .p8 file was pasted without revealing it.
      const publicKey = createPublicKey(signingKey()).export({ type: 'spki', format: 'der' });
      const fingerprint = createHash('sha256').update(publicKey).digest('hex').slice(0, 16);
      logger.error(
        `iPhone push check: Apple did not accept the key (reason above). Key ID ${env.push.apnsKeyId}, team ${env.push.apnsTeamId}, app ${env.push.apnsBundleId}, public key fingerprint ${fingerprint}`,
      );
    }
    return ok;
  } catch (err) {
    logger.error(`iPhone push check failed: ${(err as Error).message}`);
    return false;
  }
}

/** For tests only. */
export function resetApnsForTests() {
  cachedJwt = null;
}
