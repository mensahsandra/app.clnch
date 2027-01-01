import type { ConfirmedMemoryInput, MemoryAddResult, MemoryLayer, MemorySearchHit } from './types.ts';

export class NoopMemoryLayer implements MemoryLayer {
  readonly id = 'off' as const;

  async add(_input: ConfirmedMemoryInput): Promise<MemoryAddResult> {
    return { written: false, memoryIds: [], skippedReason: 'layer_off' };
  }

  async search(_userId: string, _query: string, _limit?: number): Promise<MemorySearchHit[]> {
    return [];
  }

  async deleteBySupabaseId(_userId: string, _supabaseTable: string, _supabaseId: string): Promise<number> {
    return 0;
  }

  async purgeUser(_userId: string): Promise<number> {
    return 0;
  }
}
