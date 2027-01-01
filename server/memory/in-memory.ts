import { randomUUID } from 'crypto';
import {
  labelSearchHit,
  type ConfirmedMemoryInput,
  type MemoryAddResult,
  type MemoryLayer,
  type MemorySearchHit,
} from './types.ts';

interface StoredMemory {
  memoryId: string;
  userId: string;
  text: string;
  supabaseTable: string;
  supabaseId: string;
  reason: string;
  source: string;
}

/**
 * Process-local store used by tests. Production never selects this layer.
 */
export class InMemoryMemoryLayer implements MemoryLayer {
  readonly id = 'mem0' as const;
  private readonly rows: StoredMemory[] = [];

  async add(input: ConfirmedMemoryInput): Promise<MemoryAddResult> {
    const memoryId = randomUUID();
    this.rows.push({
      memoryId,
      userId: input.userId,
      text: input.content.trim(),
      supabaseTable: input.supabaseTable,
      supabaseId: input.supabaseId,
      reason: input.reason.trim(),
      source: input.source.trim(),
    });
    return { written: true, memoryIds: [memoryId] };
  }

  async search(userId: string, query: string, limit = 8): Promise<MemorySearchHit[]> {
    const needle = query.trim().toLowerCase();
    return this.rows
      .filter((row) => row.userId === userId)
      .filter((row) => !needle || row.text.toLowerCase().includes(needle) || row.reason.toLowerCase().includes(needle))
      .slice(0, limit)
      .map((row) =>
        labelSearchHit({
          memoryId: row.memoryId,
          text: row.text,
          score: 1,
          supabaseTable: row.supabaseTable,
          supabaseId: row.supabaseId,
          reason: row.reason,
          source: row.source,
        }),
      );
  }

  async deleteBySupabaseId(userId: string, supabaseTable: string, supabaseId: string): Promise<number> {
    const before = this.rows.length;
    for (let i = this.rows.length - 1; i >= 0; i -= 1) {
      const row = this.rows[i];
      if (row.userId === userId && row.supabaseTable === supabaseTable && row.supabaseId === supabaseId) {
        this.rows.splice(i, 1);
      }
    }
    return before - this.rows.length;
  }

  async purgeUser(userId: string): Promise<number> {
    const before = this.rows.length;
    for (let i = this.rows.length - 1; i >= 0; i -= 1) {
      if (this.rows[i].userId === userId) this.rows.splice(i, 1);
    }
    return before - this.rows.length;
  }

  snapshot(): StoredMemory[] {
    return this.rows.map((row) => ({ ...row }));
  }
}
