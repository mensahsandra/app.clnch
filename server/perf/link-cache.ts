import { getPrivilegedSupabaseClient } from '../agent/supabase-client.ts';
import { normalizeOpportunityUrl } from '../extraction/urls.ts';

export const LINK_CACHE_TTL_MS = Number(process.env.LINK_CACHE_TTL_MS || 6 * 60 * 60 * 1000);

export interface CachedLink {
  url: string;
  normalizedUrl: string;
  title?: string;
  markdown: string;
  fetchedAt: string;
}

const memoryCache = new Map<string, CachedLink & { expiresAt: number }>();

export function resetLinkCacheForTesting(): void {
  memoryCache.clear();
}

function cacheKey(userId: string, url: string): string {
  return `${userId}:${normalizeOpportunityUrl(url)}`;
}

export async function readLinkCache(userId: string, url: string): Promise<CachedLink | null> {
  const key = cacheKey(userId, url);
  const local = memoryCache.get(key);
  if (local && local.expiresAt > Date.now()) {
    return local;
  }
  const db = getPrivilegedSupabaseClient();
  if (!db) return null;
  const { data } = await db
    .from('link_log')
    .select('url, normalized_url, fetched_title, fetched_markdown, fetched_at, cache_expires_at')
    .eq('user_id', userId)
    .eq('normalized_url', normalizeOpportunityUrl(url))
    .maybeSingle();
  if (!data?.fetched_markdown || !data.cache_expires_at) return null;
  if (new Date(data.cache_expires_at).getTime() <= Date.now()) return null;
  return {
    url: data.url,
    normalizedUrl: data.normalized_url,
    title: data.fetched_title || undefined,
    markdown: data.fetched_markdown,
    fetchedAt: data.fetched_at,
  };
}

export async function writeLinkCache(input: {
  userId: string;
  url: string;
  title?: string;
  markdown: string;
}): Promise<void> {
  const normalizedUrl = normalizeOpportunityUrl(input.url);
  const fetchedAt = new Date().toISOString();
  const expiresAt = new Date(Date.now() + LINK_CACHE_TTL_MS).toISOString();
  memoryCache.set(cacheKey(input.userId, input.url), {
    url: input.url,
    normalizedUrl,
    title: input.title,
    markdown: input.markdown.slice(0, 24_000),
    fetchedAt,
    expiresAt: Date.now() + LINK_CACHE_TTL_MS,
  });
  const db = getPrivilegedSupabaseClient();
  if (!db) return;
  await db.from('link_log').upsert(
    {
      user_id: input.userId,
      url: input.url,
      normalized_url: normalizedUrl,
      title: input.title || null,
      fetched_title: input.title || null,
      fetched_markdown: input.markdown.slice(0, 24_000),
      fetched_at: fetchedAt,
      cache_expires_at: expiresAt,
      last_seen_at: fetchedAt,
    },
    { onConflict: 'user_id,normalized_url' },
  );
}
