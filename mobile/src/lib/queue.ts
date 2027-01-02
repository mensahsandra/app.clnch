export type QueueKind = 'save_capture' | 'confirm_opportunity' | 'status_change' | 'delete_item';

export interface QueueEntry {
  id: string;
  kind: QueueKind;
  userId: string;
  payload: unknown;
  createdAt: string;
  lastError: string | null;
}

export interface QueueStorage {
  read(): Promise<QueueEntry[]>;
  write(entries: QueueEntry[]): Promise<void>;
}

export function createMemoryQueueStorage(initial: QueueEntry[] = []): QueueStorage {
  let entries = [...initial];
  return {
    async read() {
      return [...entries];
    },
    async write(next) {
      entries = [...next];
    },
  };
}

export class OfflineSaveQueue {
  constructor(private readonly storage: QueueStorage) {}

  async list(): Promise<QueueEntry[]> {
    const entries = await this.storage.read();
    return [...entries].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  async enqueue(entry: Omit<QueueEntry, 'createdAt' | 'lastError'> & { createdAt?: string }): Promise<QueueEntry> {
    const full: QueueEntry = {
      ...entry,
      createdAt: entry.createdAt || new Date().toISOString(),
      lastError: null,
    };
    const current = await this.storage.read();
    await this.storage.write([...current.filter((item) => item.id !== full.id), full]);
    return full;
  }

  async remove(id: string): Promise<void> {
    const current = await this.storage.read();
    await this.storage.write(current.filter((item) => item.id !== id));
  }

  async markError(id: string, error: string): Promise<void> {
    const current = await this.storage.read();
    await this.storage.write(
      current.map((item) => (item.id === id ? { ...item, lastError: error } : item)),
    );
  }

  async clear(): Promise<void> {
    await this.storage.write([]);
  }
}

export type QueueApplyResult = 'ok' | 'retry' | 'permanent';

export async function processQueue(
  queue: OfflineSaveQueue,
  apply: (entry: QueueEntry) => Promise<QueueApplyResult>,
): Promise<{ ok: number; failed: number; remaining: number }> {
  const entries = await queue.list();
  let ok = 0;
  let failed = 0;
  for (const entry of entries) {
    const result = await apply(entry);
    if (result === 'ok' || result === 'permanent') {
      await queue.remove(entry.id);
      ok += 1;
    } else {
      await queue.markError(entry.id, 'Waiting to sync');
      failed += 1;
    }
  }
  const remaining = (await queue.list()).length;
  return { ok, failed, remaining };
}
