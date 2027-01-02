import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { extractOpportunityDraft, type OpportunitySuggestion } from '../lib/api';
import { canSaveWithReason } from '../lib/reason';
import type { IncomingShare } from '../lib/sharePayload';

interface Props {
  pending: IncomingShare;
  saving: boolean;
  error: string | null;
  onSave: (input: { reason: string; suggestion: OpportunitySuggestion | null; confirmOpportunity: boolean }) => void;
  onSkip: () => void;
}

export default function ReasonCard({ pending, saving, error, onSave, onSkip }: Props) {
  const [reason, setReason] = useState('');
  const [extracting, setExtracting] = useState(pending.looksLikeOpportunity);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [alreadySaved, setAlreadySaved] = useState(false);
  const [suggestion, setSuggestion] = useState<OpportunitySuggestion | null>(null);
  const [confirmOpportunity, setConfirmOpportunity] = useState(false);

  useEffect(() => {
    if (!pending.looksLikeOpportunity) return;
    let cancelled = false;
    void extractOpportunityDraft(pending.content, pending.sourceUrl)
      .then((result) => {
        if (cancelled) return;
        setAlreadySaved(Boolean(result.alreadySaved));
        if (result.suggestion) {
          setSuggestion({
            ...result.suggestion,
            date: result.suggestion.date || null,
            deadlineVerified: false,
          });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setExtractError(err instanceof Error ? err.message : 'Could not draft suggested fields.');
      })
      .finally(() => {
        if (!cancelled) setExtracting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pending]);

  return (
    <View className="absolute inset-0 z-50 justify-end bg-black/30">
      <View className="max-h-[92%] rounded-t-3xl bg-cream px-4 pb-8 pt-4">
        <ScrollView>
          <Text className="text-[11px] uppercase tracking-widest text-slate">
            Source · {pending.source}
            {pending.sourceUrl ? ` · ${pending.sourceUrl}` : ''}
          </Text>
          <Text className="mt-1 text-xs text-slate">{new Date(pending.capturedAt).toLocaleString()}</Text>
          <Text className="mt-3 text-sm leading-5 text-charcoal">{pending.content}</Text>

          {extracting && (
            <View className="mt-3 flex-row items-center gap-2">
              <ActivityIndicator color="#F47316" />
              <Text className="text-xs text-slate">Drafting suggested opportunity fields. Nothing is saved yet.</Text>
            </View>
          )}
          {extractError && <Text className="mt-3 text-xs text-error">{extractError}</Text>}
          {alreadySaved && (
            <Text className="mt-3 rounded-lg border border-border bg-fill px-3 py-2 text-sm">already saved</Text>
          )}
          {suggestion && !alreadySaved && (
            <View className="mt-3 rounded-xl border border-border bg-card p-3">
              <Text className="text-xs uppercase tracking-wide text-slate">Suggested · not saved</Text>
              <TextInput
                className="mt-2 rounded-lg border border-border px-2 py-2 text-sm"
                value={suggestion.organisation}
                onChangeText={(organisation) => setSuggestion({ ...suggestion, organisation })}
                placeholder="Organisation"
              />
              <TextInput
                className="mt-2 rounded-lg border border-border px-2 py-2 text-sm"
                value={suggestion.programme}
                onChangeText={(programme) => setSuggestion({ ...suggestion, programme })}
                placeholder="Programme"
              />
              <TextInput
                className="mt-2 rounded-lg border border-border px-2 py-2 text-sm"
                value={suggestion.date || ''}
                onChangeText={(date) => setSuggestion({ ...suggestion, date: date.trim() || null, deadlineVerified: false })}
                placeholder="Deadline YYYY-MM-DD or leave empty"
              />
              <Text className="mt-2 text-xs text-slate">
                Deadline {suggestion.date || 'not found'} · unverified
              </Text>
              <Text className="mt-1 text-xs text-slate">
                Why suggested: extracted from the shared text. Edit anything that looks wrong.
              </Text>
              <Pressable
                className="mt-3 rounded-lg border border-border px-3 py-2"
                onPress={() => setConfirmOpportunity((value) => !value)}
              >
                <Text className="text-sm text-charcoal">
                  {confirmOpportunity ? 'Will also save to Opportunities' : 'Also save to Opportunities after confirm'}
                </Text>
              </Pressable>
            </View>
          )}

          <Text className="mt-4 text-xs text-slate">Why are you saving this?</Text>
          <TextInput
            className="mt-1 rounded-xl border border-border bg-card px-3 py-3 text-sm"
            value={reason}
            onChangeText={setReason}
            placeholder="Required reason"
            multiline
          />
          {error && <Text className="mt-2 text-xs text-error">{error}</Text>}
          <View className="mt-3 flex-row gap-2">
            <Pressable
              disabled={saving || !canSaveWithReason(reason)}
              onPress={() => onSave({ reason: reason.trim(), suggestion, confirmOpportunity })}
              className="flex-1 rounded-xl bg-accent px-3 py-3 disabled:opacity-50"
            >
              <Text className="text-center text-sm font-medium text-white">{saving ? 'Saving…' : 'Save'}</Text>
            </Pressable>
            <Pressable onPress={onSkip} className="rounded-xl border border-border px-4 py-3">
              <Text className="text-sm text-slate">Skip</Text>
            </Pressable>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}
