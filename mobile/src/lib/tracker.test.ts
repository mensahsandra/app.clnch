import { describe, expect, it } from 'vitest';
import { doFirstList, type TrackerRecord } from '../../../src/lib/opportunityTracker';

function record(partial: Partial<TrackerRecord> & Pick<TrackerRecord, 'id' | 'date'>): TrackerRecord {
  return {
    organisation: 'Org',
    programme: 'Programme',
    type: 'Fellowship',
    status: 'Interested',
    statusDetail: '',
    funding: '',
    deadlineText: '',
    deadlineVerified: false,
    deadlineCheckedAt: null,
    deadlineSourceUrl: null,
    nextAction: '',
    url: '',
    fit: 'Other',
    userReason: 'reason',
    source: 'web',
    itemId: null,
    evaluationId: null,
    suggestedFields: {},
    lastActivityAt: null,
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...partial,
  };
}

describe('tracker Do first', () => {
  it('puts upcoming dates first and unknown dates last', () => {
    const today = new Date('2027-01-02T00:00:00.000Z');
    const ordered = doFirstList(
      [
        record({ id: 'unknown', date: null }),
        record({ id: 'later', date: '2027-03-01' }),
        record({ id: 'soon', date: '2027-01-10' }),
        record({ id: 'past', date: '2026-12-01' }),
      ],
      today,
    );
    expect(ordered.map((item) => item.id)).toEqual(['soon', 'later', 'past', 'unknown']);
  });
});
