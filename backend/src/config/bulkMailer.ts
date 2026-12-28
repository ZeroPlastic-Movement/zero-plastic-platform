import { createHash, createHmac } from 'crypto';
import { env } from './env';

// Azure Communication Services Email: only the email to old Volunteers goes through here.
// Called directly instead of with Azure's package: that one also asks for the email's status before it
// returns, and an error there looks like the email never went out.

const API_VERSION = '2023-03-31';

/** The service said no, so the email did not go out and may be tried again. */
export class EmailRefused extends Error {
  constructor(message: string, public readonly tooMany: boolean, public readonly badAddress: boolean) {
    super(message);
  }
}

export function bulkEmailReady(): boolean {
  return !!env.bulkEmail.connectionString && !!env.bulkEmail.from;
}

export interface BulkEmail {
  /** Comes back in the delivery report. */
  id: string;
  to: string;
  subject: string;
  text: string;
  html: string;
  unsubscribeUrl: string;
}

/** "endpoint=https://name.communication.azure.com/;accesskey=..." */
function connection() {
  const part = (name: string) => new RegExp(`(?:^|;)\\s*${name}=([^;]+)`, 'i').exec(env.bulkEmail.connectionString)?.[1].trim();
  const endpoint = part('endpoint');
  const key = part('accesskey');
  if (!endpoint || !key) throw new EmailRefused('ACS_CONNECTION_STRING isn’t complete.', false, false);
  return { url: new URL(`/emails:send?api-version=${API_VERSION}`, endpoint), key };
}

/** Azure's signature: the request line, date, host and a hash of the body, signed with the access key. */
function signed(url: URL, key: string, body: string): Record<string, string> {
  const date = new Date().toUTCString();
  const hash = createHash('sha256').update(body, 'utf8').digest('base64');
  const signature = createHmac('sha256', Buffer.from(key, 'base64'))
    .update(`POST\n${url.pathname}${url.search}\n${date};${url.host};${hash}`, 'utf8')
    .digest('base64');
  return {
    'x-ms-date': date,
    'x-ms-content-sha256': hash,
    Authorization: `HMAC-SHA256 SignedHeaders=x-ms-date;host;x-ms-content-sha256&Signature=${signature}`,
  };
}

/** Resolves once the service has taken the email. Whether it arrived comes later, in a delivery report. */
export async function sendBulkEmail(m: BulkEmail): Promise<void> {
  const { url, key } = connection();
  const body = JSON.stringify({
    senderAddress: env.bulkEmail.from,
    recipients: { to: [{ address: m.to }] },
    replyTo: [{ address: env.bulkEmail.replyTo }],
    content: { subject: m.subject, plainText: m.text, html: m.html },
    headers: { 'List-Unsubscribe': `<${m.unsubscribeUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    userEngagementTrackingDisabled: true,
  });
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Operation-Id': m.id, ...signed(url, key, body) },
    body,
    signal: AbortSignal.timeout(30_000),
    redirect: 'error',
  });
  if (res.status === 202) return;
  const answer = (await res.text().catch(() => '')).slice(0, 300);
  const message = `${res.status} ${answer}`;
  if (res.status >= 400 && res.status < 500) {
    throw new EmailRefused(message, res.status === 429, res.status === 400 && /recipient/i.test(answer));
  }
  throw new Error(message);
}
