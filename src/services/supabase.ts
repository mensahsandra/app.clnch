import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env?.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env?.VITE_SUPABASE_ANON_KEY;

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('placeholder.supabase.co') &&
    supabaseAnonKey !== 'placeholder-anon-key'
);

if (!isSupabaseConfigured) {
  console.warn(
    'Supabase credentials not found. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your .env file.'
  );
}

export interface SafeStorageAdapter {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export function createSafeAuthStorage(
  getBackingStorage: () => SafeStorageAdapter | null = () =>
    typeof localStorage !== 'undefined' ? localStorage : null
): SafeStorageAdapter {
  const memoryFallback = new Map<string, string>();
  const fallbackKeys = new Set<string>();

  return {
    getItem: (key: string): string | null => {
      if (fallbackKeys.has(key)) {
        return memoryFallback.get(key) ?? null;
      }
      const backing = getBackingStorage();
      if (!backing) {
        return memoryFallback.get(key) ?? null;
      }
      try {
        const val = backing.getItem(key);
        if (val !== null) {
          return val;
        }
        // Key is genuinely absent in backing storage (e.g., cleared/signed out in another tab);
        // never resurrect a stale token from memoryFallback.
        memoryFallback.delete(key);
        return null;
      } catch {
        return memoryFallback.get(key) ?? null;
      }
    },
    setItem: (key: string, value: string): void => {
      const backing = getBackingStorage();
      if (!backing) {
        fallbackKeys.add(key);
        memoryFallback.set(key, value);
        return;
      }
      try {
        backing.setItem(key, value);
        fallbackKeys.delete(key);
        memoryFallback.delete(key);
      } catch {
        fallbackKeys.add(key);
        memoryFallback.set(key, value);
      }
    },
    removeItem: (key: string): void => {
      fallbackKeys.delete(key);
      memoryFallback.delete(key);
      const backing = getBackingStorage();
      if (!backing) return;
      try {
        backing.removeItem(key);
      } catch {
        /* ignore */
      }
    },
  };
}

const safeStorage = createSafeAuthStorage();

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key',
  {
    auth: {
      storage: safeStorage,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  }
);

function isTokenUnexpired(expiresAtSeconds?: number): boolean {
  if (!expiresAtSeconds) return true;
  return expiresAtSeconds * 1000 > Date.now() + 30_000;
}

export function createAccessTokenProvider(
  authClient: Pick<typeof supabase.auth, 'getSession' | 'refreshSession'>,
  configured: () => boolean = () => isSupabaseConfigured
) {
  let inFlightRefresh: Promise<string | null> | null = null;

  return async function getToken(forceRefresh = false): Promise<string | null> {
    if (!configured()) return null;

    try {
      if (!forceRefresh) {
        const {
          data: { session },
        } = await authClient.getSession();
        if (session?.access_token && isTokenUnexpired(session.expires_at)) {
          return session.access_token;
        }
      }

      if (!inFlightRefresh) {
        inFlightRefresh = (async () => {
          try {
            const { data: refreshed } = await authClient.refreshSession();
            return refreshed?.session?.access_token ?? null;
          } catch {
            return null;
          } finally {
            inFlightRefresh = null;
          }
        })();
      }

      return await inFlightRefresh;
    } catch {
      return null;
    }
  };
}

export const getValidAccessToken = createAccessTokenProvider(supabase.auth);
