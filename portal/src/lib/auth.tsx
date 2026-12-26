"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  api,
  ApiError,
  clearTokens,
  getRefreshToken,
  refreshSession,
  setSignedOutHandler,
  storeTokens,
} from "./api";
import type { PortalTokens, PortalUser } from "./types";

type Status = "loading" | "signed-in" | "signed-out";

interface AuthValue {
  status: Status;
  user: PortalUser | null;
  signIn: (email: string, password: string) => Promise<PortalUser>;
  signOut: () => Promise<void>;
  reload: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [status, setStatus] = useState<Status>("loading");
  const [user, setUser] = useState<PortalUser | null>(null);

  const markSignedOut = useCallback(() => {
    setUser(null);
    setStatus("signed-out");
  }, []);

  const reload = useCallback(async () => {
    try {
      const me = await api<PortalUser>("/portal/auth/me");
      setUser(me);
      setStatus("signed-in");
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        clearTokens();
        markSignedOut();
      } else {
        // No connection or the server is restarting: stay signed in, or show the sign-in page with
        // the session kept, so reloading the page brings them back.
        setStatus((s) => (s === "signed-in" ? s : "signed-out"));
      }
    }
  }, [markSignedOut]);

  useEffect(() => {
    setSignedOutHandler(markSignedOut);
    // Restore the session from the stored refresh token, if any.
    (async () => {
      if (getRefreshToken() && (await refreshSession().catch(() => false))) {
        await reload();
      } else {
        markSignedOut();
      }
    })();
    return () => setSignedOutHandler(null);
  }, [markSignedOut, reload]);

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await api<{ user: PortalUser; tokens: PortalTokens }>(
      "/portal/auth/login",
      {
        method: "POST",
        body: { email, password },
        auth: false,
      },
    );
    storeTokens(result.tokens);
    setUser(result.user);
    setStatus("signed-in");
    return result.user;
  }, []);

  const signOut = useCallback(async () => {
    const refreshToken = getRefreshToken();
    clearTokens();
    markSignedOut();
    if (refreshToken) {
      // Best effort: the token is already gone from this browser.
      await api("/portal/auth/logout", {
        method: "POST",
        body: { refreshToken },
        auth: false,
      }).catch(() => {});
    }
  }, [markSignedOut]);

  const value = useMemo(
    () => ({ status, user, signIn, signOut, reload }),
    [status, user, signIn, signOut, reload],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}

/** A short label for the account's main role, shown under the name in the sidebar. */
export function roleLabel(user: PortalUser): string {
  if (user.isSuperAdmin) return "Super admin";
  if (user.roles.some((r) => r.scope === "NATIONAL")) return "National team";
  if (user.roles.some((r) => r.scope === "DISTRICT"))
    return "District Director";
  if (user.roles.some((r) => r.isCoordinator)) return "Coordinator";
  if (user.roles.some((r) => r.isAdvisor)) return "Advisor";
  if (user.roles.some((r) => r.scope === "CLUB")) return "Chapter leader";
  if (user.roles.some((r) => r.scope === "PROJECT")) return "Project head";
  if (user.roles.some((r) => r.scope === "SOCIAL_MEDIA"))
    return "Social Media Manager";
  return "No role yet";
}
