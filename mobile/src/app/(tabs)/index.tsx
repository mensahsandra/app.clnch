import { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import Screen from '../../components/Screen';
import { useCapture } from '../../context/CaptureContext';
import { buildSharePayload } from '../../lib/sharePayload';

export default function CaptureScreen() {
  const capture = useCapture();
  const [draft, setDraft] = useState('');
  const [error, setError] = useState<string | null>(null);

  return (
    <Screen
      title="Capture"
      subtitle="Share to CLNCH from another app, paste on purpose, or type a note. A reason is required before anything is saved."
    >
      {capture.pauseCapture && (
        <Text className="mb-3 rounded-lg bg-fill px-3 py-2 text-sm">Capture is paused in Settings.</Text>
      )}
      <Pressable
        className="mb-3 rounded-xl bg-accent px-3 py-3"
        onPress={() => {
          setError(null);
          void capture.pasteFromClipboard().catch((err) => {
            setError(err instanceof Error ? err.message : 'Could not read the clipboard.');
          });
        }}
      >
        <Text className="text-center font-medium text-white">Paste from clipboard</Text>
      </Pressable>
      <Text className="mb-3 text-xs text-slate">
        Android only lets CLNCH read the clipboard after you tap this button.
      </Text>
      <TextInput
        className="min-h-[100px] rounded-xl border border-border bg-card px-3 py-3"
        multiline
        placeholder="Or type a note or URL"
        value={draft}
        onChangeText={setDraft}
      />
      <Pressable
        className="mt-2 rounded-xl border border-border px-3 py-3"
        onPress={() => {
          if (!draft.trim()) return;
          capture.openManual(buildSharePayload({ text: draft, source: 'manual' }));
          setDraft('');
        }}
      >
        <Text className="text-center text-charcoal">Review before saving</Text>
      </Pressable>
      {error && <Text className="mt-2 text-sm text-error">{error}</Text>}

      <View className="mt-6">
        <Text className="mb-2 text-sm font-semibold text-charcoal">Offline save queue</Text>
        {capture.queue.length === 0 ? (
          <Text className="text-sm text-slate">No queued saves.</Text>
        ) : (
          capture.queue.map((entry) => (
            <View key={entry.id} className="mb-2 rounded-xl border border-border bg-card p-3">
              <Text className="text-sm text-charcoal">{entry.kind}</Text>
              <Text className="text-xs text-slate">{entry.createdAt}</Text>
              {entry.lastError && <Text className="text-xs text-slate">{entry.lastError}</Text>}
              <Pressable onPress={() => void capture.deleteQueued(entry.id)}>
                <Text className="mt-2 text-sm text-error">Delete queued save</Text>
              </Pressable>
            </View>
          ))
        )}
        <Pressable className="mt-2 rounded-xl border border-border px-3 py-2" onPress={() => void capture.syncQueue()}>
          <Text className="text-center text-sm">{capture.syncing ? 'Syncing…' : 'Sync queued saves'}</Text>
        </Pressable>
      </View>
    </Screen>
  );
}
