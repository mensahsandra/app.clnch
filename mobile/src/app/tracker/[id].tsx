import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import {
  TRACKER_STATUSES,
  type TrackerRecord,
  type TrackerStatus,
} from '../../../../src/lib/opportunityTracker';
import { changeTrackerStatus, listTrackerActivity, listTrackerRecords, saveTrackerRecord } from '../../lib/supabase';
import { deadlineHonesty } from '../../lib/deadlines';
import {
  evaluateOpportunity,
  saveAcceptedEvaluation,
  checkDeadline,
  type OpportunityEvaluation,
} from '../../lib/api';
import { cancelReminder, reminderKindLabel, scheduleVerifiedDeadlineReminders } from '../../lib/notifications';
import { loadReminders, type StoredReminder } from '../../lib/storage';

export default function TrackerDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const [record, setRecord] = useState<TrackerRecord | null>(null);
  const [evidence, setEvidence] = useState('');
  const [nextStatus, setNextStatus] = useState<TrackerStatus>('Interested');
  const [activity, setActivity] = useState<{ action: string; evidence: string | null; created_at: string }[]>([]);
  const [evaluation, setEvaluation] = useState<OpportunityEvaluation | null>(null);
  const [evalContent, setEvalContent] = useState('');
  const [checkText, setCheckText] = useState<string | null>(null);
  const [reminders, setReminders] = useState<StoredReminder[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = useCallback(async () => {
    const records = await listTrackerRecords();
    const found = records.find((item) => item.id === id) || null;
    setRecord(found);
    if (found) {
      setNextStatus(found.status);
      setEvalContent([found.programme, found.organisation, found.url].filter(Boolean).join('\n'));
      setActivity(await listTrackerActivity(found.id));
      setReminders((await loadReminders()).filter((item) => item.opportunityId === found.id));
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      void reload().catch((err) => setMessage(err instanceof Error ? err.message : 'Could not load.'));
    }, [reload]),
  );

  if (!record) {
    return (
      <View className="flex-1 bg-cream p-4">
        <Text>{message || 'Loading…'}</Text>
      </View>
    );
  }

  const honesty = deadlineHonesty(record);

  return (
    <ScrollView className="flex-1 bg-cream px-4" contentContainerStyle={{ paddingBottom: 40 }}>
      <Text className="mt-4 text-xl font-semibold text-charcoal">{record.organisation}</Text>
      <Text className="text-sm text-slate">{record.programme}</Text>
      <Text className="mt-2 text-sm">Why: {record.userReason}</Text>
      <Text className="text-xs text-slate">Source: {record.url || record.source}</Text>
      <Text className="text-xs text-slate">
        Deadline {honesty.dateLabel} · {honesty.verificationLabel}
      </Text>
      <Text className="mt-1 text-xs text-slate">{honesty.message}</Text>
      <Text className="mt-1 text-xs text-slate">Last activity: {record.lastActivityAt || 'not found'}</Text>

      <Text className="mt-4 text-xs text-slate">Next action</Text>
      <TextInput
        className="rounded-xl border border-border bg-card px-3 py-2"
        value={record.nextAction}
        onChangeText={(nextAction) => setRecord({ ...record, nextAction })}
      />
      <Text className="mt-2 text-xs text-slate">Date YYYY-MM-DD, leave empty if unknown</Text>
      <TextInput
        className="rounded-xl border border-border bg-card px-3 py-2"
        value={record.date || ''}
        onChangeText={(date) => setRecord({ ...record, date: date.trim() || null, deadlineVerified: false })}
      />
      <Pressable
        className="mt-2 rounded-xl border border-border px-3 py-2"
        onPress={() => {
          void saveTrackerRecord(record)
            .then((saved) => {
              setRecord(saved);
              setMessage('Edits saved. Deadline stays unverified until you confirm it.');
            })
            .catch((err) => setMessage(err instanceof Error ? err.message : 'Save failed.'));
        }}
      >
        <Text className="text-center">Save edits</Text>
      </Pressable>

      <Text className="mt-4 text-xs text-slate">Status evidence (required to change status)</Text>
      <TextInput
        className="rounded-xl border border-border bg-card px-3 py-2"
        value={evidence}
        onChangeText={setEvidence}
        placeholder="What happened?"
      />
      <ScrollView horizontal className="mt-2">
        {TRACKER_STATUSES.map((status) => (
          <Pressable
            key={status}
            onPress={() => setNextStatus(status)}
            className={`mr-2 rounded-full px-3 py-1 ${nextStatus === status ? 'bg-accent' : 'bg-fill'}`}
          >
            <Text className={`text-xs ${nextStatus === status ? 'text-white' : 'text-charcoal'}`}>{status}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <Pressable
        className="mt-2 rounded-xl bg-accent px-3 py-2"
        onPress={() => {
          void changeTrackerStatus(record, nextStatus, evidence)
            .then((saved) => {
              setRecord(saved);
              setEvidence('');
              setMessage('Status updated because you asked.');
              return reload();
            })
            .catch((err) => setMessage(err instanceof Error ? err.message : 'Status change failed.'));
        }}
      >
        <Text className="text-center text-white">Update status</Text>
      </Pressable>

      <Pressable
        className="mt-3 rounded-xl border border-border px-3 py-2"
        disabled={!record.url || busy}
        onPress={() => {
          setBusy(true);
          void checkDeadline(record.url)
            .then((result) => setCheckText(result.excerpt || 'No deadline text found.'))
            .catch((err) => setMessage(err instanceof Error ? err.message : 'Deadline check failed.'))
            .finally(() => setBusy(false));
        }}
      >
        <Text className="text-center">Check deadline</Text>
      </Pressable>
      {checkText && (
        <View className="mt-2 rounded-xl border border-border p-3">
          <Text className="text-xs text-slate">{checkText}</Text>
          <Pressable
            className="mt-2"
            onPress={() => {
              const next = {
                ...record,
                deadlineVerified: Boolean(record.date),
                deadlineCheckedAt: new Date().toISOString(),
                deadlineSourceUrl: record.url,
                deadlineText: checkText.slice(0, 180),
              };
              void saveTrackerRecord(next).then(setRecord);
            }}
          >
            <Text className="text-sm text-accent">Confirm this deadline text</Text>
          </Pressable>
        </View>
      )}

      <Pressable
        className="mt-3 rounded-xl border border-border px-3 py-2"
        onPress={() => {
          void scheduleVerifiedDeadlineReminders(record, true)
            .then(async (result) => {
              setMessage(result.skippedReason || `Scheduled ${result.scheduled.length} reminder(s).`);
              setReminders((await loadReminders()).filter((item) => item.opportunityId === record.id));
            })
            .catch((err) => setMessage(err instanceof Error ? err.message : 'Could not schedule reminders.'));
        }}
      >
        <Text className="text-center">Opt in to deadline reminders</Text>
      </Pressable>
      {reminders.map((reminder) => (
        <View key={reminder.notificationId} className="mt-2 rounded-xl border border-border p-3">
          <Text className="text-sm">{reminderKindLabel(reminder.kind)}</Text>
          <Text className="text-xs text-slate">{new Date(reminder.fireAt).toLocaleString()}</Text>
          <Pressable
            onPress={() => {
              void cancelReminder(reminder.notificationId).then(async () => {
                setReminders((await loadReminders()).filter((item) => item.opportunityId === record.id));
              });
            }}
          >
            <Text className="mt-1 text-sm text-error">Cancel reminder</Text>
          </Pressable>
        </View>
      ))}

      <Text className="mt-4 text-sm font-semibold">Evaluate fit</Text>
      <Text className="text-xs text-slate">Uses your saved reason. Nothing is stored until you accept.</Text>
      <Pressable
        className="mt-2 rounded-xl border border-border px-3 py-2"
        onPress={() => {
          setBusy(true);
          void evaluateOpportunity({
            reason: record.userReason,
            content: evalContent || record.url,
            sourceUrl: record.url,
          })
            .then((result) => setEvaluation(result.evaluation))
            .catch((err) => setMessage(err instanceof Error ? err.message : 'Evaluation failed.'))
            .finally(() => setBusy(false));
        }}
      >
        <Text className="text-center">{busy ? 'Working…' : 'Evaluate fit'}</Text>
      </Pressable>
      {evaluation && (
        <View className="mt-3 rounded-xl border border-border bg-card p-3">
          <Text className="font-medium">
            {evaluation.overall_score} · {evaluation.label}
          </Text>
          <Text className="mt-1 text-xs text-slate">
            Provider: {evaluation.metadata.model_provider} · {evaluation.metadata.model_name}
          </Text>
          <Text className="mt-2 text-sm">{evaluation.summary}</Text>
          <Text className="mt-2 text-xs font-semibold">Reasons</Text>
          {evaluation.strengths.map((item) => (
            <Text key={item.claim} className="text-xs text-slate">
              {item.claim}
            </Text>
          ))}
          <Text className="mt-2 text-xs font-semibold">Gaps</Text>
          {evaluation.gaps.map((item) => (
            <Text key={item.claim} className="text-xs text-slate">
              {item.claim}
            </Text>
          ))}
          <Pressable
            className="mt-3 rounded-xl bg-accent px-3 py-2"
            onPress={() => {
              void saveAcceptedEvaluation({
                reason: record.userReason,
                content: evalContent || record.url,
                source: 'mobile',
                tags: ['opportunity'],
                sourceUrl: record.url,
                evaluation,
              })
                .then(() => setMessage('Evaluation saved because you accepted it.'))
                .catch((err) => setMessage(err instanceof Error ? err.message : 'Could not save evaluation.'));
            }}
          >
            <Text className="text-center text-white">Accept and save evaluation</Text>
          </Pressable>
        </View>
      )}

      <Text className="mt-4 text-sm font-semibold">Activity</Text>
      {activity.map((item) => (
        <Text key={item.created_at + item.action} className="text-xs text-slate">
          {item.created_at}: {item.action} {item.evidence ? `— ${item.evidence}` : ''}
        </Text>
      ))}
      {message && <Text className="mt-3 text-sm text-slate">{message}</Text>}
    </ScrollView>
  );
}
