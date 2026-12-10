import { createContext, useContext, useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import { supabase } from '../services/supabase';
import { analytics } from '../services/analytics';
import type { User, Session } from '@supabase/supabase-js';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  signUp: (email: string, password: string) => Promise<{ error: Error | null; needsConfirmation: boolean }>;
  signIn: (email: string, password: string) => Promise<{ error: Error | null }>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const USER_CACHE_KEY = 'clnch_active_user';
const SESSION_CACHE_KEY = 'clnch_active_session';

function getInitialUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getInitialSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(getInitialUser);
  const [session, setSession] = useState<Session | null>(getInitialSession);
  const [loading, setLoading] = useState(() => !getInitialUser());
  const isManualSignOutRef = useRef(false);

  const updateAuth = useCallback((s: Session | null, u: User | null) => {
    setSession(s);
    setUser((prev) => {
      if (
        prev &&
        u &&
        prev.id === u.id &&
        prev.email === u.email &&
        prev.updated_at === u.updated_at
      ) {
        return prev;
      }
      return u;
    });
    if (u?.id) {
      analytics.identifyUser(u.id);
    }
    try {
      if (u) {
        localStorage.setItem(USER_CACHE_KEY, JSON.stringify(u));
        if (s) {
          localStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(s));
        }
      } else {
        localStorage.removeItem(USER_CACHE_KEY);
        localStorage.removeItem(SESSION_CACHE_KEY);
      }
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (user?.id) {
      analytics.identifyUser(user.id);
    }
  }, [user?.id]);

  useEffect(() => {
    let isMounted = true;

    // 1. Fetch current session on mount
    supabase.auth
      .getSession()
      .then(({ data: { session: fetchedSession } }) => {
        if (!isMounted) return;
        if (fetchedSession) {
          updateAuth(fetchedSession, fetchedSession.user);
        } else {
          // If we already have a user in state/localStorage, preserve it!
          // NEVER wipe the session if getSession returns null in the iframe preview!
          setUser((curr) => curr || getInitialUser());
          setSession((curr) => curr || getInitialSession());
        }
        setLoading(false);
      })
      .catch((err) => {
        if (!isMounted) return;
        console.warn('Could not fetch Supabase session:', err);
        setLoading(false);
      });

    // 2. Listen to auth state changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (!isMounted) return;

      if (event === 'SIGNED_OUT') {
        // Only clear if manual sign-out was requested by the user
        if (isManualSignOutRef.current) {
          updateAuth(null, null);
          setLoading(false);
        }
      } else if (newSession) {
        updateAuth(newSession, newSession.user);
        setLoading(false);
      } else if (event === 'INITIAL_SESSION') {
        if (newSession) {
          updateAuth(newSession, newSession.user);
        }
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
    // needsConfirmation = signup succeeded but email confirmation is required before login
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
    isManualSignOutRef.current = true;
    updateAuth(null, null);
    try {
      await supabase.auth.signOut();
    } catch {
      /* ignore */
    } finally {
      isManualSignOutRef.current = false;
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
