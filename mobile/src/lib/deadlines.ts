import { parseTrackerDate, type TrackerRecord } from '../../../src/lib/opportunityTracker';

export type ReminderKind = '7d' | '2d' | 'morning';

export interface PlannedReminder {
  id: string;
  opportunityId: string;
  kind: ReminderKind;
  fireAt: string;
  title: string;
  body: string;
}

export interface DeadlineHonesty {
  dateLabel: string;
  verificationLabel: 'verified' | 'unverified' | 'not found';
  canSchedule: boolean;
  message: string;
}

export function deadlineHonesty(
  record: Pick<TrackerRecord, 'date' | 'deadlineText' | 'deadlineVerified'>,
): DeadlineHonesty {
  const date = parseTrackerDate(record.date);
  if (!date) {
    return {
      dateLabel: 'not found',
      verificationLabel: 'not found',
      canSchedule: false,
      message: 'Deadline not found. CLNCH will not invent a date or schedule a reminder.',
    };
  }
  if (!record.deadlineVerified) {
    return {
      dateLabel: record.deadlineText?.trim() || date,
      verificationLabel: 'unverified',
      canSchedule: false,
      message: 'This deadline is unverified. Confirm it against the official page before reminders can be scheduled.',
    };
  }
  return {
    dateLabel: record.deadlineText?.trim() || date,
    verificationLabel: 'verified',
    canSchedule: true,
    message: 'Verified deadline. Reminders are scheduled only after you opt in.',
  };
}

function atLocalHour(dateKey: string, hour: number): Date {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Date(year, month - 1, day, hour, 0, 0, 0);
}

function addDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}

export function planDeadlineReminders(input: {
  opportunityId: string;
  organisation: string;
  programme: string;
  date: string | null;
  deadlineVerified: boolean;
  optedIn: boolean;
  now?: Date;
  morningHour?: number;
}): { reminders: PlannedReminder[]; skippedReason: string | null } {
  const honesty = deadlineHonesty({
    date: input.date,
    deadlineText: '',
    deadlineVerified: input.deadlineVerified,
  });
  if (!input.optedIn) {
    return { reminders: [], skippedReason: 'Reminders stay off until you opt in.' };
  }
  if (!honesty.canSchedule) {
    return { reminders: [], skippedReason: honesty.message };
  }

  const date = parseTrackerDate(input.date)!;
  const now = input.now || new Date();
  const morningHour = input.morningHour ?? 8;
  const label = `${input.organisation} — ${input.programme}`;
  const candidates: { kind: ReminderKind; fireAt: Date; body: string }[] = [
    {
      kind: '7d',
      fireAt: atLocalHour(addDays(date, -7), morningHour),
      body: `${label} has a verified deadline in 7 days (${date}).`,
    },
    {
      kind: '2d',
      fireAt: atLocalHour(addDays(date, -2), morningHour),
      body: `${label} has a verified deadline in 2 days (${date}).`,
    },
    {
      kind: 'morning',
      fireAt: atLocalHour(date, morningHour),
      body: `${label} has a verified deadline this morning (${date}).`,
    },
  ];

  const reminders = candidates
    .filter((candidate) => candidate.fireAt.getTime() > now.getTime())
    .map((candidate) => ({
      id: `${input.opportunityId}:${candidate.kind}:${date}`,
      opportunityId: input.opportunityId,
      kind: candidate.kind,
      fireAt: candidate.fireAt.toISOString(),
      title: 'CLNCH deadline reminder',
      body: candidate.body,
    }));

  return {
    reminders,
    skippedReason: reminders.length ? null : 'Those reminder times have already passed.',
  };
}
