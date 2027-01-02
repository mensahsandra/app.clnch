import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import Screen from '../../components/Screen';
import { listTrackerRecords } from '../../lib/supabase';
import { deadlineHonesty } from '../../lib/deadlines';
import {
  TRACKER_STATUSES,
  doFirstList,
  filterTrackerRecords,
  nudgeFor,
  type TrackerRecord,
  type TrackerStatus,
} from '../../../../src/lib/opportunityTracker';

export default function TrackerScreen() {
  const router = useRouter();
  const [records, setRecords] = useState<TrackerRecord[]>([]);
  const [status, setStatus] = useState<TrackerStatus | 'all'>('all');
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setRecords(await listTrackerRecords());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load the tracker.');
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  const filtered = useMemo(
    () => filterTrackerRecords(records, { status, type: 'all', fit: 'all', query }),
    [records, status, query],
  );
  const first = useMemo(() => doFirstList(filtered).slice(0, 6), [filtered]);

  return (
    <Screen title="Opportunities" subtitle="Do first uses the same upcoming-date order as the web tracker.">
      {error && <Text className="mb-2 text-sm text-error">{error}</Text>}
      <Text className="mb-2 text-sm font-semibold">Do first</Text>
      {first.map((record) => {
        const honesty = deadlineHonesty(record);
        const nudge = nudgeFor(record);
        return (
          <Pressable
            key={record.id}
            className="mb-2 rounded-xl border border-border bg-card p-3"
            onPress={() => router.push(`/tracker/${record.id}`)}
          >
            <Text className="font-medium text-charcoal">
              {record.organisation} — {record.nextAction || 'No next action'}
            </Text>
            <Text className="text-xs text-slate">
              {honesty.dateLabel} · {honesty.verificationLabel}
              {nudge ? ` · ${nudge}` : ''}
            </Text>
          </Pressable>
        );
      })}

      <ScrollView horizontal className="mb-3 mt-4" showsHorizontalScrollIndicator={false}>
        {(['all', ...TRACKER_STATUSES] as (TrackerStatus | 'all')[]).map((item) => (
          <Pressable
            key={item}
            onPress={() => setStatus(item)}
            className={`mr-2 rounded-full px-3 py-1 ${status === item ? 'bg-accent' : 'bg-fill'}`}
          >
            <Text className={`text-xs ${status === item ? 'text-white' : 'text-charcoal'}`}>{item}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <TextInput
        className="mb-3 rounded-xl border border-border bg-card px-3 py-2"
        placeholder="Search tracker"
        value={query}
        onChangeText={setQuery}
      />
      {filtered.map((record) => {
        const honesty = deadlineHonesty(record);
        return (
          <Pressable
            key={record.id}
            className="mb-2 rounded-xl border border-border bg-card p-3"
            onPress={() => router.push(`/tracker/${record.id}`)}
          >
            <Text className="font-medium text-charcoal">{record.organisation}</Text>
            <Text className="text-sm text-slate">{record.programme}</Text>
            <Text className="mt-1 text-xs text-slate">
              {record.status} · {honesty.dateLabel} · {honesty.verificationLabel}
            </Text>
            <Text className="mt-1 text-xs text-slate">Why: {record.userReason || 'not stated'}</Text>
            <Text className="text-xs text-slate">Source: {record.url || record.source}</Text>
          </Pressable>
        );
      })}
    </Screen>
  );
}
