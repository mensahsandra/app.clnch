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

export interface JwtTimingDiagnostics {
  iat: number;
  exp: number;
  jwtLifetimeSec: number;
  clockDiffMin: number;
  expiresInSec: number;
}

export function inspectJwtTiming(
  accessToken?: string | null,
  nowMs: number = Date.now()
): JwtTimingDiagnostics | null {
  if (!accessToken || typeof accessToken !== 'string') return null;
  const parts = accessToken.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const decoded =
      typeof atob === 'function'
        ? atob(padded)
        : Buffer.from(padded, 'base64').toString('utf8');
    const payload = JSON.parse(decoded) as { iat?: number; exp?: number };
    if (typeof payload.iat !== 'number' || typeof payload.exp !== 'number') {
      return null;
    }
    return {
      iat: payload.iat,
      exp: payload.exp,
      jwtLifetimeSec: payload.exp - payload.iat,
      clockDiffMin: Math.round((nowMs - payload.iat * 1000) / 60_000),
      expiresInSec: Math.round((payload.exp * 1000 - nowMs) / 1000),
    };
  } catch {
    return null;
  }
}

let warnedTimingIssue = false;

export function warnIfSessionTimingIssue(accessToken?: string | null): void {
  if (warnedTimingIssue) return;
  const timing = inspectJwtTiming(accessToken);
  if (!timing) return;
  if (timing.jwtLifetimeSec <= 120) {
    warnedTimingIssue = true;
    console.warn(
      `[Auth] JWT expiry limit is very short (${timing.jwtLifetimeSec}s). Set Supabase Auth → Sessions → JWT expiry limit to 3600s to prevent refresh loops.`
    );
  } else if (timing.expiresInSec <= 90 && Math.abs(timing.clockDiffMin) >= 5) {
    warnedTimingIssue = true;
    console.warn(
      `[Auth] Device clock appears off by ~${timing.clockDiffMin} min relative to auth server UTC time (local remaining: ${timing.expiresInSec}s of ${timing.jwtLifetimeSec}s). Sync your device Date & Time automatically.`
    );
  }
}

const refreshTimestampsMs: number[] = [];
let warnedRefreshStorm = false;

function createObservedAuthFetch(): typeof fetch | undefined {
  if (typeof globalThis.fetch !== 'function') return undefined;
  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const response = await globalThis.fetch(input, init);
    try {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
          ? input.toString()
          : input.url;
      if (url.includes('/auth/v1/token') && url.includes('grant_type=refresh_token')) {
        const nowMs = Date.now();
        refreshTimestampsMs.push(nowMs);
        while (refreshTimestampsMs.length > 0 && nowMs - refreshTimestampsMs[0] > 10_000) {
          refreshTimestampsMs.shift();
        }
        if (
          !warnedRefreshStorm &&
          (refreshTimestampsMs.length >= 3 || response.status === 429)
        ) {
          warnedRefreshStorm = true;
          let timing: JwtTimingDiagnostics | null = null;
          if (response.ok) {
            const cloned = response.clone();
            const body = (await cloned.json().catch(() => null)) as {
              access_token?: string;
            } | null;
            timing = inspectJwtTiming(body?.access_token, nowMs);
          }
          console.warn('[Auth] Rapid token refresh activity detected', {
            recentRefreshCount10s: refreshTimestampsMs.length,
            status: response.status,
            ...(timing
              ? {
                  jwtLifetimeSec: timing.jwtLifetimeSec,
                  clockDiffMin: timing.clockDiffMin,
                  expiresInSec: timing.expiresInSec,
                }
              : {}),
          });
        }
      }
    } catch {
      /* never interfere with auth network calls */
    }
    return response;
  };
}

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
    global: {
      fetch: createObservedAuthFetch(),
    },
  }
);

function isTokenUnexpired(expiresAtSeconds?: number): boolean {
  if (!expiresAtSeconds) return true;
  return expiresAtSeconds * 1000 > Date.now() + 30_000;
}

const MIN_REFRESH_COOLDOWN_MS = 15_000;
const FAILED_REFRESH_BACKOFF_MS = 5_000;

export function createAccessTokenProvider(
  authClient: Pick<typeof supabase.auth, 'getSession' | 'refreshSession'>,
  configured: () => boolean = () => isSupabaseConfigured,
  now: () => number = () => Date.now()
) {
  let inFlightRefresh: Promise<string | null> | null = null;
  let lastRefreshedAtMs = 0;
  let lastRefreshedToken: string | null = null;
  let lastRefreshFailedAtMs = 0;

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
      } else if (
        lastRefreshedToken &&
        now() - lastRefreshedAtMs < MIN_REFRESH_COOLDOWN_MS
      ) {
        // Prevent serial 401 -> forceRefresh storms from rotating refresh tokens repeatedly.
        return lastRefreshedToken;
      }

      if (
        lastRefreshFailedAtMs > 0 &&
        now() - lastRefreshFailedAtMs < FAILED_REFRESH_BACKOFF_MS
      ) {
        return null;
      }

      if (!inFlightRefresh) {
        inFlightRefresh = (async () => {
          try {
            const { data: refreshed } = await authClient.refreshSession();
            const token = refreshed?.session?.access_token ?? null;
            if (token) {
              lastRefreshedToken = token;
              lastRefreshedAtMs = now();
              lastRefreshFailedAtMs = 0;
            } else {
              lastRefreshFailedAtMs = now();
            }
            return token;
          } catch {
            lastRefreshFailedAtMs = now();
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
