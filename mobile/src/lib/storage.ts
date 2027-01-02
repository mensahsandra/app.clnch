import AsyncStorage from '@react-native-async-storage/async-storage';
import type { QueueEntry, QueueStorage } from './queue';
import type { PlannedReminder } from './deadlines';

const QUEUE_KEY = 'clnch.mobile.queue.v1';
const SETTINGS_KEY = 'clnch.mobile.settings.v1';
const REMINDERS_KEY = 'clnch.mobile.reminders.v1';
const LOCAL_ITEMS_KEY = 'clnch.mobile.localItems.v1';

export interface MobileSettings {
  apiBaseUrl: string;
  pauseCapture: boolean;
}

export const DEFAULT_SETTINGS: MobileSettings = {
  apiBaseUrl: '',
  pauseCapture: false,
};

export const asyncQueueStorage: QueueStorage = {
  async read() {
    try {
      const raw = await AsyncStorage.getItem(QUEUE_KEY);
      return raw ? (JSON.parse(raw) as QueueEntry[]) : [];
    } catch {
      return [];
    }
  },
  async write(entries) {
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(entries));
  },
};

export async function loadSettings(): Promise<MobileSettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_KEY);
    return raw ? { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as MobileSettings) } : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(settings: MobileSettings): Promise<void> {
  await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}

export interface StoredReminder extends PlannedReminder {
  notificationId: string;
  organisation: string;
  programme: string;
}

export async function loadReminders(): Promise<StoredReminder[]> {
  try {
    const raw = await AsyncStorage.getItem(REMINDERS_KEY);
    return raw ? (JSON.parse(raw) as StoredReminder[]) : [];
  } catch {
    return [];
  }
}

export async function saveReminders(reminders: StoredReminder[]): Promise<void> {
  await AsyncStorage.setItem(REMINDERS_KEY, JSON.stringify(reminders));
}

export async function clearLocalMobileData(): Promise<void> {
  await AsyncStorage.multiRemove([QUEUE_KEY, SETTINGS_KEY, REMINDERS_KEY, LOCAL_ITEMS_KEY]);
}
