import Constants from 'expo-constants';
import { secure } from './storage';

// API base URL: EXPO_PUBLIC_API_URL wins (local testing), otherwise app.json "extra.apiUrl".
export const API_URL = (
  process.env.EXPO_PUBLIC_API_URL ||
  (Constants.expoConfig?.extra?.apiUrl as string | undefined) ||
  'https://api.zeroplasticmovement.org'
).replace(/\/+$/, '');

const ACCESS = 'zp.access';
const REFRESH = 'zp.refresh';

export type Tokens = { accessToken: string; refreshToken: string };

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

/** `refused`: the session has ended. `unreachable`: no internet or the server is restarting, so it may still be good. */
type Refreshed = 'ok' | 'refused' | 'unreachable';

let accessToken: string | null = null;
let refreshing: Promise<Refreshed> | null = null;
let onSignedOut: (() => void) | null = null;

export function setSignedOutHandler(fn: () => void) {
  onSignedOut = fn;
}

export async function loadTokens(): Promise<boolean> {
  accessToken = await secure.get(ACCESS);
  return !!(accessToken || (await secure.get(REFRESH)));
}

export async function saveTokens(t: Tokens) {
  accessToken = t.accessToken;
  await secure.set(ACCESS, t.accessToken);
  await secure.set(REFRESH, t.refreshToken);
}

export async function clearTokens() {
  accessToken = null;
  await secure.remove(ACCESS);
  await secure.remove(REFRESH);
}

export async function getRefreshToken() {
  return secure.get(REFRESH);
}

async function refresh(): Promise<Refreshed> {
  const rt = await secure.get(REFRESH);
  if (!rt) return 'refused';
  try {
    const res = await fetch(`${API_URL}/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: rt }),
    });
    if (!res.ok) return res.status >= 400 && res.status < 500 && res.status !== 408 && res.status !== 429 ? 'refused' : 'unreachable';
    await saveTokens((await res.json()) as Tokens);
    return 'ok';
  } catch {
    return 'unreachable';
  }
}

type Options = { method?: string; body?: unknown; auth?: boolean; query?: Record<string, unknown> };

function withQuery(path: string, query?: Record<string, unknown>) {
  if (!query) return path;
  const qs = Object.entries(query)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join('&');
  return qs ? `${path}?${qs}` : path;
}

const noConnection = () => new ApiError('No connection. Check your internet and try again.', 0, 'NETWORK');

export async function api<T = unknown>(path: string, opts: Options = {}): Promise<T> {
  const { method = 'GET', body, auth = true, query } = opts;
  const send = () =>
    fetch(`${API_URL}${withQuery(path, query)}`, {
      method,
      headers: {
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(auth && accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

  let res: Response;
  try {
    res = await send();
  } catch {
    throw noConnection();
  }
  if (res.status === 401 && auth) {
    refreshing ??= refresh().finally(() => (refreshing = null));
    const result = await refreshing;
    if (result === 'unreachable') throw noConnection();
    if (result === 'ok') {
      try {
        res = await send();
      } catch {
        throw noConnection();
      }
    } else {
      await clearTokens();
      onSignedOut?.();
      throw new ApiError('Please sign in again', 401, 'SIGNED_OUT');
    }
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = (data as { error?: { message?: string; code?: string }; message?: string }) || {};
    throw new ApiError(err.error?.message || err.message || 'Something went wrong. Please try again.', res.status, err.error?.code);
  }
  return data as T;
}

/** Uploads a local photo straight to storage and returns its public URL. */
export async function uploadPhoto(uri: string, folder: 'profile-photos' | 'gem-photos', mime = 'image/jpeg'): Promise<string> {
  return (await uploadFile(uri, folder, mime)).publicUrl;
}

/** Uploads a photo and returns its storage key (private folders have no public URL). */
export async function uploadFile(
  uri: string,
  folder: 'profile-photos' | 'gem-photos' | 'founder-inbox',
  mime = 'image/jpeg',
): Promise<{ key: string; publicUrl: string }> {
  const blob = await (await fetch(uri)).blob();
  const contentType = blob.type && blob.type.startsWith('image/') ? blob.type : mime;
  const ticket = await api<{ key: string; uploadUrl: string; publicUrl: string }>('/media/upload-url', {
    method: 'POST',
    body: { folder, contentType, sizeBytes: blob.size },
  });
  const put = await fetch(ticket.uploadUrl, { method: 'PUT', headers: { 'Content-Type': contentType }, body: blob });
  if (!put.ok) throw new ApiError('The photo could not be uploaded. Please try again.', put.status);
  return { key: ticket.key, publicUrl: ticket.publicUrl };
}

/** A fresh access token for downloads that can't go through api() (PDF files). */
export async function freshAccessToken(): Promise<string | null> {
  await api('/auth/me').catch(() => null); // refreshes the token when it has expired
  return accessToken;
}
