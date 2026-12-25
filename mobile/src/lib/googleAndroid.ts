import * as Application from 'expo-application';
import { AccessTokenRequest, AuthRequest, ResponseType } from 'expo-auth-session';
import { discovery } from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import { secure } from './storage';

// Google sign-in on Android. Google opens in the browser and returns to <package>:/oauthredirect,
// which Android hands to the app as a link, so the /oauthredirect screen finishes the sign-in.
// What that screen needs is kept in secure storage, because Android may close the app while the
// browser is open. (On iPhone the system returns the answer straight to the sign-in screen.)
const PENDING = 'zp.google';
const MAX_AGE_MS = 15 * 60_000;

type Pending = { state: string; codeVerifier: string; clientId: string; redirectUri: string; startedAt: number };

export type GoogleReturn = { state?: string; code?: string; error?: string };

export async function openGoogle(clientId: string) {
  const redirectUri = `${Application.applicationId}:/oauthredirect`;
  const request = new AuthRequest({
    clientId,
    redirectUri,
    responseType: ResponseType.Code,
    scopes: ['openid', 'profile', 'email'],
  });
  const url = await request.makeAuthUrlAsync(discovery);
  const pending: Pending = { state: request.state, codeVerifier: request.codeVerifier ?? '', clientId, redirectUri, startedAt: Date.now() };
  await secure.set(PENDING, JSON.stringify(pending));
  await WebBrowser.openBrowserAsync(url);
}

/**
 * Turns Google's answer into an ID token for the API. Returns null when there is nothing to finish:
 * the Volunteer cancelled, or Android reopened the app with an old link.
 */
export async function finishGoogle({ state, code, error }: GoogleReturn): Promise<string | null> {
  const saved = await secure.get(PENDING);
  if (!saved) return null;
  const pending = JSON.parse(saved) as Pending;
  // Only the answer to the sign-in started on this phone counts.
  if (state !== pending.state) return null;
  await secure.remove(PENDING);
  if (error === 'access_denied') return null;
  if (error || !code || Date.now() - pending.startedAt > MAX_AGE_MS) throw new Error('Google sign-in didn’t finish. Please try again.');
  const result = await new AccessTokenRequest({
    clientId: pending.clientId,
    redirectUri: pending.redirectUri,
    code,
    extraParams: { code_verifier: pending.codeVerifier },
  })
    .performAsync(discovery)
    .catch(() => null);
  if (!result?.idToken) throw new Error('Google sign-in didn’t finish. Check your internet and try again.');
  return result.idToken;
}
