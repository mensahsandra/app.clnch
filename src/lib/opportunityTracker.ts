export const TRACKER_STATUSES = [
  'Interested',
  'Researching',
  'Account created',
  'Started',
  'Submitted',
  'Interview',
  'Offer received',
  'Offer accepted',
  'Declined',
  'Withdrawn',
  'Rejected',
  'Closed',
] as const;

export const TRACKER_TYPES = [
  'Job',
  'Internship',
  'Grant',
  'Fellowship',
  'Degree',
  'Scholarship',
  'Accelerator',
  'Competition',
  'Other',
] as const;

export const TRACKER_FITS = ['Energy', 'Related', 'Other'] as const;

export type TrackerStatus = (typeof TRACKER_STATUSES)[number];
export type TrackerType = (typeof TRACKER_TYPES)[number];
export type TrackerFit = (typeof TRACKER_FITS)[number];
export type TrackerSort = 'upcoming' | 'earliest' | 'latest' | 'az' | 'status';

export interface TrackerRecord {
  id: string;
  organisation: string;
  programme: string;
  type: TrackerType;
  status: TrackerStatus;
  statusDetail: string;
  funding: string;
  date: string | null;
  deadlineText: string;
  deadlineVerified: boolean;
  deadlineCheckedAt: string | null;
  deadlineSourceUrl: string | null;
  nextAction: string;
  url: string;
  fit: TrackerFit;
  userReason: string;
  source: 'capture' | 'sidebar' | 'manual' | 'web';
  itemId: string | null;
  evaluationId: string | null;
  suggestedFields: Record<string, unknown>;
  lastActivityAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TrackerFilters {
  status: TrackerStatus | 'all';
  type: TrackerType | 'all';
  fit: TrackerFit | 'all';
  query: string;
}

export class TrackerTrustError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TrackerTrustError';
  }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseTrackerDate(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!ISO_DATE.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  if (parsed.toISOString().slice(0, 10) !== trimmed) return null;
  return trimmed;
}

export function formatDeadlineLabel(record: Pick<TrackerRecord, 'date' | 'deadlineText' | 'deadlineVerified'>): string {
  if (!record.date) return 'not found';
  return record.deadlineText?.trim() || record.date;
}

export function requireReason(reason: string): string {
  const trimmed = reason.trim();
  if (!trimmed) throw new TrackerTrustError('A user reason is required.');
  return trimmed;
}

export function requireStatusEvidence(status: TrackerStatus, evidence: string): string {
  const trimmed = evidence.trim();
  if (!trimmed) {
    throw new TrackerTrustError(`Changing status to ${status} requires an evidence line.`);
  }
  return trimmed;
}

