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

const memoryStorage = new Map<string, string>();

const safeStorage = {
  getItem: (key: string): string | null => {
    try {
      const val = localStorage.getItem(key);
      if (val !== null) return val;
    } catch {
      /* ignore */
    }
    return memoryStorage.get(key) ?? null;
  },
  setItem: (key: string, value: string): void => {
    memoryStorage.set(key, value);
    try {
      localStorage.setItem(key, value);
    } catch {
      /* ignore */
    }
  },
  removeItem: (key: string): void => {
    memoryStorage.delete(key);
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  },
};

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

export async function getValidAccessToken(forceRefresh = false): Promise<string | null> {
  try {
    if (!forceRefresh) {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.access_token && isTokenUnexpired(session.expires_at)) {
        return session.access_token;
      }
    }

    const { data: refreshed } = await supabase.auth.refreshSession();
    if (refreshed.session?.access_token) {
      return refreshed.session.access_token;
    }
  } catch {
    // Fall through to cached session check below
  }

  try {
    const raw = localStorage.getItem('clnch_active_session');
    if (raw) {
      const cached = JSON.parse(raw) as {
        access_token?: string;
        refresh_token?: string;
        expires_at?: number;
      };
      if (cached.refresh_token) {
        try {
          const { data } = await supabase.auth.refreshSession({
            refresh_token: cached.refresh_token,
          });
          if (data.session?.access_token) {
            return data.session.access_token;
          }
        } catch {
          /* ignore */
        }
      }
      if (!forceRefresh && cached.access_token && isTokenUnexpired(cached.expires_at)) {
        return cached.access_token;
      }
    }
  } catch {
    /* ignore */
  }

  return null;
}
