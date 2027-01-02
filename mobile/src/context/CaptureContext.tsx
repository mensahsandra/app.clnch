import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { useShareIntentContext } from 'expo-share-intent';
import { OfflineSaveQueue, processQueue, type QueueEntry } from '../lib/queue';
import { asyncQueueStorage, loadSettings } from '../lib/storage';
import { isOnline } from '../lib/network';
import { newId } from '../lib/ids';
import { saveCaptureWithReason, type CaptureSaveInput } from '../lib/save';
import { insertCapture, insertItem, getUser } from '../lib/supabase';
import { confirmOpportunityDraft, type OpportunitySuggestion } from '../lib/api';
import { buildSharePayload, type IncomingShare } from '../lib/sharePayload';
import { requireSaveReason } from '../lib/reason';

interface CaptureContextValue {
  pending: IncomingShare | null;
  pauseCapture: boolean;
  queue: QueueEntry[];
  syncing: boolean;
  openManual: (share: IncomingShare) => void;
  pasteFromClipboard: () => Promise<void>;
  skipPending: () => void;
  savePending: (input: {
    reason: string;
    suggestion?: OpportunitySuggestion | null;
    confirmOpportunity: boolean;
  }) => Promise<{ queued: boolean; alreadySaved?: boolean }>;
  refreshQueue: () => Promise<void>;
  deleteQueued: (id: string) => Promise<void>;
  syncQueue: () => Promise<void>;
  reloadSettings: () => Promise<void>;
}

const CaptureContext = createContext<CaptureContextValue | null>(null);
const queue = new OfflineSaveQueue(asyncQueueStorage);

async function persistCapture(input: CaptureSaveInput): Promise<{ itemId: string; captureId: string }> {
  const item = await insertItem({
    content: input.content,
    reason: input.reason,
    source: input.source,
    tags: input.tags || (input.sourceUrl ? ['link'] : ['note']),
  });
  const captureId = await insertCapture({
    title: input.sourceUrl || input.content.slice(0, 80),
    content: input.content,
    reason: input.reason,
    sourceUrl: input.sourceUrl,
    captureType: input.imageName ? 'screenshot' : input.sourceUrl ? 'link' : 'note',
    sourceLabel: input.source,
    legacyId: item.id,
  });
  return { itemId: item.id, captureId };
}

export function CaptureProvider({ children }: { children: ReactNode }) {
  const share = useShareIntentContext();
  const [pending, setPending] = useState<IncomingShare | null>(null);
  const [pauseCapture, setPauseCapture] = useState(false);
  const [entries, setEntries] = useState<QueueEntry[]>([]);
  const [syncing, setSyncing] = useState(false);

  const refreshQueue = useCallback(async () => {
    setEntries(await queue.list());
  }, []);

  const reloadSettings = useCallback(async () => {
    const settings = await loadSettings();
    setPauseCapture(settings.pauseCapture);
  }, []);

  const syncQueue = useCallback(async () => {
    setSyncing(true);
    try {
      await processQueue(queue, async (entry) => {
        try {
          if (entry.kind === 'save_capture') {
            await persistCapture(entry.payload as CaptureSaveInput);
            return 'ok';
          }
          if (entry.kind === 'confirm_opportunity') {
            const payload = entry.payload as { reason: string; suggestion: OpportunitySuggestion };
            await confirmOpportunityDraft(payload.reason, payload.suggestion);
            return 'ok';
          }
          return 'permanent';
        } catch (err) {
          const message = err instanceof Error ? err.message : '';
          if (/already saved/i.test(message)) return 'ok';
          if (/network|offline|fetch|Failed to fetch/i.test(message)) return 'retry';
          return 'retry';
        }
      });
      await refreshQueue();
    } finally {
      setSyncing(false);
    }
  }, [refreshQueue]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (cancelled) return;
      await reloadSettings();
      await refreshQueue();
      await syncQueue();
    })();
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void syncQueue();
    });
    return () => {
      cancelled = true;
      sub.remove();
    };
  }, [refreshQueue, reloadSettings, syncQueue]);

  useEffect(() => {
    if (!share.hasShareIntent) return;
    void (async () => {
      const settings = await loadSettings();
      if (settings.pauseCapture) {
        share.resetShareIntent();
        return;
      }
      const payload = buildSharePayload({
        text: share.shareIntent.text,
        webUrl: share.shareIntent.webUrl,
        files: share.shareIntent.files || [],
        source: 'share',
      });
      if (payload.content) setPending(payload);
      share.resetShareIntent();
    })();
  }, [share.hasShareIntent, share.shareIntent, share]);

  const value = useMemo<CaptureContextValue>(
    () => ({
      pending,
      pauseCapture,
      queue: entries,
      syncing,
      openManual(next) {
        setPending(next);
      },
      async pasteFromClipboard() {
        const settings = await loadSettings();
        if (settings.pauseCapture) {
          throw new Error('Capture is paused in Settings.');
        }
        const text = (await Clipboard.getStringAsync()).trim();
        if (!text) throw new Error('Clipboard is empty.');
        setPending(buildSharePayload({ text, source: 'clipboard' }));
      },
      skipPending() {
        setPending(null);
      },
      async savePending({ reason, suggestion, confirmOpportunity }) {
        if (!pending) throw new Error('Nothing to save.');
        const user = await getUser();
        if (!user) throw new Error('Sign in before saving.');
        const trimmed = requireSaveReason(reason);
        const result = await saveCaptureWithReason(
          {
            content: pending.content,
            reason: trimmed,
            source: pending.source,
            sourceUrl: pending.sourceUrl,
            capturedAt: pending.capturedAt,
            imageName: pending.imageName,
            tags: pending.looksLikeOpportunity ? ['opportunity'] : ['note'],
          },
          {
            isOnline,
            saveNow: persistCapture,
          },
          queue,
          user.id,
          newId(),
        );

        let alreadySaved = false;
        if (confirmOpportunity && suggestion) {
          const online = await isOnline();
          if (!online || result.queued) {
            await queue.enqueue({
              id: newId(),
              kind: 'confirm_opportunity',
              userId: user.id,
              payload: { reason: trimmed, suggestion },
            });
          } else {
            const confirmed = await confirmOpportunityDraft(trimmed, suggestion);
            alreadySaved = Boolean(confirmed.alreadySaved);
          }
        }
        setPending(null);
        await refreshQueue();
        return { queued: result.queued, alreadySaved };
      },
      refreshQueue,
      async deleteQueued(id) {
        await queue.remove(id);
        await refreshQueue();
      },
      syncQueue,
      reloadSettings,
    }),
    [pending, pauseCapture, entries, syncing, refreshQueue, syncQueue, reloadSettings],
  );

  return <CaptureContext.Provider value={value}>{children}</CaptureContext.Provider>;
}

export function useCapture(): CaptureContextValue {
  const value = useContext(CaptureContext);
  if (!value) throw new Error('useCapture must be used inside CaptureProvider');
  return value;
}
