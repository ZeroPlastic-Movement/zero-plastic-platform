import { env } from './env';

// The Make.com scenario behind "Publish": it writes the texts with the movement's own prompts and
// posts to each page. One request does one thing, and the answer is plain text.

/** Make waits up to 3 minutes for its own answer, so we wait a little less. */
const TIMEOUT_MS = 170_000;

/** Make said it did not work, so it is safe to try again. */
export class MakeFailed extends Error {}
/** No clear answer: it may or may not have worked. */
export class MakeUnclear extends Error {}

export function makeReady(): boolean {
  return env.make.webhookUrl.startsWith('https://') || (env.nodeEnv !== 'production' && env.make.webhookUrl.startsWith('http://'));
}

export async function askMake(payload: Record<string, unknown>, timeoutMs = TIMEOUT_MS): Promise<string> {
  if (!makeReady()) throw new MakeFailed('Publishing isn’t connected to Make yet.');
  let status: number;
  let text: string;
  try {
    const res = await fetch(env.make.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    });
    status = res.status;
    text = (await res.text()).trim();
  } catch (err) {
    // The address itself is a secret, so the message never carries it.
    throw new MakeUnclear(err instanceof Error && err.name === 'TimeoutError' ? 'Make took too long to answer.' : 'We couldn’t reach Make.');
  }
  if (text.startsWith('FAILED:')) throw new MakeFailed(text.slice(7).trim().slice(0, 500) || 'Make couldn’t do this.');
  // Refused before anything ran: the scenario is switched off, gone, or too many requests at once.
  if (status === 404 || status === 410 || status === 429) throw new MakeFailed('Make isn’t taking requests now. Check that the scenario is switched on.');
  // "Accepted" is Make's own answer when no step replied.
  if (status >= 400 || !text || text === 'Accepted') throw new MakeUnclear('Make didn’t give a clear answer.');
  return text;
}
