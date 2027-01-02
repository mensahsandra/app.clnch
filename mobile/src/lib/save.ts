import { requireSaveReason } from './reason';
import type { OfflineSaveQueue, QueueEntry } from './queue';

export interface CaptureSaveInput {
  content: string;
  reason: string;
  source: string;
  sourceUrl?: string | null;
  capturedAt: string;
  tags?: string[];
  imageName?: string | null;
}

export interface CaptureSaveResult {
  queued: boolean;
  itemId: string | null;
  captureId: string | null;
}

export interface CaptureWriter {
  isOnline(): Promise<boolean>;
  saveNow(input: CaptureSaveInput & { reason: string }): Promise<{ itemId: string; captureId: string }>;
}

export async function saveCaptureWithReason(
  input: CaptureSaveInput,
  writer: CaptureWriter,
  queue: OfflineSaveQueue,
  userId: string,
  queueId: string,
): Promise<CaptureSaveResult> {
  const reason = requireSaveReason(input.reason);
  const content = input.content.trim();
  if (!content) throw new Error('Cannot save empty content.');

  const payload = { ...input, reason, content };
  const online = await writer.isOnline();
  if (!online) {
    await queue.enqueue({
      id: queueId,
      kind: 'save_capture',
      userId,
      payload,
    });
    return { queued: true, itemId: null, captureId: null };
  }

  try {
    const saved = await writer.saveNow(payload);
    return { queued: false, ...saved };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Save failed';
    if (/network|offline|fetch/i.test(message)) {
      await queue.enqueue({
        id: queueId,
        kind: 'save_capture',
        userId,
        payload,
      });
      return { queued: true, itemId: null, captureId: null };
    }
    throw err;
  }
}

export function queuedCaptureLabel(entry: QueueEntry): string {
  const payload = entry.payload as CaptureSaveInput;
  return payload?.content?.slice(0, 80) || 'Queued save';
}
