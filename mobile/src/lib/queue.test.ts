import { describe, expect, it } from 'vitest';
import { createMemoryQueueStorage, OfflineSaveQueue, processQueue } from './queue';
import { saveCaptureWithReason } from './save';

describe('offline save queue', () => {
  it('queues a save when offline and can delete it', async () => {
    const queue = new OfflineSaveQueue(createMemoryQueueStorage());
    const result = await saveCaptureWithReason(
      {
        content: 'A fellowship note',
        reason: 'Need to check eligibility later',
        source: 'clipboard',
        capturedAt: '2027-01-02T00:00:00.000Z',
      },
      {
        isOnline: async () => false,
        saveNow: async () => ({ itemId: 'i1', captureId: 'c1' }),
      },
      queue,
      'user-1',
      'queued-1',
    );
    expect(result.queued).toBe(true);
    expect((await queue.list()).map((entry) => entry.id)).toEqual(['queued-1']);
    await queue.remove('queued-1');
    expect(await queue.list()).toEqual([]);
  });

  it('syncs queued saves when the writer succeeds', async () => {
    const queue = new OfflineSaveQueue(createMemoryQueueStorage());
    await queue.enqueue({
      id: 'queued-2',
      kind: 'save_capture',
      userId: 'user-1',
      payload: { content: 'note', reason: 'keep this' },
    });
    const result = await processQueue(queue, async () => 'ok');
    expect(result).toEqual({ ok: 1, failed: 0, remaining: 0 });
  });
});
