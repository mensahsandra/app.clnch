import { useEffect, useState } from 'react';
import { Alert, Pressable, Switch, Text, TextInput, View } from 'react-native';
import Screen from '../../components/Screen';
import { useAuth } from '../../context/AuthContext';
import { useCapture } from '../../context/CaptureContext';
import { cancelAllReminders, reminderKindLabel } from '../../lib/notifications';
import { clearLocalMobileData, loadReminders, loadSettings, saveSettings, type StoredReminder } from '../../lib/storage';

export default function SettingsScreen() {
  const auth = useAuth();
  const capture = useCapture();
  const [apiBaseUrl, setApiBaseUrl] = useState('');
  const [pauseCapture, setPauseCapture] = useState(false);
  const [reminders, setReminders] = useState<StoredReminder[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void loadSettings().then((settings) => {
      setApiBaseUrl(settings.apiBaseUrl || process.env.EXPO_PUBLIC_CLNCH_API_URL || '');
      setPauseCapture(settings.pauseCapture);
    });
    void loadReminders().then(setReminders);
  }, []);

  return (
    <Screen title="Settings" subtitle="Local controls only. Signing out does not delete cloud records.">
      <Text className="text-xs text-slate">CLNCH API URL</Text>
      <TextInput
        className="mt-1 rounded-xl border border-border bg-card px-3 py-2"
        autoCapitalize="none"
        value={apiBaseUrl}
        onChangeText={setApiBaseUrl}
        placeholder="https://your-clnch-api"
      />
      <View className="mt-4 flex-row items-center justify-between">
        <Text className="text-sm text-charcoal">Pause capture</Text>
        <Switch value={pauseCapture} onValueChange={setPauseCapture} />
      </View>
      <Pressable
        className="mt-3 rounded-xl bg-accent px-3 py-3"
        onPress={() => {
          void saveSettings({ apiBaseUrl: apiBaseUrl.trim(), pauseCapture })
            .then(() => capture.reloadSettings())
            .then(() => setMessage('Settings saved on this phone.'));
        }}
      >
        <Text className="text-center text-white">Save settings</Text>
      </Pressable>

      <Text className="mt-6 text-sm font-semibold">Scheduled reminders</Text>
      {reminders.length === 0 && <Text className="text-sm text-slate">No reminders scheduled.</Text>}
      {reminders.map((reminder) => (
        <Text key={reminder.notificationId} className="mt-1 text-xs text-slate">
          {reminder.organisation} · {reminderKindLabel(reminder.kind)} · {new Date(reminder.fireAt).toLocaleString()}
        </Text>
      ))}

      <Pressable
        className="mt-6 rounded-xl border border-border px-3 py-3"
        onPress={() => void auth.signOut()}
      >
        <Text className="text-center">Sign out</Text>
      </Pressable>
      <Pressable
        className="mt-2 rounded-xl border border-border px-3 py-3"
        onPress={() => {
          Alert.alert('Delete local data?', 'This clears the offline queue, settings, and scheduled reminders on this phone.', [
            { text: 'Cancel', style: 'cancel' },
            {
              text: 'Delete',
              style: 'destructive',
              onPress: () => {
                void cancelAllReminders()
                  .then(() => clearLocalMobileData())
                  .then(() => capture.refreshQueue())
                  .then(() => {
                    setReminders([]);
                    setMessage('Local data deleted.');
                  });
              },
            },
          ]);
        }}
      >
        <Text className="text-center text-error">Delete local data</Text>
      </Pressable>
      {message && <Text className="mt-3 text-sm text-slate">{message}</Text>}
    </Screen>
  );
}
