import fs from 'node:fs';
import path from 'node:path';
import {
  applyStatusChange,
  csvEscape,
  exportTrackerCsv,
  filterTrackerRecords,
  parseTrackerDate,
  sortTrackerRecords,
  statusCounts,
  type TrackerRecord,
} from '../src/lib/opportunityTracker.ts';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string): void {
  if (condition) {
    console.log(`[PASS] ${label}`);
    passed += 1;
  } else {
    console.error(`[FAIL] ${label}`);
    failed += 1;
  }
}

function rec(partial: Partial<TrackerRecord> & Pick<TrackerRecord, 'id' | 'organisation'>): TrackerRecord {
  return {
    programme: 'EXAMPLE programme',
    type: 'Job',
    status: 'Interested',
    statusDetail: 'EXAMPLE evidence',
    funding: '',
    date: null,
    deadlineText: '',
    deadlineVerified: false,
    deadlineCheckedAt: null,
    deadlineSourceUrl: null,
    nextAction: 'Review',
    url: 'https://example.com',
    fit: 'Energy',
    userReason: 'EXAMPLE reason',
    source: 'manual',
    itemId: null,
    evaluationId: null,
    suggestedFields: {},
    lastActivityAt: '2026-12-01T00:00:00.000Z',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...partial,
  };
}

const today = new Date('2026-12-31T00:00:00Z');
const records = [
  rec({ id: 'past', organisation: 'Past Org', date: '2026-12-01' }),
  rec({ id: 'soon', organisation: 'Soon Org', date: '2027-01-05', status: 'Researching' }),
  rec({ id: 'later', organisation: 'Later Org', date: '2027-03-01' }),
  rec({ id: 'none', organisation: 'No Date Org', date: null }),
];

const upcoming = sortTrackerRecords(records, 'upcoming', today).map((item) => item.id);
assert(upcoming.join(',') === 'soon,later,past,none', 'upcoming sort is future closest, then past, then no-date');

const filtered = filterTrackerRecords(records, { status: 'Researching', type: 'all', fit: 'all', query: '' });
assert(filtered.length === 1 && filtered[0].id === 'soon', 'status filter keeps matching rows');
assert(statusCounts(records).all === 4 && statusCounts(records).Researching === 1, 'filter counts include all and per-status totals');

assert(parseTrackerDate('next Friday') === null, 'non-dates are not invented');
assert(parseTrackerDate('2026-02-31') === null, 'impossible calendar dates are rejected');
assert(parseTrackerDate('2027-03-15') === '2027-03-15', 'real ISO dates are kept');

let statusBlocked = false;
try {
  applyStatusChange(records[0], 'Submitted', '   ');
} catch {
  statusBlocked = true;
}
assert(statusBlocked, 'status change requires an evidence line');
assert(applyStatusChange(records[0], 'Submitted', 'EXAMPLE confirmation email').status === 'Submitted', 'status change stores evidence');

assert(csvEscape('Hello, "Lab"') === '"Hello, ""Lab"""', 'CSV export escapes commas and quotes');
assert(exportTrackerCsv([records[0]]).includes('Past Org'), 'CSV export includes organisation');

const migration = fs.readFileSync(
  path.join(process.cwd(), 'supabase/migrations/20261231020000_020_opportunity_tracker.sql'),
  'utf8',
);
assert(migration.includes('ENABLE ROW LEVEL SECURITY'), 'migration enables RLS on activity');
assert(migration.includes('TO authenticated'), 'migration policies are authenticated-only');
assert(migration.includes('REVOKE ALL ON public.opportunity_activity FROM PUBLIC, anon'), 'anon is revoked from activity');
assert(migration.includes('ON DELETE CASCADE'), 'activity cascades when an opportunity is deleted');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
