import { getPrivilegedSupabaseClient } from '../supabase-client.ts';
import { normalizeOpportunityUrl } from '../../extraction/urls.ts';
import type { HandoffRecord, HandoffStatus, StoryRecord } from './types.ts';

const memoryStories = new Map<string, StoryRecord[]>();
const memoryHandoffs = new Map<string, HandoffRecord[]>();
const memoryLinks = new Map<string, Array<{ normalized_url: string; url: string; title?: string }>>();

export function resetHelperMemoryForTesting(): void {
  memoryStories.clear();
  memoryHandoffs.clear();
  memoryLinks.clear();
}

function client() {
  return getPrivilegedSupabaseClient();
}

export async function searchOpportunities(userId: string, query: string) {
  const db = client();
  if (!db) return [];
  const { data } = await db
    .from('opportunities')
    .select('id, title, programme, organization, link, tracker_status, tracker_date, deadline_verified, user_reason')
    .eq('user_id', userId)
    .limit(40);
  const needle = query.trim().toLowerCase();
  return (data || []).filter((row) => {
    if (!needle) return true;
    return [row.title, row.programme, row.organization, row.link, row.user_reason]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(needle);
  });
}

export async function searchHistory(userId: string, query: string) {
  const db = client();
  if (!db) return [];
  const { data, error } = await db.rpc('search_user_history', {
    p_user_id: userId,
    p_query: query,
    p_limit: 20,
  });
  if (error || !data) return [];
  return data;
}

export async function readOwnedFile(userId: string, captureId: string) {
  const db = client();
  if (!db) return null;
  const { data } = await db
    .from('captures')
    .select('id, title, raw_content, file_name, source_url, user_reason, captured_at, user_id')
    .eq('id', captureId)
    .eq('user_id', userId)
    .maybeSingle();
  return data || null;
}

export async function listStories(userId: string): Promise<StoryRecord[]> {
  const db = client();
  if (!db) return memoryStories.get(userId) || [];
  const { data } = await db.from('helper_stories').select('*').eq('user_id', userId).order('updated_at', { ascending: false });
  return (data || []) as StoryRecord[];
}

export async function upsertStory(
  userId: string,
  input: Partial<StoryRecord> & { title: string; confirm?: boolean; user_reason?: string },
): Promise<StoryRecord> {
  if (input.confirm === true && !(input.user_reason || '').trim()) {
    throw new Error('A reason is required before a story is confirmed.');
  }
  const row: StoryRecord = {
    id: input.id || crypto.randomUUID(),
    user_id: userId,
    title: input.title.trim(),
    situation: input.situation || null,
    task: input.task || null,
    action: input.action || null,
    result: input.result || null,
    profile_fact_refs: Array.isArray(input.profile_fact_refs) ? input.profile_fact_refs : [],
    confirmed: input.confirm === true,
    user_reason: input.confirm === true ? (input.user_reason || '').trim() : null,
  };
  const db = client();
  if (!db) {
    const list = memoryStories.get(userId) || [];
    memoryStories.set(userId, [row, ...list.filter((item) => item.id !== row.id)]);
    return row;
  }
  const { data, error } = await db.from('helper_stories').upsert(row).select('*').single();
  if (error || !data) throw new Error(error?.message || 'Could not save story.');
  return data as StoryRecord;
}

export async function logLink(userId: string, url: string, title?: string, opportunityId?: string) {
  const normalized = normalizeOpportunityUrl(url);
  const db = client();
  if (!db) {
    const list = memoryLinks.get(userId) || [];
    const existing = list.find((item) => item.normalized_url === normalized);
    if (existing) return { ...existing, duplicate: true };
    const row = { normalized_url: normalized, url, title };
    memoryLinks.set(userId, [row, ...list]);
    return { ...row, duplicate: false };
  }
  const { data: existing } = await db
    .from('link_log')
    .select('*')
    .eq('user_id', userId)
    .eq('normalized_url', normalized)
    .maybeSingle();
  if (existing) {
    await db.from('link_log').update({ last_seen_at: new Date().toISOString() }).eq('id', existing.id);
    return { ...existing, duplicate: true };
  }
  const { data } = await db
    .from('link_log')
    .insert({ user_id: userId, url, normalized_url: normalized, title: title || null, opportunity_id: opportunityId || null })
    .select('*')
    .single();
  return { ...(data || { url, normalized_url: normalized }), duplicate: false };
}

export async function createHandoff(input: {
  userId: string;
  fromHelper: string;
  toHelper: string;
  payload: Record<string, unknown>;
  contextRefs?: Record<string, unknown>;
  reason: string;
}): Promise<HandoffRecord> {
  const now = new Date().toISOString();
  const row: HandoffRecord = {
    id: crypto.randomUUID(),
    user_id: input.userId,
    from_helper: input.fromHelper,
    to_helper: input.toHelper,
    payload: input.payload,
    context_refs: input.contextRefs || {},
    reason: input.reason,
    status: 'queued',
    result: null,
    created_at: now,
    updated_at: now,
  };
  const db = client();
  if (!db) {
    const list = memoryHandoffs.get(input.userId) || [];
    memoryHandoffs.set(input.userId, [row, ...list]);
    return row;
  }
  const { data, error } = await db.from('helper_handoffs').insert(row).select('*').single();
  if (error || !data) throw new Error(error?.message || 'Could not create handoff.');
  return data as HandoffRecord;
}

export async function listHandoffs(userId: string): Promise<HandoffRecord[]> {
  const db = client();
  if (!db) return memoryHandoffs.get(userId) || [];
  const { data } = await db
    .from('helper_handoffs')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(30);
  return (data || []) as HandoffRecord[];
}

export async function updateHandoffStatus(
  userId: string,
  id: string,
  status: HandoffStatus,
  result?: Record<string, unknown>,
): Promise<HandoffRecord | null> {
  const db = client();
  if (!db) {
    const list = memoryHandoffs.get(userId) || [];
    const row = list.find((item) => item.id === id);
    if (!row) return null;
    row.status = status;
    row.result = result || row.result;
    row.updated_at = new Date().toISOString();
    return row;
  }
  const { data } = await db
    .from('helper_handoffs')
    .update({ status, result: result || null, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('user_id', userId)
    .select('*')
    .single();
  return (data as HandoffRecord) || null;
}
