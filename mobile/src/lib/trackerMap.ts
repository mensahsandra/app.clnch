import {
  TRACKER_FITS,
  TRACKER_STATUSES,
  TRACKER_TYPES,
  mapLegacyStatus,
  parseTrackerDate,
  type TrackerFit,
  type TrackerRecord,
  type TrackerStatus,
  type TrackerType,
} from '../../../src/lib/opportunityTracker';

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
