import { describe, expect, it } from 'vitest';
import { canSaveWithReason, requireSaveReason } from './reason';
import { saveCaptureWithReason } from './save';
import { createMemoryQueueStorage, OfflineSaveQueue } from './queue';

describe('reason-required save', () => {
  it('rejects an empty reason', () => {
    expect(canSaveWithReason('   ')).toBe(false);
    expect(() => requireSaveReason('')).toThrow(/reason is required/i);
  });

  it('does not write or queue when the reason is missing', async () => {
    const queue = new OfflineSaveQueue(createMemoryQueueStorage());
    await expect(
      saveCaptureWithReason(
        {
          content: 'https://example.com/job',
          reason: '  ',
          source: 'share',
          capturedAt: '2027-01-02T00:00:00.000Z',
        },
        {
          isOnline: async () => true,
          saveNow: async () => {
            throw new Error('should not save');
          },
        },
        queue,
        'user-1',
        'q1',
      ),
    ).rejects.toThrow(/reason is required/i);
    expect(await queue.list()).toEqual([]);
  });
});
