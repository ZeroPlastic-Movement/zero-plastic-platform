import { router } from 'expo-router';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, clearTokens, getRefreshToken, loadTokens, saveTokens, setSignedOutHandler, Tokens } from './api';
import { unregisterPush } from './push';
import { secure } from './storage';
import type { ClubState, Me } from './types';

/** `offline`: signed in on this phone, but the profile couldn't be loaded yet. */
type Status = 'loading' | 'offline' | 'signedOut' | 'signedIn';

type Session = {
  status: Status;
  me: Me | null;
  club: ClubState | null;
  /** Reloads the profile and club state (after onboarding steps, switching club...). */
  reload: () => Promise<{ me: Me; club: ClubState } | null>;
  signIn: (tokens: Tokens) => Promise<void>;
  signOut: () => Promise<void>;
  /** After the account is deleted: forget everything on this phone. */
  forget: () => Promise<void>;
};

const Ctx = createContext<Session | null>(null);

export function useSession() {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}

/** Shows this screen with nothing behind it, so going back can't reach a screen from before signing in or out. */
function startAt(href: string) {
  if (router.canDismiss()) router.dismissAll();
  router.replace(href as never);
}

/** Remembers on this phone that this Volunteer said "Not now" to adding their email. */
export const emailAsked = {
  get: (userId: string) => secure.get(`zp.emailAsked.${userId}`).then((v) => !!v, () => false),
  set: (userId: string) => secure.set(`zp.emailAsked.${userId}`, '1').catch(() => {}),
};

/** Where a signed-in Volunteer belongs, from their profile and club state. */
export function homeFor(me: Me | null, club: ClubState | null): string {
  if (!me) return '/welcome';
  if (!me.detailsCompleted) return '/onboarding/details';
  switch (club?.state) {
    case 'ACTIVE':
    case 'SUSPENDED':
    case 'INDEPENDENT':
    case 'SCHOOL_REQUESTED':
      return '/home';
    case 'PENDING':
      return '/onboarding/waiting';
    case 'REJECTED':
      return '/onboarding/rejected';
    case 'REMOVED':
      return '/onboarding/removed';
    default:
      return '/onboarding/location';
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [me, setMe] = useState<Me | null>(null);
  const [club, setClub] = useState<ClubState | null>(null);

  const reset = useCallback(() => {
    setMe(null);
    setClub(null);
    setStatus('signedOut');
  }, []);

  const reload = useCallback(async () => {
    try {
      const [m, c] = await Promise.all([api<Me>('/users/me'), api<ClubState>('/clubs/me/state')]);
      setMe(m);
      setClub(c);
      setStatus('signedIn');
      return { me: m, club: c };
    } catch (e) {
      if ((e as { status?: number }).status === 401 || (e as { status?: number }).status === 403) {
        await clearTokens();
        reset();
      } else {
        setStatus((s) => (s === 'signedIn' ? s : 'offline'));
      }
      return null;
    }
  }, [reset]);

  useEffect(() => {
    setSignedOutHandler(() => {
      reset();
      startAt('/welcome');
    });
    (async () => {
      if (await loadTokens()) await reload();
      else setStatus('signedOut');
    })();
  }, [reload, reset]);

  const signIn = useCallback(
    async (tokens: Tokens) => {
      await saveTokens(tokens);
      await reload();
    },
    [reload],
  );

  const forget = useCallback(async () => {
    await clearTokens();
    reset();
    startAt('/welcome');
  }, [reset]);

  const signOut = useCallback(async () => {
    const rt = await getRefreshToken();
    await unregisterPush().catch(() => {});
    if (rt) await api('/auth/logout', { method: 'POST', body: { refreshToken: rt }, auth: false }).catch(() => {});
    await forget();
  }, [forget]);

  const value = useMemo(() => ({ status, me, club, reload, signIn, signOut, forget }), [status, me, club, reload, signIn, signOut, forget]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/** Leaves the current screen for wherever the Volunteer now belongs. */
export async function goHome(reload: Session['reload']) {
  const r = await reload();
  startAt(r ? homeFor(r.me, r.club) : '/');
  // New here with Apple's hidden email: asked once, on top of "Your details", so going back or "Not now" lands there.
  if (r?.me.needsEmail && !r.me.detailsCompleted && !(await emailAsked.get(r.me.id))) router.push('/add-email');
}
