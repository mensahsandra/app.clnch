import { supabase } from './supabase';

export type CaptureMediaType = 'link' | 'screenshot' | 'document' | 'note' | 'conversation';

export interface StoredCaptureMeta {
  id: string;
  sessionId?: string;
  opportunityId?: string;
  captureType: CaptureMediaType;
  title?: string;
  reason?: string;
  summary?: string;
  sourceLabel?: string;
  sourceUrl?: string;
  thumbnailDataUrl?: string;
  fileName?: string;
  fileType?: string;
  fileSize?: string;
  threadLabel?: string;
  providerLabel?: string;
  createdAt: string;
}

const META_STORAGE_PREFIX = 'clnch_capture_meta_v1:';
const BOOKMARK_STORAGE_PREFIX = 'clnch_capture_bookmarks_v1:';
const ARCHIVE_STORAGE_PREFIX = 'clnch_capture_archived_v1:';

function userScope(userId?: string | null): string {
  return userId && userId.trim() ? userId.trim() : 'anon';
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore storage quota errors */
  }
}

export function getStoredCaptureMetaMap(userId?: string | null): Record<string, StoredCaptureMeta> {
  return readJson<Record<string, StoredCaptureMeta>>(
    `${META_STORAGE_PREFIX}${userScope(userId)}`,
    {}
  );
}

export function saveStoredCaptureMeta(
  userId: string | null | undefined,
  meta: StoredCaptureMeta
): void {
  const key = `${META_STORAGE_PREFIX}${userScope(userId)}`;
  const map = getStoredCaptureMetaMap(userId);
  const safeMeta: StoredCaptureMeta = {
    ...meta,
    // Keep stored thumbnails bounded so localStorage remains fast and resilient
    thumbnailDataUrl:
      meta.thumbnailDataUrl && meta.thumbnailDataUrl.length <= 240_000
        ? meta.thumbnailDataUrl
        : undefined,
  };
  map[meta.id] = safeMeta;
  if (meta.sessionId) {
    map[`sess-${meta.sessionId}`] = safeMeta;
  }
  if (meta.opportunityId) {
    map[`opp-${meta.opportunityId}`] = safeMeta;
  }
  writeJson(key, map);
}

export function getBookmarkedCaptureIds(userId?: string | null): Set<string> {
  const list = readJson<string[]>(`${BOOKMARK_STORAGE_PREFIX}${userScope(userId)}`, []);
  return new Set(Array.isArray(list) ? list : []);
}

export function toggleBookmarkedCaptureId(
  userId: string | null | undefined,
  captureId: string
): Set<string> {
  const next = getBookmarkedCaptureIds(userId);
  if (next.has(captureId)) {
    next.delete(captureId);
  } else {
    next.add(captureId);
  }
  writeJson(`${BOOKMARK_STORAGE_PREFIX}${userScope(userId)}`, Array.from(next));
  return next;
}

export function getArchivedCaptureIds(userId?: string | null): Set<string> {
  const list = readJson<string[]>(`${ARCHIVE_STORAGE_PREFIX}${userScope(userId)}`, []);
  return new Set(Array.isArray(list) ? list : []);
}

export function archiveLocalCaptureId(
  userId: string | null | undefined,
  captureId: string
): Set<string> {
  const next = getArchivedCaptureIds(userId);
  next.add(captureId);
  writeJson(`${ARCHIVE_STORAGE_PREFIX}${userScope(userId)}`, Array.from(next));
  return next;
}

/**
 * Searches saved conversation excerpts in Supabase so queries can match what a user remembers
 * even if that phrase only exists inside the saved capture transcript.
 */
export async function searchCaptureTranscriptMatches(
  query: string
): Promise<Set<string>> {
  const clean = query.trim();
  if (clean.length < 2) return new Set();

  try {
    const { data, error } = await supabase
      .from('application_answers')
      .select('session_id')
      .ilike('content', `%${clean}%`)
      .limit(50);

    if (error || !Array.isArray(data)) return new Set();
    return new Set(
      data
        .map((row) => row.session_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0)
    );
  } catch {
    return new Set();
  }
}

export function inferDomainFromUrl(rawUrl?: string): string | undefined {
  if (!rawUrl) return undefined;
  try {
    const clean = rawUrl.startsWith('http') ? rawUrl : `https://${rawUrl}`;
    return new URL(clean).hostname.replace(/^www\./, '');
  } catch {
    return undefined;
  }
}
