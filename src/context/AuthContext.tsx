import { createContext, useContext, useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import { supabase, isSupabaseConfigured, warnIfSessionTimingIssue } from '../services/supabase';
import { analytics } from '../services/analytics';
import type { SupabaseClient, User, Session } from '@supabase/supabase-js';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signUp: (email: string, password: string) => Promise<{ error: Error | null; needsConfirmation: boolean }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const USER_CACHE_KEY = 'clnch_active_user';
export const SESSION_CACHE_KEY = 'clnch_active_session';

export interface AuthStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

type AuthErrorLike = {
  name?: string;
  code?: string;
  status?: number;
  message?: string;
} | null | undefined;

const DEFINITIVE_AUTH_INVALID_CODES = new Set([
  'session_not_found',
  'session_expired',
  'bad_jwt',
  'jwt_expired',
  'user_not_found',
  'user_banned',
  'refresh_token_not_found',
  'refresh_token_already_used',
  'invalid_grant',
  'invalid_jwt',
  'no_authorization',
]);

function getDefaultAuthStorage(): AuthStorageLike | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function clearStaleAuthCache(storage: AuthStorageLike | null = getDefaultAuthStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(USER_CACHE_KEY);
    storage.removeItem(SESSION_CACHE_KEY);
  } catch {
    /* ignore */
  }
}

export function writeAuthCacheMirror(
  session: Session | null,
  user: User | null,
  storage: AuthStorageLike | null = getDefaultAuthStorage()
): void {
  if (!storage) return;
  try {
    if (user && session?.access_token) {
      storage.setItem(USER_CACHE_KEY, JSON.stringify(user));
      storage.setItem(SESSION_CACHE_KEY, JSON.stringify(session));
    } else {
      clearStaleAuthCache(storage);
    }
  } catch {
    /* ignore */
  }
}

export function isAuthInvalidError(err: AuthErrorLike): boolean {
  if (!err) return false;
  if (err.status === 401 || err.status === 403) return true;
  const code = String(err.code || '').toLowerCase();
  if (code && DEFINITIVE_AUTH_INVALID_CODES.has(code)) return true;
  const msg = String(err.message || '').toLowerCase();
  return (
    msg.includes('invalid jwt') ||
    msg.includes('jwt expired') ||
    msg.includes('token is expired') ||
    msg.includes('invalid token') ||
    msg.includes('invalid refresh token') ||
    msg.includes('refresh token not found') ||
    msg.includes('refresh token already used') ||
    msg.includes('session from session_id claim') ||
    msg.includes('user from sub claim') ||
    msg.includes('auth session missing') ||
    msg.includes('missing sub claim') ||
    msg.includes('user is banned') ||
    msg.includes('unauthorized')
  );
}

export function isTransientAuthError(err: AuthErrorLike): boolean {
  if (!err) return false;
  if (err.name === 'AuthRetryableFetchError') return true;
  if (typeof err.status === 'number' && (err.status === 0 || err.status === 429 || err.status >= 500)) {
    return true;
  }
  const msg = String(err.message || '').toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('fetch failed') ||
    msg.includes('network') ||
    msg.includes('timeout') ||
    msg.includes('aborted') ||
    msg.includes('load failed') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('temporarily unavailable')
  );
}

export function shouldDiscardStaleAuthResult(
  startedEpoch: number,
  currentEpoch: number
): boolean {
  return currentEpoch !== startedEpoch;
}

/**
 * Verifies authentication strictly from Supabase's live session & auth API.
 * Stale `clnch_active_user` / `clnch_active_session` cache NEVER establishes an authenticated session
 * and is actively cleared whenever Supabase reports no valid session.
 * Transient errors never call `signOut()`, and a rejected access token gets one `refreshSession()`
 * attempt before concluding the session is revoked.
 */
