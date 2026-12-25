import type { PortalTokens } from "./types";

// Where the API lives. Set NEXT_PUBLIC_API_URL at build time; defaults to the live API.
export const API_URL = (
  process.env.NEXT_PUBLIC_API_URL || "https://api.zeroplasticmovement.org"
).replace(/\/+$/, "");

const REFRESH_KEY = "zp.portal.refreshToken";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

// The access token lives only in memory. The refresh token is kept in localStorage so a
// reload keeps you signed in; the API rotates it on every use and revokes it on sign-out
// and on password change.
let accessToken: string | null = null;
let refreshing: Promise<boolean> | null = null;
let onSignedOut: (() => void) | null = null;

export function setSignedOutHandler(handler: (() => void) | null) {
  onSignedOut = handler;
}

export function storeTokens(tokens: PortalTokens) {
  accessToken = tokens.accessToken;
  localStorage.setItem(REFRESH_KEY, tokens.refreshToken);
}

export function clearTokens() {
  accessToken = null;
  localStorage.removeItem(REFRESH_KEY);
}

export function getRefreshToken(): string | null {
  return typeof window === "undefined"
    ? null
    : localStorage.getItem(REFRESH_KEY);
}

async function parseError(res: Response): Promise<ApiError> {
  let code = "ERROR";
  let message = "Something went wrong. Please try again.";
  try {
    const body = await res.json();
    if (body?.error?.message) message = body.error.message;
    if (body?.error?.code) code = body.error.code;
  } catch {
    // Not JSON: keep the default message.
  }
  return new ApiError(res.status, code, message);
}

async function doRefresh(): Promise<boolean> {
  const token = getRefreshToken();
  if (!token) return false;
  const res = await fetch(`${API_URL}/portal/auth/refresh`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ refreshToken: token }),
  });
  if (res.ok) {
    storeTokens(await res.json());
    return true;
  }
  // The server is restarting or too busy: the session may still be good, so keep it.
  if (res.status >= 500 || res.status === 429) throw new Error("unreachable");
  // Another tab may have rotated the token at the same moment: use theirs if it changed.
  const latest = getRefreshToken();
  if (latest && latest !== token) {
    return doRefresh();
  }
  clearTokens();
  return false;
}

/**
 * Gets a fresh access token. Concurrent callers share one refresh request. False: the session has
 * ended. Throws when the server can't be reached, which says nothing about the session.
 */
export function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = doRefresh()
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  /** A file sent as-is with its own Content-Type (uploads). */
  rawBody?: Blob;
  auth?: boolean;
}

export async function api<T>(
  path: string,
  { method = "GET", body, rawBody, auth = true }: RequestOptions = {},
): Promise<T> {
  const send = () =>
    fetch(`${API_URL}${path}`, {
      method,
      headers: {
        ...(rawBody
          ? { "Content-Type": rawBody.type || "application/octet-stream" }
          : body !== undefined
            ? { "Content-Type": "application/json" }
            : {}),
        ...(auth && accessToken
          ? { Authorization: `Bearer ${accessToken}` }
          : {}),
      },
      body: rawBody ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });

  let res: Response;
  try {
    if (auth && !accessToken) await refreshSession();
    res = await send();
    if (auth && res.status === 401 && (await refreshSession())) {
      res = await send();
    }
  } catch {
    throw new ApiError(
      0,
      "NETWORK",
      "Can't reach the server. Check your connection and try again.",
    );
  }

  if (auth && res.status === 401) {
    clearTokens();
    onSignedOut?.();
  }
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** Downloads a file the API sends (e.g. a certificate PDF) with the signed-in session. */
export async function downloadFile(path: string, fallbackName: string) {
  const send = () =>
    fetch(`${API_URL}${path}`, {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
    });
  let res: Response;
  try {
    if (!accessToken) await refreshSession();
    res = await send();
    if (res.status === 401 && (await refreshSession())) res = await send();
  } catch {
    throw new ApiError(
      0,
      "NETWORK",
      "Can't reach the server. Check your connection and try again.",
    );
  }
  if (!res.ok) throw await parseError(res);
  const name =
    /filename="([^"]+)"/.exec(
      res.headers.get("Content-Disposition") ?? "",
    )?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  return "Something went wrong. Please try again.";
}
