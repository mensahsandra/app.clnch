import { describe, expect, it } from 'vitest';
import { deadlineHonesty, planDeadlineReminders } from './deadlines';

describe('deadline honesty', () => {
  it('shows not found when the date is missing', () => {
    const honesty = deadlineHonesty({ date: null, deadlineText: '', deadlineVerified: false });
    expect(honesty.dateLabel).toBe('not found');
    expect(honesty.verificationLabel).toBe('not found');
    expect(honesty.canSchedule).toBe(false);
  });

  it('marks a known but unconfirmed date as unverified', () => {
    const honesty = deadlineHonesty({
      date: '2027-03-15',
      deadlineText: '15 March 2027',
      deadlineVerified: false,
    });
    expect(honesty.verificationLabel).toBe('unverified');
    expect(honesty.canSchedule).toBe(false);
  });
});

describe('notification scheduling', () => {
  it('does not schedule unverified or unopted deadlines', () => {
    const unverified = planDeadlineReminders({
      opportunityId: 'opp-1',
      organisation: 'Org',
      programme: 'Role',
      date: '2027-03-15',
      deadlineVerified: false,
      optedIn: true,
      now: new Date('2027-01-02T00:00:00.000Z'),
    });
    expect(unverified.reminders).toEqual([]);
    expect(unverified.skippedReason).toMatch(/unverified/i);

    const optedOut = planDeadlineReminders({
      opportunityId: 'opp-1',
      organisation: 'Org',
      programme: 'Role',
      date: '2027-03-15',
      deadlineVerified: true,
      optedIn: false,
      now: new Date('2027-01-02T00:00:00.000Z'),
    });
    expect(optedOut.reminders).toEqual([]);
  });

  it('schedules 7 days, 2 days, and morning-of for a verified opted-in deadline', () => {
    const plan = planDeadlineReminders({
      opportunityId: 'opp-1',
      organisation: 'Org',
      programme: 'Role',
      date: '2027-03-15',
      deadlineVerified: true,
      optedIn: true,
      now: new Date('2027-01-02T12:00:00.000Z'),
    });
    expect(plan.reminders.map((item) => item.kind)).toEqual(['7d', '2d', 'morning']);
  });
});
