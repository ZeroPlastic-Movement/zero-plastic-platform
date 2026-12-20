import jwt from 'jsonwebtoken';
import { env } from './env';
import { logger } from '../utils/logger';

// Phone push through Firebase Cloud Messaging (HTTP v1 API). Switched on by putting the
// Firebase service account JSON in FIREBASE_SERVICE_ACCOUNT_JSON; without it pushes are
// only logged. Uses plain HTTPS (no Firebase SDK) so it runs on any host.

interface ServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

export interface PushMessage {
  title: string;
  body: string;
  link?: string;
}

export interface PushResult {
  sent: number;
  /** Tokens the provider says no longer exist; the caller should delete them. */
  deadTokens: string[];
}

let account: ServiceAccount | null | undefined;
let cachedToken: { value: string; expiresAt: number } | null = null;

function serviceAccount(): ServiceAccount | null {
  if (account !== undefined) return account;
  const raw = env.push.firebaseServiceAccount.trim();
  if (!raw) return (account = null);
  try {
    const parsed = JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')) as ServiceAccount;
    if (!parsed.project_id || !parsed.client_email || !parsed.private_key) throw new Error('missing fields');
    account = parsed;
  } catch (err) {
    logger.error(`FIREBASE_SERVICE_ACCOUNT_JSON is not a valid service account: ${(err as Error).message}`);
    account = null;
  }
  return account;
}

export function pushConfigured() {
  return serviceAccount() !== null;
}

async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Date.now();
  if (cachedToken && cachedToken.expiresAt - 60_000 > now) return cachedToken.value;
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token';
  const assertion = jwt.sign({ scope: 'https://www.googleapis.com/auth/firebase.messaging' }, sa.private_key, {
    algorithm: 'RS256',
    issuer: sa.client_email,
    audience: tokenUri,
    expiresIn: 3600,
  });
  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!res.ok) throw new Error(`Firebase sign-in failed (${res.status})`);
  const data = (await res.json()) as { access_token: string; expires_in: number };
  cachedToken = { value: data.access_token, expiresAt: now + data.expires_in * 1000 };
  return data.access_token;
}

/** Sends one message to each device token. Never throws. */
export async function sendFcm(tokens: string[], msg: PushMessage): Promise<PushResult> {
  const result: PushResult = { sent: 0, deadTokens: [] };
  const sa = serviceAccount();
  if (!sa) {
    logger.info(`Push not configured; would send "${msg.title}" to ${tokens.length} device(s)`);
    return result;
  }
  let bearer: string;
  try {
    bearer = await accessToken(sa);
  } catch (err) {
    logger.error(`Push skipped: ${(err as Error).message}`);
    return result;
  }
  const url = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;
  const data: Record<string, string> = msg.link ? { link: msg.link } : {};
  // Small batches keep a big club message from opening hundreds of connections at once.
  for (let i = 0; i < tokens.length; i += 50) {
    await Promise.all(
      tokens.slice(i, i + 50).map(async (token) => {
        try {
          const res = await fetch(url, {
            method: 'POST',
            headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' },
            body: JSON.stringify({
              message: {
                token,
                notification: { title: msg.title, body: msg.body },
                data,
                android: { priority: 'high', notification: { channel_id: 'default', color: '#8BBA35' } },
                apns: { payload: { aps: { sound: 'default' } } },
              },
            }),
          });
          if (res.ok) {
            result.sent++;
            return;
          }
          const body = (await res.json().catch(() => ({}))) as { error?: { status?: string; details?: { errorCode?: string }[] } };
          const code = body.error?.details?.find((d) => d.errorCode)?.errorCode ?? body.error?.status;
          if (res.status === 404 || code === 'UNREGISTERED' || code === 'INVALID_ARGUMENT') result.deadTokens.push(token);
          else logger.warn(`Push failed (${res.status} ${code ?? ''})`);
        } catch (err) {
          logger.warn(`Push failed: ${(err as Error).message}`);
        }
      }),
    );
  }
  return result;
}

/** For tests only. */
export function resetPushForTests() {
  account = undefined;
  cachedToken = null;
}
