import * as Notifications from 'expo-notifications';
import { AndroidImportance, SchedulableTriggerInputTypes } from 'expo-notifications';
import { Platform } from 'react-native';
import { planDeadlineReminders, type PlannedReminder } from './deadlines';
import { loadReminders, saveReminders, type StoredReminder } from './storage';
import type { TrackerRecord } from '../../../src/lib/opportunityTracker';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: false,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export async function ensureDeadlineChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('clnch-deadlines', {
    name: 'Deadline reminders',
    importance: AndroidImportance.HIGH,
  });
}

export async function requestReminderPermission(): Promise<boolean> {
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  const asked = await Notifications.requestPermissionsAsync();
  return Boolean(asked.granted);
}

export async function scheduleVerifiedDeadlineReminders(
  record: TrackerRecord,
  optedIn: boolean,
): Promise<{ scheduled: StoredReminder[]; skippedReason: string | null }> {
  const plan = planDeadlineReminders({
    opportunityId: record.id,
    organisation: record.organisation,
    programme: record.programme,
    date: record.date,
    deadlineVerified: record.deadlineVerified,
    optedIn,
  });
  if (!plan.reminders.length) {
    return { scheduled: [], skippedReason: plan.skippedReason };
  }
  const allowed = await requestReminderPermission();
  if (!allowed) {
    return { scheduled: [], skippedReason: 'Notification permission was not granted.' };
  }
  await ensureDeadlineChannel();
  await cancelRemindersForOpportunity(record.id);

  const stored: StoredReminder[] = [];
  for (const reminder of plan.reminders) {
    const notificationId = await Notifications.scheduleNotificationAsync({
      content: {
        title: reminder.title,
        body: reminder.body,
        data: { opportunityId: record.id, kind: reminder.kind },
      },
      trigger: {
        type: SchedulableTriggerInputTypes.DATE,
        date: new Date(reminder.fireAt),
        channelId: 'clnch-deadlines',
      },
    });
    stored.push({
      ...reminder,
      notificationId,
      organisation: record.organisation,
      programme: record.programme,
    });
  }
  const existing = (await loadReminders()).filter((item) => item.opportunityId !== record.id);
  await saveReminders([...existing, ...stored]);
  return { scheduled: stored, skippedReason: null };
}

export async function cancelReminder(notificationId: string): Promise<void> {
  await Notifications.cancelScheduledNotificationAsync(notificationId);
  const next = (await loadReminders()).filter((item) => item.notificationId !== notificationId);
  await saveReminders(next);
}

export async function cancelRemindersForOpportunity(opportunityId: string): Promise<void> {
  const current = await loadReminders();
  for (const reminder of current.filter((item) => item.opportunityId === opportunityId)) {
    await Notifications.cancelScheduledNotificationAsync(reminder.notificationId);
  }
  await saveReminders(current.filter((item) => item.opportunityId !== opportunityId));
}

export async function cancelAllReminders(): Promise<void> {
  await Notifications.cancelAllScheduledNotificationsAsync();
  await saveReminders([]);
}

export function reminderKindLabel(kind: PlannedReminder['kind']): string {
  if (kind === '7d') return '7 days before';
  if (kind === '2d') return '2 days before';
  return 'Morning of deadline';
}