export async function resolveVerifiedAuthSession(
  client: Pick<SupabaseClient, 'auth'>,
  storage: AuthStorageLike | null = getDefaultAuthStorage(),
  isConfigured = true
): Promise<{ session: Session | null; user: User | null }> {
  if (!isConfigured) {
    clearStaleAuthCache(storage);
    return { session: null, user: null };
  }

  try {
    const sessionRes = await client.auth.getSession();
    let activeSession = sessionRes?.data?.session ?? null;

    if (!activeSession || !activeSession.user || !activeSession.access_token) {
      clearStaleAuthCache(storage);
      return { session: null, user: null };
    }

    let attemptedRefresh = false;
    const expiresAtMs = activeSession.expires_at ? activeSession.expires_at * 1000 : null;
    if (expiresAtMs !== null && expiresAtMs <= Date.now() + 10_000) {
      const tokenStillUnexpired = expiresAtMs > Date.now();
      if (typeof client.auth.refreshSession === 'function') {
        attemptedRefresh = true;
        try {
          const refreshed = await client.auth.refreshSession();
          if (refreshed?.data?.session?.user && refreshed.data.session.access_token) {
            activeSession = refreshed.data.session;
          } else if (refreshed?.error && isTransientAuthError(refreshed.error) && tokenStillUnexpired) {
            // Transient network error during proactive refresh while access token is still unexpired:
            // preserve the Supabase session without destroying the stored refresh token.
          } else {
            clearStaleAuthCache(storage);
            return { session: null, user: null };
          }
        } catch (err) {
          if (isTransientAuthError(err as AuthErrorLike) && tokenStillUnexpired) {
            // Keep unexpired session on transient refresh failure.
          } else {
            clearStaleAuthCache(storage);
            return { session: null, user: null };
          }
        }
      } else if (!tokenStillUnexpired) {
        clearStaleAuthCache(storage);
        return { session: null, user: null };
      }
    }

    if (typeof client.auth.getUser === 'function') {
      try {
        const userRes = await client.auth.getUser(activeSession.access_token);
        if (userRes?.data?.user) {
          writeAuthCacheMirror(activeSession, userRes.data.user, storage);
          return { session: activeSession, user: userRes.data.user };
        }
        if (userRes?.error && isAuthInvalidError(userRes.error)) {
          // Try a single refresh recovery before signing out in case the access token was just
          // rotated or slightly skewed.
          if (!attemptedRefresh && typeof client.auth.refreshSession === 'function') {
            try {
              const refreshed = await client.auth.refreshSession();
              const nextSession = refreshed?.data?.session ?? null;
              if (nextSession?.user && nextSession.access_token) {
                try {
                  const reverify = await client.auth.getUser(nextSession.access_token);
                  if (reverify?.data?.user) {
                    writeAuthCacheMirror(nextSession, reverify.data.user, storage);
                    return { session: nextSession, user: reverify.data.user };
                  }
                  if (reverify?.error && isAuthInvalidError(reverify.error)) {
                    clearStaleAuthCache(storage);
                    await client.auth.signOut({ scope: 'local' }).catch(() => {});
                    return { session: null, user: null };
                  }
                } catch {
                  // Transient error re-verifying fresh session returned by refreshSession.
                }
                writeAuthCacheMirror(nextSession, nextSession.user, storage);
                return { session: nextSession, user: nextSession.user };
              }
              if (refreshed?.error && isTransientAuthError(refreshed.error)) {
                // Do NOT call signOut() on a transient refresh error — preserve the refresh token.
                clearStaleAuthCache(storage);
                return { session: null, user: null };
              }
            } catch (refreshErr) {
              if (isTransientAuthError(refreshErr as AuthErrorLike)) {
                clearStaleAuthCache(storage);
                return { session: null, user: null };
              }
            }
          }

          clearStaleAuthCache(storage);
          await client.auth.signOut({ scope: 'local' }).catch(() => {});
          return { session: null, user: null };
        }
      } catch {
        // Transient network hiccup on getUser with an unexpired Supabase session token:
        // preserve verified Supabase session object without trusting clnch_active_user cache.
      }
    }

    writeAuthCacheMirror(activeSession, activeSession.user, storage);
    return { session: activeSession, user: activeSession.user };
  } catch {
    clearStaleAuthCache(storage);
    return { session: null, user: null };
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  // Never trust localStorage cached user on mount; wait for Supabase session verification.
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  const authEpochRef = useRef(0);
  const activeSessionRef = useRef<Session | null>(null);

  const updateAuth = useCallback((s: Session | null, u: User | null) => {
    const validSession = s && u && s.access_token ? s : null;
    const validUser = validSession ? u : null;

    if (validSession?.access_token) {
      warnIfSessionTimingIssue(validSession.access_token);
    }

    activeSessionRef.current = validSession;
    setSession((prev) => {
      if (
        prev &&
        validSession &&
        prev.access_token === validSession.access_token &&
        prev.expires_at === validSession.expires_at
      ) {
        return prev;
      }
      return validSession;
    });
    setUser((prev) => {
      if (
        prev &&
        validUser &&
        prev.id === validUser.id &&
        prev.email === validUser.email &&
        (prev.app_metadata?.role ?? null) === (validUser.app_metadata?.role ?? null) &&
        (prev.user_metadata?.onboarding_completed ?? null) ===
          (validUser.user_metadata?.onboarding_completed ?? null)
      ) {
        return prev;
      }
      return validUser;
    });

    if (validUser?.id) {
      analytics.identifyUser(validUser.id);
    }
    writeAuthCacheMirror(validSession, validUser);
  }, []);

  useEffect(() => {
    if (user?.id) {
      analytics.identifyUser(user.id);
    }
  }, [user?.id]);

  useEffect(() => {
    let isMounted = true;
    const startEpoch = authEpochRef.current;

    void resolveVerifiedAuthSession(supabase, getDefaultAuthStorage(), isSupabaseConfigured)
      .then(({ session: verifiedSession, user: verifiedUser }) => {
        if (!isMounted) return;
        // Ignore stale verification results if a newer sign-in/sign-out/refresh event already landed.
        if (shouldDiscardStaleAuthResult(startEpoch, authEpochRef.current)) {
          setLoading(false);
          return;
        }
        if (!verifiedSession && activeSessionRef.current) {
          setLoading(false);
          return;
        }
        updateAuth(verifiedSession, verifiedUser);
        setLoading(false);
      })
      .catch((err) => {
        if (!isMounted) return;
        console.warn('Could not verify Supabase session:', err);
        if (shouldDiscardStaleAuthResult(startEpoch, authEpochRef.current)) {
          setLoading(false);
          return;
        }
        updateAuth(null, null);
        setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (!isMounted) return;

      if (event === 'SIGNED_OUT') {
        authEpochRef.current += 1;
        updateAuth(null, null);
        setLoading(false);
        return;
      }

      if (newSession?.user && newSession?.access_token) {
        authEpochRef.current += 1;
        updateAuth(newSession, newSession.user);
        setLoading(false);
        return;
      }

      if (event === 'INITIAL_SESSION') {
        if (
          shouldDiscardStaleAuthResult(startEpoch, authEpochRef.current) ||
          activeSessionRef.current
        ) {
          setLoading(false);
          return;
        }
        updateAuth(null, null);
        setLoading(false);
      }
    });

    return () => {
      isMounted = false;
      subscription.unsubscribe();
    };
  }, [updateAuth]);

  const signUp = useCallback(async (email: string, password: string) => {
    analytics.trackAuthEvent('sign_up_submitted', { method: 'email_password' });
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) {
      analytics.trackAuthEvent('auth_failed', { mode: 'sign_up', method: 'email_password' });
      analytics.trackError('auth_sign_up', error);
    } else if (data?.session) {
      authEpochRef.current += 1;
      updateAuth(data.session, data.session.user);
      analytics.trackAuthEvent('sign_up_succeeded', { method: 'email_password' });
    } else {
      analytics.trackAuthEvent('sign_up_confirmation_required', { method: 'email_password' });
    }
    const needsConfirmation = !error && !data.session;
    return { error: error as Error | null, needsConfirmation };
  }, [updateAuth]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      analytics.trackAuthEvent('auth_failed', { mode: 'sign_in', method: 'email_password' });
      analytics.trackError('auth_sign_in', error);
    } else if (data?.session) {
      authEpochRef.current += 1;
      updateAuth(data.session, data.session.user);
      analytics.trackAuthEvent('sign_in_succeeded', { method: 'email_password' });
    }
    return { error: error as Error | null };
  }, [updateAuth]);

  const signOut = useCallback(async () => {
    authEpochRef.current += 1;
    analytics.trackAuthEvent('signed_out');
    analytics.resetIdentity();
    updateAuth(null, null);
    try {
      await supabase.auth.signOut({ scope: 'local' });
    } catch {
      /* ignore */
    }
  }, [updateAuth]);

  return (
    <AuthContext.Provider value={{ user, session, loading, signUp, signIn, signOut }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
