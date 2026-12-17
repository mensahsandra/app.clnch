import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { supabase, isSupabaseConfigured } from '../services/supabase';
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

function isAuthInvalidError(err: { status?: number; message?: string } | null | undefined): boolean {
  if (!err) return false;
  if (err.status === 401 || err.status === 403) return true;
  const msg = String(err.message || '').toLowerCase();
  return (
    msg.includes('invalid') ||
    msg.includes('expired') ||
    msg.includes('jwt') ||
    msg.includes('session') ||
    msg.includes('not found') ||
    msg.includes('sub claim') ||
    msg.includes('unauthorized')
  );
}

/**
 * Verifies authentication strictly from Supabase's live session & auth API.
 * Stale `clnch_active_user` / `clnch_active_session` cache NEVER establishes an authenticated session
 * and is actively cleared whenever Supabase reports no valid session.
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

    const expiresAtMs = activeSession.expires_at ? activeSession.expires_at * 1000 : null;
    if (expiresAtMs !== null && expiresAtMs <= Date.now() + 10_000) {
      try {
        const refreshed = await client.auth.refreshSession();
        if (refreshed?.error || !refreshed?.data?.session?.user) {
          clearStaleAuthCache(storage);
          return { session: null, user: null };
        }
        activeSession = refreshed.data.session;
      } catch {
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
          clearStaleAuthCache(storage);
          await client.auth.signOut().catch(() => {});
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

  const updateAuth = useCallback((s: Session | null, u: User | null) => {
    const validSession = s && u && s.access_token ? s : null;
    const validUser = validSession ? u : null;

    setSession(validSession);
    setUser((prev) => {
      if (
        prev &&
        validUser &&
        prev.id === validUser.id &&
        prev.email === validUser.email &&
        prev.updated_at === validUser.updated_at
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

    void resolveVerifiedAuthSession(supabase, getDefaultAuthStorage(), isSupabaseConfigured)
      .then(({ session: verifiedSession, user: verifiedUser }) => {
        if (!isMounted) return;
        updateAuth(verifiedSession, verifiedUser);
        setLoading(false);
      })
      .catch((err) => {
        if (!isMounted) return;
        console.warn('Could not verify Supabase session:', err);
        updateAuth(null, null);
        setLoading(false);
      });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (!isMounted) return;

      if (event === 'SIGNED_OUT') {
        updateAuth(null, null);
        setLoading(false);
        return;
      }

      if (newSession?.user && newSession?.access_token) {
        updateAuth(newSession, newSession.user);
        setLoading(false);
        return;
      }

      if (event === 'INITIAL_SESSION') {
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
      updateAuth(data.session, data.session.user);
      analytics.trackAuthEvent('sign_in_succeeded', { method: 'email_password' });
    }
    return { error: error as Error | null };
  }, [updateAuth]);

  const signOut = useCallback(async () => {
    analytics.trackAuthEvent('signed_out');
    analytics.resetIdentity();
    updateAuth(null, null);
    try {
      await supabase.auth.signOut();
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