export function applyStatusChange(
  record: TrackerRecord,
  nextStatus: TrackerStatus,
  evidence: string,
): TrackerRecord {
  const statusDetail = requireStatusEvidence(nextStatus, evidence);
  return {
    ...record,
    status: nextStatus,
    statusDetail,
    lastActivityAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function confirmSuggestedDeadline(
  record: TrackerRecord,
  confirmedDate: string | null,
  sourceUrl: string,
): TrackerRecord {
  const date = confirmedDate ? parseTrackerDate(confirmedDate) : null;
  if (confirmedDate && !date) {
    throw new TrackerTrustError('Confirmed deadline must be a real YYYY-MM-DD date or left empty.');
  }
  return {
    ...record,
    date,
    deadlineVerified: Boolean(date),
    deadlineCheckedAt: new Date().toISOString(),
    deadlineSourceUrl: sourceUrl || record.url || null,
    suggestedFields: { ...record.suggestedFields, date: undefined },
  };
}

function dateValue(date: string | null): number | null {
  if (!date) return null;
  const parsed = Date.parse(`${date}T00:00:00Z`);
  return Number.isNaN(parsed) ? null : parsed;
}

export function sortTrackerRecords(records: TrackerRecord[], sort: TrackerSort, today = new Date()): TrackerRecord[] {
  const todayKey = today.toISOString().slice(0, 10);
  const todayMs = Date.parse(`${todayKey}T00:00:00Z`);
  const copy = [...records];

  copy.sort((a, b) => {
    if (sort === 'az') {
      return `${a.organisation} ${a.programme}`.localeCompare(`${b.organisation} ${b.programme}`);
    }
    if (sort === 'status') {
      return TRACKER_STATUSES.indexOf(a.status) - TRACKER_STATUSES.indexOf(b.status);
    }
    const aMs = dateValue(a.date);
    const bMs = dateValue(b.date);
    if (sort === 'earliest') {
      if (aMs === null && bMs === null) return 0;
      if (aMs === null) return 1;
      if (bMs === null) return -1;
      return aMs - bMs;
    }
    if (sort === 'latest') {
      if (aMs === null && bMs === null) return 0;
      if (aMs === null) return 1;
      if (bMs === null) return -1;
      return bMs - aMs;
    }

    const bucket = (ms: number | null) => {
      if (ms === null) return 2;
      return ms >= todayMs ? 0 : 1;
    };
    const aBucket = bucket(aMs);
    const bBucket = bucket(bMs);
    if (aBucket !== bBucket) return aBucket - bBucket;
    if (aMs === null || bMs === null) return 0;
    if (aBucket === 0) return aMs - bMs;
    return bMs - aMs;
  });

  return copy;
}

export function filterTrackerRecords(records: TrackerRecord[], filters: TrackerFilters): TrackerRecord[] {
  const query = filters.query.trim().toLowerCase();
  return records.filter((record) => {
    if (filters.status !== 'all' && record.status !== filters.status) return false;
    if (filters.type !== 'all' && record.type !== filters.type) return false;
    if (filters.fit !== 'all' && record.fit !== filters.fit) return false;
    if (!query) return true;
    const haystack = [
      record.organisation,
      record.programme,
      record.type,
      record.status,
      record.statusDetail,
      record.funding,
      record.date || '',
      record.deadlineText,
      record.nextAction,
      record.url,
      record.fit,
      record.userReason,
      record.source,
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });
}

export function statusCounts(records: TrackerRecord[]): Record<TrackerStatus | 'all', number> {
  const counts = { all: records.length } as Record<TrackerStatus | 'all', number>;
  for (const status of TRACKER_STATUSES) counts[status] = 0;
  for (const record of records) counts[record.status] += 1;
  return counts;
}

export function daysUntil(date: string | null, today = new Date()): number | null {
  if (!date) return null;
  const todayKey = today.toISOString().slice(0, 10);
  const diff = Date.parse(`${date}T00:00:00Z`) - Date.parse(`${todayKey}T00:00:00Z`);
  return Math.round(diff / 86400000);
}

export function doFirstList(records: TrackerRecord[], today = new Date()): TrackerRecord[] {
  return sortTrackerRecords(records, 'upcoming', today);
}

export function nudgeFor(record: TrackerRecord, today = new Date()): string | null {
  const days = daysUntil(record.date, today);
  if (days !== null && days < 0) return 'Overdue';
  if (days !== null && days <= 7) return 'Deadline within 7 days';
  if (days !== null && days <= 14) return 'Deadline within 14 days';
  if (record.lastActivityAt) {
    const ageDays = (today.getTime() - Date.parse(record.lastActivityAt)) / 86400000;
    if (ageDays >= 14) return 'No activity in 14 days';
  }
  return null;
}

export function csvEscape(value: string): string {
  if (/[",\n\r]/.test(value)) return `"${value.replace(/"/g, '""')}"`;
  return value;
}

export function exportTrackerCsv(records: TrackerRecord[]): string {
  const headers = [
    'organisation',
    'programme',
    'type',
    'status',
    'status_detail',
    'funding',
    'date',
    'deadline_text',
    'deadline_verified',
    'deadline_checked_at',
    'deadline_source_url',
    'next_action',
    'url',
    'fit',
    'user_reason',
    'source',
    'item_id',
    'evaluation_id',
    'last_activity_at',
  ];
  const rows = records.map((record) =>
    [
      record.organisation,
      record.programme,
      record.type,
      record.status,
      record.statusDetail,
      record.funding,
      record.date || '',
      record.deadlineText,
      record.deadlineVerified ? 'true' : 'false',
      record.deadlineCheckedAt || '',
      record.deadlineSourceUrl || '',
      record.nextAction,
      record.url,
      record.fit,
      record.userReason,
      record.source,
      record.itemId || '',
      record.evaluationId || '',
      record.lastActivityAt || '',
    ]
      .map((value) => csvEscape(String(value)))
      .join(','),
  );
  return [headers.join(','), ...rows].join('\n');
}

export function exportTrackerMarkdown(records: TrackerRecord[], today = new Date()): string {
  const first = doFirstList(records, today).slice(0, 8);
  const lines = [
    '# Opportunity Tracker',
    '',
    '## Do first',
    ...first.map((record) => {
      const dateLabel = record.date || 'date not found';
      return `- ${record.organisation} — ${record.programme}: ${record.nextAction || 'No next action'} (${dateLabel})`;
    }),
    '',
    '## Table',
    '| Organisation | Programme | Status | Funding | Deadline | Next action |',
    '| --- | --- | --- | --- | --- | --- |',
    ...records.map(
      (record) =>
        `| ${record.organisation} | ${record.programme} | ${record.status} | ${record.funding || 'not stated'} | ${formatDeadlineLabel(record)} | ${record.nextAction || ''} |`,
    ),
    '',
    '## Scope',
    'This tracker lists opportunities the user is working on or interested in. Dates are never invented. Unverified deadlines stay marked until the official page is checked.',
    '',
    '## Sources',
    ...records
      .filter((record) => record.url)
      .map((record) => `- ${record.url} (last checked: ${record.deadlineCheckedAt || 'not checked'})`),
  ];
  return lines.join('\n');
}

export function suggestStatusFromCapture(content: string): TrackerStatus | null {
  const text = content.toLowerCase();
  if (/\b(application (received|submitted)|thank you for applying|we have received your application)\b/.test(text)) {
    return 'Submitted';
  }
  if (/\b(interview invitation|invite you to interview)\b/.test(text)) return 'Interview';
  if (/\b(offer of|pleased to offer|congratulations).{0,40}\b(offer|position|place)\b/.test(text)) {
    return 'Offer received';
  }
  return null;
}

export function mapLegacyStatus(status: string | undefined): TrackerStatus {
  switch (status) {
    case 'in_progress':
      return 'Started';
    case 'applied':
      return 'Submitted';
    case 'shortlisted':
      return 'Interview';
    case 'awarded':
      return 'Offer received';
    case 'rejected':
      return 'Rejected';
    case 'filed':
    case 'archived':
      return 'Closed';
    default:
      return 'Interested';
  }
}

export function mapTrackerStatusToLegacy(status: TrackerStatus): string {
  switch (status) {
    case 'Started':
    case 'Researching':
    case 'Account created':
      return 'in_progress';
    case 'Submitted':
    case 'Interview':
      return 'applied';
    case 'Offer received':
    case 'Offer accepted':
      return 'awarded';
    case 'Rejected':
    case 'Declined':
      return 'rejected';
    case 'Withdrawn':
    case 'Closed':
      return 'archived';
    default:
      return 'saved';
  }
}
