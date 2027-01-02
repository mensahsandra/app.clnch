import 'react-native-url-polyfill/auto';
import { AppState, Platform } from 'react-native';
import { createClient, type Session, type User } from '@supabase/supabase-js';
import { supabaseSessionStorage } from './secureStorage';
import { requireSaveReason } from './reason';
import { mapRowToTracker } from './trackerMap';
import {
  mapTrackerStatusToLegacy,
  parseTrackerDate,
  requireStatusEvidence,
  type TrackerRecord,
  type TrackerStatus,
} from '../../../src/lib/opportunityTracker';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const isSupabaseConfigured = Boolean(
  supabaseUrl &&
    supabaseAnonKey &&
    !supabaseUrl.includes('placeholder') &&
    supabaseAnonKey !== 'placeholder-anon-key',
);

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key',
  {
    auth: {
      ...(Platform.OS !== 'web' ? { storage: supabaseSessionStorage } : {}),
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  },
);

if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      void supabase.auth.startAutoRefresh();
    } else {
      void supabase.auth.stopAutoRefresh();
    }
  });
}

function requireConfigured(): void {
  if (!isSupabaseConfigured) {
    throw new Error('Set EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY.');
  }
}

export async function getSession(): Promise<Session | null> {
  if (!isSupabaseConfigured) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session;
}

export async function getUser(): Promise<User | null> {
  const session = await getSession();
  return session?.user ?? null;
}

export interface SavedItem {
  id: string;
  content: string;
  reason: string;
  source: string;
  created_at: string;
  user_id: string | null;
  tags: string[];
  queued?: boolean;
}

export async function insertItem(input: {
  content: string;
  reason: string;
  source: string;
  tags: string[];
}): Promise<SavedItem> {
  requireConfigured();
  const reason = requireSaveReason(input.reason);
  const content = input.content.trim();
  if (!content) throw new Error('Cannot save empty content.');
  const user = await getUser();
  if (!user) throw new Error('Sign in before saving.');

  const { data, error } = await supabase
    .from('items')
    .insert({
      content,
      reason,
      source: input.source || 'share',
      tags: input.tags,
      user_id: user.id,
    })
    .select('id, content, reason, source, created_at, user_id, tags')
    .single();
  if (error) throw error;
  return { ...(data as SavedItem), tags: data.tags ?? [] };
}

export async function insertCapture(input: {
  title: string;
  content: string;
  reason: string;
  sourceUrl?: string | null;
  captureType: string;
  sourceLabel: string;
  legacyId: string;
}): Promise<string> {
  requireConfigured();
  const reason = requireSaveReason(input.reason);
  const user = await getUser();
  if (!user) throw new Error('Sign in before saving.');
  const captureType = ['link', 'screenshot', 'document', 'note', 'conversation', 'email', 'idea'].includes(
    input.captureType,
  )
    ? input.captureType
    : 'note';
  const { data, error } = await supabase
    .from('captures')
    .insert({
      user_id: user.id,
      legacy_id: input.legacyId,
      capture_type: captureType,
      title: input.title.slice(0, 180) || 'Shared capture',
      source_url: input.sourceUrl || null,
      source_label: input.sourceLabel,
      raw_content: input.content,
      user_reason: reason,
      status: 'active',
    })
    .select('id')
    .single();
  if (error) throw error;
  return String(data.id);
}

export async function listItems(limit = 80): Promise<SavedItem[]> {
  requireConfigured();
  const { data, error } = await supabase
    .from('items')
    .select('id, content, reason, source, created_at, user_id, tags')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []).map((row) => ({
    ...(row as SavedItem),
    tags: row.tags ?? [],
  }));
}

export async function deleteItem(id: string): Promise<void> {
  requireConfigured();
  const { error } = await supabase.from('items').delete().eq('id', id);
  if (error) throw error;
}

export async function listTrackerRecords(): Promise<TrackerRecord[]> {
  requireConfigured();
  const user = await getUser();
  if (!user) return [];
  const { data, error } = await supabase
    .from('opportunities')
    .select('*')
    .eq('user_id', user.id)
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return (data || []).map((row) => mapRowToTracker(row as Record<string, unknown>));
}

export async function saveTrackerRecord(record: TrackerRecord): Promise<TrackerRecord> {
  requireConfigured();
  const user = await getUser();
  if (!user) throw new Error('Sign in before updating the tracker.');
  const reason = requireSaveReason(record.userReason);
  const date = record.date ? parseTrackerDate(record.date) : null;
  if (record.date && !date) {
    throw new Error('Date must be a real YYYY-MM-DD value or left empty.');
  }
  const now = new Date().toISOString();
  const payload = {
    id: record.id,
    user_id: user.id,
    organization: record.organisation,
    title: record.programme,
    programme: record.programme,
    category: record.type.toLowerCase(),
    link: record.url || 'https://example.invalid/unspecified',
    status: mapTrackerStatusToLegacy(record.status),
    tracker_status: record.status,
    status_detail: record.statusDetail,
    funding: record.funding,
    tracker_date: date,
    deadline: date,
    deadline_text: record.deadlineText,
    deadline_verified: Boolean(record.deadlineVerified && date),
    deadline_checked_at: record.deadlineCheckedAt,
    deadline_source_url: record.deadlineSourceUrl,
    next_action: record.nextAction,
    fit: record.fit,
    user_reason: reason,
    tracker_source: record.source,
    item_id: record.itemId,
    evaluation_id: record.evaluationId,
    suggested_fields: record.suggestedFields,
    last_activity_at: now,
    updated_at: now,
  };
  const { data, error } = await supabase.from('opportunities').upsert(payload).select('*').single();
  if (error) throw error;
  await supabase.from('opportunity_activity').insert({
    opportunity_id: record.id,
    user_id: user.id,
    actor: 'user',
    action: 'saved',
    evidence: record.statusDetail || reason,
  });
  return mapRowToTracker(data as Record<string, unknown>);
}

export async function changeTrackerStatus(
  record: TrackerRecord,
  status: TrackerStatus,
  evidence: string,
): Promise<TrackerRecord> {
  const statusDetail = requireStatusEvidence(status, evidence);
  return saveTrackerRecord({
    ...record,
    status,
    statusDetail,
    lastActivityAt: new Date().toISOString(),
  });
}

export async function listTrackerActivity(
  opportunityId: string,
): Promise<{ action: string; evidence: string | null; created_at: string }[]> {
  requireConfigured();
  const { data, error } = await supabase
    .from('opportunity_activity')
    .select('action, evidence, created_at')
    .eq('opportunity_id', opportunityId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data || [];
}
