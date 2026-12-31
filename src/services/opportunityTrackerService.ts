import { supabase, isSupabaseConfigured } from './supabase';
import {
  mapLegacyStatus,
  mapTrackerStatusToLegacy,
  parseTrackerDate,
  requireReason,
  requireStatusEvidence,
  type TrackerFit,
  type TrackerRecord,
  type TrackerStatus,
  type TrackerType,
  TRACKER_FITS,
  TRACKER_STATUSES,
  TRACKER_TYPES,
} from '../lib/opportunityTracker';
import { EXAMPLE_TRACKER_RECORDS } from '../lib/opportunityTracker.example';

const LOCAL_KEY = 'clnch_opportunity_tracker_v1';

function asType(value: unknown): TrackerType {
  return TRACKER_TYPES.includes(value as TrackerType) ? (value as TrackerType) : 'Other';
}

function asStatus(value: unknown, legacy?: string): TrackerStatus {
  return TRACKER_STATUSES.includes(value as TrackerStatus)
    ? (value as TrackerStatus)
    : mapLegacyStatus(legacy);
}

function asFit(value: unknown): TrackerFit {
  return TRACKER_FITS.includes(value as TrackerFit) ? (value as TrackerFit) : 'Other';
}

export function mapRowToTracker(row: Record<string, unknown>): TrackerRecord {
  return {
    id: String(row.id),
    organisation: String(row.organization || 'Unknown organisation'),
    programme: String(row.programme || row.title || 'Untitled programme'),
    type: asType(row.category ? String(row.category).replace(/^\w/, (c) => c.toUpperCase()) : row.type),
    status: asStatus(row.tracker_status, String(row.status || '')),
    statusDetail: String(row.status_detail || ''),
    funding: String(row.funding || row.award_value || ''),
    date: parseTrackerDate(row.tracker_date) || parseTrackerDate(row.deadline),
    deadlineText: String(row.deadline_text || ''),
    deadlineVerified: Boolean(row.deadline_verified),
    deadlineCheckedAt: (row.deadline_checked_at as string) || null,
    deadlineSourceUrl: (row.deadline_source_url as string) || null,
    nextAction: String(row.next_action || ''),
    url: String(row.link || row.application_url || ''),
    fit: asFit(row.fit),
    userReason: String(row.user_reason || ''),
    source: (['capture', 'sidebar', 'manual', 'web'].includes(String(row.tracker_source))
      ? row.tracker_source
      : 'web') as TrackerRecord['source'],
    itemId: (row.item_id as string) || null,
    evaluationId: (row.evaluation_id as string) || null,
    suggestedFields: (row.suggested_fields as Record<string, unknown>) || {},
    lastActivityAt: (row.last_activity_at as string) || null,
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

function readLocal(): TrackerRecord[] {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? (JSON.parse(raw) as TrackerRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocal(records: TrackerRecord[]): void {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(records));
}

export async function listTrackerRecords(userId?: string | null, example = false): Promise<TrackerRecord[]> {
  if (example) return EXAMPLE_TRACKER_RECORDS;
  if (!isSupabaseConfigured || !userId) return readLocal();
  const { data, error } = await supabase
    .from('opportunities')
    .select('*')
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });
  if (error) throw error;
  return (data || []).map((row) => mapRowToTracker(row as Record<string, unknown>));
}

export async function saveTrackerRecord(
  userId: string | null | undefined,
  input: Partial<TrackerRecord> & { organisation: string; programme: string; userReason: string },
): Promise<TrackerRecord> {
  const reason = requireReason(input.userReason);
  const date = input.date ? parseTrackerDate(input.date) : null;
  if (input.date && !date) {
    throw new Error('Date must be a real YYYY-MM-DD value or left empty.');
  }
  const now = new Date().toISOString();
  const record: TrackerRecord = {
    id: input.id || crypto.randomUUID(),
    organisation: input.organisation.trim(),
    programme: input.programme.trim(),
    type: input.type || 'Other',
    status: input.status || 'Interested',
    statusDetail: input.statusDetail || 'Created manually',
    funding: input.funding || '',
    date,
    deadlineText: input.deadlineText || '',
    deadlineVerified: Boolean(input.deadlineVerified && date),
    deadlineCheckedAt: input.deadlineCheckedAt || null,
    deadlineSourceUrl: input.deadlineSourceUrl || null,
    nextAction: input.nextAction || '',
    url: input.url || '',
    fit: input.fit || 'Other',
    userReason: reason,
    source: input.source || 'manual',
    itemId: input.itemId || null,
    evaluationId: input.evaluationId || null,
    suggestedFields: input.suggestedFields || {},
    lastActivityAt: now,
    createdAt: input.createdAt || now,
    updatedAt: now,
  };

  if (!isSupabaseConfigured || !userId) {
    const next = [record, ...readLocal().filter((item) => item.id !== record.id)];
    writeLocal(next);
    return record;
  }

  const payload = {
    id: record.id,
    user_id: userId,
    organization: record.organisation,
    title: record.programme,
    programme: record.programme,
    category: record.type.toLowerCase(),
    link: record.url || 'https://example.invalid/unspecified',
    status: mapTrackerStatusToLegacy(record.status),
    tracker_status: record.status,
    status_detail: record.statusDetail,
    funding: record.funding,
    award_value: record.funding,
    tracker_date: record.date,
    deadline: record.date,
    deadline_text: record.deadlineText,
    deadline_verified: record.deadlineVerified,
    deadline_checked_at: record.deadlineCheckedAt,
    deadline_source_url: record.deadlineSourceUrl,
    next_action: record.nextAction,
    fit: record.fit,
    user_reason: record.userReason,
    tracker_source: record.source,
    item_id: record.itemId,
    evaluation_id: record.evaluationId,
    suggested_fields: record.suggestedFields,
    last_activity_at: record.lastActivityAt,
    updated_at: record.updatedAt,
  };

  const { data, error } = await supabase.from('opportunities').upsert(payload).select('*').single();
  if (error) throw error;
  await logTrackerActivity(userId, record.id, 'saved', record.statusDetail);
  return mapRowToTracker(data as Record<string, unknown>);
}

export async function changeTrackerStatus(
  userId: string | null | undefined,
  record: TrackerRecord,
  status: TrackerStatus,
  evidence: string,
): Promise<TrackerRecord> {
  const statusDetail = requireStatusEvidence(status, evidence);
  return saveTrackerRecord(userId, { ...record, status, statusDetail, userReason: record.userReason });
}

export async function logTrackerActivity(
  userId: string,
  opportunityId: string,
  action: string,
  evidence?: string,
): Promise<void> {
  if (!isSupabaseConfigured) return;
  await supabase.from('opportunity_activity').insert({
    opportunity_id: opportunityId,
    user_id: userId,
    actor: 'user',
    action,
    evidence: evidence || null,
  });
}

export async function listTrackerActivity(opportunityId: string): Promise<Array<{ action: string; evidence: string | null; created_at: string }>> {
  if (!isSupabaseConfigured) return [];
  const { data } = await supabase
    .from('opportunity_activity')
    .select('action, evidence, created_at')
    .eq('opportunity_id', opportunityId)
    .order('created_at', { ascending: false });
  return data || [];
}
