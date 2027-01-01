import { Mem0MemoryLayer } from './mem0.ts';
import { NoopMemoryLayer } from './noop.ts';
import { isUserMem0Enabled } from './settings.ts';
import {
  formatRecalledContext,
  type ConfirmedMemoryInput,
  type MemoryAddResult,
  type MemoryLayer,
  type MemoryLayerId,
  type MemorySearchHit,
} from './types.ts';

export type {
  ConfirmedMemoryInput,
  ConfirmedMemoryTable,
  MemoryAddResult,
  MemoryLayer,
  MemoryLayerId,
  MemorySearchHit,
} from './types.ts';
export { formatRecalledContext } from './types.ts';
export { isUserMem0Enabled, setUserMem0Enabled, setUserMemorySettingsForTesting } from './settings.ts';
export { setMem0ClientForTesting } from './mem0.ts';
export { InMemoryMemoryLayer, InMemoryMemoryLayer as TestMemoryLayer } from './in-memory.ts';

const noop = new NoopMemoryLayer();
const mem0 = new Mem0MemoryLayer();

let layerOverride: MemoryLayer | undefined;

export function setMemoryLayerForTesting(layer?: MemoryLayer): void {
  layerOverride = layer;
}

export function resolveMemoryLayerId(): MemoryLayerId {
  const raw = (process.env.MEMORY_LAYER || 'off').trim().toLowerCase();
  return raw === 'mem0' ? 'mem0' : 'off';
}

export function getMemoryLayer(): MemoryLayer {
  if (layerOverride) return layerOverride;
  return resolveMemoryLayerId() === 'mem0' ? mem0 : noop;
}

export function isMemoryLayerConfigured(): boolean {
  return resolveMemoryLayerId() === 'mem0';
}

type ConfirmableMemoryInput = Omit<Partial<ConfirmedMemoryInput>, 'confirmed'> & { confirmed?: boolean };

function requireConfirmed(input: ConfirmableMemoryInput): asserts input is ConfirmedMemoryInput {
  if (input.confirmed !== true) {
    throw new Error('Mem0 writes require an explicit user confirmation.');
  }
  if (!input.userId?.trim()) throw new Error('userId is required.');
  if (!input.content?.trim()) throw new Error('Confirmed content is required.');
  if (!input.reason?.trim()) throw new Error('An explicit reason is required before writing memory.');
  if (!input.source?.trim()) throw new Error('A source is required before writing memory.');
  if (!input.supabaseTable || !input.supabaseId?.trim()) {
    throw new Error('A backing Supabase table and row id are required.');
  }
}

export async function rememberConfirmedAction(
  input: ConfirmableMemoryInput,
): Promise<MemoryAddResult> {
  if (input.confirmed !== true) {
    return { written: false, memoryIds: [], skippedReason: 'unconfirmed' };
  }
  requireConfirmed(input);

  const layer = getMemoryLayer();
  if (layer.id === 'off') {
    return { written: false, memoryIds: [], skippedReason: 'layer_off' };
  }
  if (!(await isUserMem0Enabled(input.userId))) {
    return { written: false, memoryIds: [], skippedReason: 'user_disabled' };
  }
  return layer.add(input);
}

export async function recallConfirmedContext(
  userId: string,
  query: string,
  limit = 8,
): Promise<MemorySearchHit[]> {
  const layer = getMemoryLayer();
  if (layer.id === 'off') return [];
  if (!(await isUserMem0Enabled(userId))) return [];
  const hits = await layer.search(userId, query, limit);
  return hits.map((hit) => ({
    ...hit,
    label: hit.label || `Recalled context from ${hit.supabaseTable || 'unknown'}:${hit.supabaseId || 'unlinked'}`,
  }));
}

export async function forgetSupabaseRecord(
  userId: string,
  supabaseTable: string,
  supabaseId: string,
): Promise<number> {
  return getMemoryLayer().deleteBySupabaseId(userId, supabaseTable, supabaseId);
}

export async function purgeUserMemory(userId: string): Promise<number> {
  return getMemoryLayer().purgeUser(userId);
}

export function recalledContextForPrompt(hits: MemorySearchHit[]): string {
  return formatRecalledContext(hits);
}
