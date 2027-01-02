import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import type { Session, User } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

WebBrowser.maybeCompleteAuthSession();

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  configured: boolean;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signUpWithPassword: (email: string, password: string) => Promise<void>;
  sendMagicLink: (email: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

async function consumeAuthUrl(url: string | null): Promise<void> {
  if (!url) return;
  const parsed = Linking.parse(url);
  const params = { ...(parsed.queryParams || {}) } as Record<string, string>;
  const hash = url.split('#')[1];
  if (hash) {
    for (const part of hash.split('&')) {
      const [key, value] = part.split('=');
      if (key && value) params[decodeURIComponent(key)] = decodeURIComponent(value);
    }
  }
  if (params.access_token && params.refresh_token) {
    await supabase.auth.setSession({
      access_token: params.access_token,
      refresh_token: params.refresh_token,
    });
    return;
  }
  if (params.code) {
    await supabase.auth.exchangeCodeForSession(params.code);
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      setLoading(false);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next);
      setLoading(false);
    });
    void Linking.getInitialURL().then((url) => consumeAuthUrl(url));
    const sub = Linking.addEventListener('url', ({ url }) => {
      void consumeAuthUrl(url);
    });
    return () => {
      mounted = false;
      data.subscription.unsubscribe();
      sub.remove();
    };
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user: session?.user ?? null,
      session,
      loading,
      configured: isSupabaseConfigured,
      async signInWithPassword(email, password) {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
      },
      async signUpWithPassword(email, password) {
        const { error } = await supabase.auth.signUp({ email: email.trim(), password });
        if (error) throw error;
      },
      async sendMagicLink(email) {
        const redirectTo = Linking.createURL('auth/callback');
        const { error } = await supabase.auth.signInWithOtp({
          email: email.trim(),
          options: { emailRedirectTo: redirectTo },
        });
        if (error) throw error;
      },
      async signInWithGoogle() {
        if (process.env.EXPO_PUBLIC_GOOGLE_AUTH_ENABLED !== 'true') {
          throw new Error('Google sign-in is off. Set EXPO_PUBLIC_GOOGLE_AUTH_ENABLED=true after enabling Google in Supabase.');
        }
        const redirectTo = Linking.createURL('auth/callback');
        const { data, error } = await supabase.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo, skipBrowserRedirect: true },
        });
        if (error) throw error;
        if (!data.url) throw new Error('Google sign-in did not return a URL.');
        const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
        if (result.type === 'success') await consumeAuthUrl(result.url);
      },
      async signOut() {
        const { error } = await supabase.auth.signOut({ scope: 'local' });
        if (error) throw error;
      },
    }),
    [session, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}
