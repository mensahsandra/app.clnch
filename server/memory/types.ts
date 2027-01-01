export type MemoryLayerId = 'off' | 'mem0';

export type ConfirmedMemoryTable =
  | 'items'
  | 'opportunity_evaluations'
  | 'opportunities'
  | 'user_memories';

export interface ConfirmedMemoryInput {
  confirmed: true;
  userId: string;
  content: string;
  reason: string;
  source: string;
  supabaseTable: ConfirmedMemoryTable;
  supabaseId: string;
  extra?: Record<string, string>;
}

export interface MemorySearchHit {
  memoryId: string;
  text: string;
  score?: number;
  supabaseTable: string | null;
  supabaseId: string | null;
  reason: string | null;
  source: string | null;
  label: string;
}

export interface MemoryAddResult {
  written: boolean;
  memoryIds: string[];
  skippedReason?: string;
}

export interface MemoryLayer {
  id: MemoryLayerId;
  add(input: ConfirmedMemoryInput): Promise<MemoryAddResult>;
  search(userId: string, query: string, limit?: number): Promise<MemorySearchHit[]>;
  deleteBySupabaseId(userId: string, supabaseTable: string, supabaseId: string): Promise<number>;
  purgeUser(userId: string): Promise<number>;
}

export function formatRecalledContext(hits: MemorySearchHit[]): string {
  if (!hits.length) return 'not stated';
  return hits
    .map((hit) => {
      const origin = hit.supabaseTable && hit.supabaseId
        ? `${hit.supabaseTable}:${hit.supabaseId}`
        : 'supabase id missing';
      const reason = hit.reason?.trim() || 'not stated';
      const source = hit.source?.trim() || 'not stated';
      return `- [${origin}] ${hit.text}\n  reason: ${reason}\n  source: ${source}`;
    })
    .join('\n');
}

export function labelSearchHit(hit: Omit<MemorySearchHit, 'label'>): MemorySearchHit {
  const origin = hit.supabaseTable && hit.supabaseId
    ? `${hit.supabaseTable}:${hit.supabaseId}`
    : 'unlinked';
  return {
    ...hit,
    label: `Recalled context from ${origin}`,
  };
}
