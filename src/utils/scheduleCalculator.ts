/**
 * CLNCH Schedule Calculation Engine
 * 
 * Computes exact next run timestamps and human-readable summaries for:
 * - One-time runs
 * - Daily routines
 * - Multi-weekday schedules (e.g. Monday and Thursday)
 * - Weekly schedules
 * - Monthly schedules with end-of-month fallback (e.g. 31st becomes 28th/29th in Feb, 30th in 30-day months)
 */

export interface ScheduleConfig {
  type: 'one_time' | 'daily' | 'weekdays' | 'weekly' | 'monthly';
  time: string; // "HH:MM" 24h format, e.g. "09:00"
  timezone?: string;
  selectedDays?: number[]; // 0 = Sun, 1 = Mon, ..., 6 = Sat
  monthlyDay?: number; // 1 to 31
  monthlyFallback?: 'last_day' | 'skip';
  startDate?: string; // YYYY-MM-DD
  endDate?: string; // YYYY-MM-DD
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function getUserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/**
 * Returns human-readable summary of the schedule configuration
 */
export function getScheduleSummary(config: ScheduleConfig): string {
  const timeStr = formatTimeDisplay(config.time || '09:00');
  const tz = config.timezone ? `(${config.timezone.split('/').pop()?.replace(/_/g, ' ') || config.timezone})` : '';

  switch (config.type) {
    case 'one_time': {
      const dateStr = config.startDate || 'today';
      return `One-time run on ${dateStr} at ${timeStr} ${tz}`.trim();
    }
    case 'daily':
      return `Every day at ${timeStr} ${tz}`.trim();

    case 'weekdays': {
      const days = (config.selectedDays && config.selectedDays.length > 0)
        ? config.selectedDays
        : [1, 2, 3, 4, 5]; // default Mon-Fri

      if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d))) {
        return `Every weekday (Mon–Fri) at ${timeStr} ${tz}`.trim();
      }

      const dayLabels = [...days].sort((a, b) => a - b).map((d) => DAY_SHORT[d]).join(', ');
      return `Every ${dayLabels} at ${timeStr} ${tz}`.trim();
    }

    case 'weekly': {
      const days = (config.selectedDays && config.selectedDays.length > 0)
        ? config.selectedDays
        : [1]; // default Monday

      const dayLabels = [...days].sort((a, b) => a - b).map((d) => DAY_NAMES[d]).join(' & ');
      return `Every ${dayLabels} at ${timeStr} ${tz}`.trim();
    }

    case 'monthly': {
      const day = config.monthlyDay || 1;
      const suffix = getDaySuffix(day);
      return `Monthly on the ${day}${suffix} (adjusted for shorter months) at ${timeStr} ${tz}`.trim();
    }

    default:
      return `Daily at ${timeStr}`;
  }
}

/**
 * Computes the exact next run date as an ISO string
 */
export function calculateNextRun(config: ScheduleConfig, fromDate: Date = new Date()): string | null {
  const [hoursStr, minutesStr] = (config.time || '09:00').split(':');
  const targetHour = parseInt(hoursStr, 10) || 9;
  const targetMinute = parseInt(minutesStr, 10) || 0;

  const now = new Date(fromDate.getTime());

  // Check end date bounds
  if (config.endDate) {
    const end = new Date(`${config.endDate}T23:59:59`);
    if (now > end) return null;
  }

  // Check start date bounds
  let candidate = new Date(now.getTime());
  if (config.startDate) {
    const start = new Date(`${config.startDate}T00:00:00`);
    if (start > candidate) {
      candidate = new Date(start.getTime());
    }
  }

  candidate.setHours(targetHour, targetMinute, 0, 0);

  // If candidate is already in the past, start search from next slot
  if (candidate <= now) {
    candidate.setDate(candidate.getDate() + 1);
  }

  switch (config.type) {
    case 'one_time': {
      const runDate = new Date(`${config.startDate || candidate.toISOString().split('T')[0]}T${config.time || '09:00'}:00`);
      return runDate >= now ? runDate.toISOString() : null;
    }

    case 'daily': {
      return candidate.toISOString();
    }

    case 'weekdays':
    case 'weekly': {
      const allowedDays = config.selectedDays && config.selectedDays.length > 0
        ? config.selectedDays
        : (config.type === 'weekdays' ? [1, 2, 3, 4, 5] : [1]);

      // Look up to 14 days ahead for next matching day
      for (let i = 0; i < 14; i++) {
        const testDate = new Date(candidate.getTime() + i * 86400000);
        testDate.setHours(targetHour, targetMinute, 0, 0);
        if (testDate > now && allowedDays.includes(testDate.getDay())) {
          return testDate.toISOString();
        }
      }
      return candidate.toISOString();
    }

    case 'monthly': {
      const targetDay = config.monthlyDay || 1;

      // Look up to 12 months ahead
      for (let m = 0; m < 12; m++) {
        const year = candidate.getFullYear();
        const month = candidate.getMonth() + m;
        const testMonth = new Date(year, month, 1);
        const daysInMonth = new Date(testMonth.getFullYear(), testMonth.getMonth() + 1, 0).getDate();

        // Shorter month handling: clamp to last day of month
        const effectiveDay = Math.min(targetDay, daysInMonth);
        const testDate = new Date(testMonth.getFullYear(), testMonth.getMonth(), effectiveDay, targetHour, targetMinute, 0, 0);

        if (testDate > now) {
          return testDate.toISOString();
        }
      }
      return candidate.toISOString();
    }

    default:
      return candidate.toISOString();
  }
}

/**
 * Formats a Next Run timestamp in human-friendly relative/absolute terms
 */
export function formatNextRunRelative(isoString: string | undefined | null): string {
  if (!isoString) return 'Not scheduled';

  const runDate = new Date(isoString);
  const now = new Date();
  const diffMs = runDate.getTime() - now.getTime();

  if (diffMs <= 0) return 'Due now';

  // Calculate calendar day difference in local time
  const nowDateOnly = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const runDateOnly = new Date(runDate.getFullYear(), runDate.getMonth(), runDate.getDate());
  const calendarDays = Math.round((runDateOnly.getTime() - nowDateOnly.getTime()) / 86400000);

  const timeStr = runDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  if (calendarDays === 0) {
    const diffHours = Math.floor(diffMs / 3600000);
    if (diffHours < 1) {
      const diffMins = Math.max(1, Math.floor(diffMs / 60000));
      return `In ${diffMins} min (${timeStr})`;
    }
    return `Today at ${timeStr}`;
  }

  if (calendarDays === 1) {
    return `Tomorrow at ${timeStr}`;
  }

  if (calendarDays < 7) {
    const dayName = DAY_NAMES[runDate.getDay()];
    return `${dayName} at ${timeStr}`;
  }

  const dateStr = runDate.toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${dateStr} at ${timeStr}`;
}

function formatTimeDisplay(time24: string): string {
  const [h, m] = time24.split(':').map((n) => parseInt(n, 10));
  const period = (h || 0) >= 12 ? 'PM' : 'AM';
  const hour12 = (h || 0) % 12 || 12;
  const minutePad = (m || 0).toString().padStart(2, '0');
  return `${hour12}:${minutePad} ${period}`;
}

function getDaySuffix(n: number): string {
  if (n >= 11 && n <= 13) return 'th';
  switch (n % 10) {
    case 1: return 'st';
    case 2: return 'nd';
    case 3: return 'rd';
    default: return 'th';
  }
}
