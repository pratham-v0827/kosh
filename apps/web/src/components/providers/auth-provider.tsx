'use client';

import {
  browserPopupRedirectResolver,
  getRedirectResult,
  onAuthStateChanged,
  signOut as fbSignOut,
  type User,
} from 'firebase/auth';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { api } from '@/lib/api';
import { sessionEndReason } from '@/lib/auth-errors';
import { clientAuth, REDIRECT_PENDING_KEY } from '@/lib/firebase/client';

/** What the server says this account still needs (POST /api/v1/session). */
export interface AccountStatus {
  emailVerified: boolean;
  hasProfile: boolean;
}

interface AuthState {
  user: User | null;
  /** Null until known; then whether the email is verified and the profile complete. */
  account: AccountStatus | null;
  /** True until the first auth state (and the session call for a signed-in user) has resolved. */
  loading: boolean;
  /** Error from finishing a redirect sign-in or from the session call. */
  error: string | null;
  /** Ask the server again (after verifying the email or finishing onboarding). */
  refreshAccount: () => Promise<AccountStatus | null>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

const cacheKey = (uid: string) => `kosh.session.${uid}`;

function cached(uid: string): AccountStatus | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(cacheKey(uid)) ?? 'null') as AccountStatus | null;
    return v && typeof v.emailVerified === 'boolean' && typeof v.hasProfile === 'boolean'
      ? v
      : null;
  } catch {
    return null;
  }
}

/** Record the sign-in (once per browser session) and learn what the account still needs. */
async function startSession(u: User, force: boolean): Promise<AccountStatus> {
  const hit = force ? null : cached(u.uid);
  if (hit?.emailVerified && hit.hasProfile) return hit;
  const r = await api<AccountStatus>('/api/v1/session', { method: 'POST' });
  const status = { emailVerified: r.emailVerified, hasProfile: r.hasProfile };
  sessionStorage.setItem(cacheKey(u.uid), JSON.stringify(status));
  return status;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [account, setAccount] = useState<AccountStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const auth = clientAuth();
    // Only after a Google redirect: checking otherwise would load Google's helper on every page.
    if (sessionStorage.getItem(REDIRECT_PENDING_KEY)) {
      sessionStorage.removeItem(REDIRECT_PENDING_KEY);
      getRedirectResult(auth, browserPopupRedirectResolver).catch((e: unknown) =>
        setError(message(e)),
      );
    }
    return onAuthStateChanged(auth, async (u) => {
      if (u) {
        // BUG-029: until this sign-in is checked with the server, the app is "loading". Otherwise
        // the gate saw no user for a moment after sign-in and sent the user back to /sign-in.
        setLoading(true);
        try {
          // A cached sign-in can outlive its account (deleted, disabled, blocked or signed out
          // everywhere). Force one token refresh per page load so such sessions end here.
          await u.getIdToken(true);
          setAccount(await startSession(u, false));
        } catch (e) {
          const reason = sessionEndReason(e);
          if (reason) {
            sessionStorage.removeItem(cacheKey(u.uid));
            await fbSignOut(auth);
            setError(
              reason === 'blocked'
                ? 'This account is blocked.'
                : 'Your session ended. Please sign in again.',
            );
            return; // onAuthStateChanged fires again with null
          }
          setError(message(e));
        }
      } else {
        setAccount(null);
      }
      setUser(u);
      setLoading(false);
    });
  }, []);

  const refreshAccount = useCallback(async () => {
    const u = clientAuth().currentUser;
    if (!u) return null;
    await u.reload();
    await u.getIdToken(true); // picks up email_verified
    const status = await startSession(u, true);
    setAccount(status);
    return status;
  }, []);

  const value = useMemo<AuthState>(
    () => ({
      user,
      account,
      loading,
      error,
      refreshAccount,
      signOut: async () => {
        if (user) sessionStorage.removeItem(cacheKey(user.uid));
        await fbSignOut(clientAuth());
      },
    }),
    [user, account, loading, error, refreshAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

function message(e: unknown) {
  return e instanceof Error ? e.message : String(e);
}
