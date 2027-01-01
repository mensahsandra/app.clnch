import type { Request, Response } from 'express';
import {
  createUserScopedSupabaseClient,
  getPrivilegedSupabaseClient,
} from '../agent/supabase-client.ts';
import {
  forgetSupabaseRecord,
  isMemoryLayerConfigured,
  isUserMem0Enabled,
  purgeUserMemory,
  recallConfirmedContext,
  rememberConfirmedAction,
  resolveMemoryLayerId,
  setUserMem0Enabled,
  type ConfirmedMemoryTable,
} from './index.ts';

const TABLES = new Set<ConfirmedMemoryTable>([
  'items',
  'opportunity_evaluations',
  'opportunities',
  'user_memories',
]);

function bearerToken(req: Request): string {
  const header = req.headers.authorization || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}

function userClient(req: Request) {
  const token = bearerToken(req);
  return token ? createUserScopedSupabaseClient(token) : null;
}

export async function handleGetMemorySettings(
  _req: Request,
  res: Response,
  userId: string,
): Promise<void> {
  const enabled = await isUserMem0Enabled(userId);
  res.json({
    memoryLayer: resolveMemoryLayerId(),
    serverEnabled: isMemoryLayerConfigured(),
    mem0Enabled: enabled,
    supabaseIsSourceOfTruth: true,
  });
}

export async function handlePatchMemorySettings(
  req: Request,
  res: Response,
  userId: string,
): Promise<void> {
  const enabled = req.body?.mem0Enabled === true || req.body?.mem0_enabled === true;
  const disabled = req.body?.mem0Enabled === false || req.body?.mem0_enabled === false;
  if (!enabled && !disabled) {
    res.status(400).json({ error: 'mem0Enabled must be true or false.' });
    return;
  }
  try {
    const mem0Enabled = await setUserMem0Enabled(userId, enabled);
    res.json({
      memoryLayer: resolveMemoryLayerId(),
      serverEnabled: isMemoryLayerConfigured(),
      mem0Enabled,
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Could not save memory setting.' });
  }
}

export async function handleConfirmMemory(
  req: Request,
  res: Response,
  userId: string,
): Promise<void> {
  const body = req.body || {};
  if (body.confirmed !== true && body.accept !== true) {
    res.status(400).json({
      error: 'Mem0 is written only after the user confirms the action.',
      written: false,
      code: 'CONFIRM_REQUIRED',
    });
    return;
  }

  const supabaseTable = typeof body.supabaseTable === 'string' ? body.supabaseTable : '';
  const supabaseId = typeof body.supabaseId === 'string' ? body.supabaseId.trim() : '';
  const content = typeof body.content === 'string' ? body.content.trim() : '';
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  const source = typeof body.source === 'string' ? body.source.trim() : '';

  if (!TABLES.has(supabaseTable as ConfirmedMemoryTable) || !supabaseId || !content || !reason || !source) {
    res.status(400).json({
      error: 'supabaseTable, supabaseId, content, reason, and source are required.',
      written: false,
    });
    return;
  }

  try {
    const result = await rememberConfirmedAction({
      confirmed: true,
      userId,
      content,
      reason,
      source,
      supabaseTable: supabaseTable as ConfirmedMemoryTable,
      supabaseId,
    });
    res.json({ written: result.written, memoryIds: result.memoryIds, skippedReason: result.skippedReason || null });
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Memory write failed.',
      written: false,
    });
  }
}

export async function handleSearchMemory(
  req: Request,
  res: Response,
  userId: string,
): Promise<void> {
  const query = typeof req.body?.query === 'string' ? req.body.query.trim() : '';
  if (!query) {
    res.status(400).json({ error: 'query is required.' });
    return;
  }
  const recalledContext = await recallConfirmedContext(userId, query);
  res.json({ recalledContext, labelled: true });
}

export async function handleDeleteMemoryRecord(
  req: Request,
  res: Response,
  userId: string,
): Promise<void> {
  const supabaseTable = typeof req.body?.supabaseTable === 'string' ? req.body.supabaseTable : '';
  const supabaseId = typeof req.body?.supabaseId === 'string' ? req.body.supabaseId.trim() : '';
  if (!supabaseTable || !supabaseId) {
    res.status(400).json({ error: 'supabaseTable and supabaseId are required.' });
    return;
  }
  const deleted = await forgetSupabaseRecord(userId, supabaseTable, supabaseId);
  res.json({ deleted, supabaseTable, supabaseId });
}

export async function handlePurgeMemory(
  req: Request,
  res: Response,
  userId: string,
): Promise<void> {
  if (req.body?.confirm !== true) {
    res.status(400).json({
      error: 'Purging Mem0 data requires confirm: true.',
      purged: false,
    });
    return;
  }
  const deleted = await purgeUserMemory(userId);
  if (req.body?.disable === true) {
    await setUserMem0Enabled(userId, false);
  }
  res.json({ purged: true, deleted, mem0Enabled: req.body?.disable === true ? false : await isUserMem0Enabled(userId) });
}

export async function handleDeleteItem(
  req: Request,
  res: Response,
  userId: string,
): Promise<void> {
  const itemId = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!itemId) {
    res.status(400).json({ error: 'Item id is required.' });
    return;
  }

  const client = userClient(req) || getPrivilegedSupabaseClient();
  if (!client) {
    res.status(503).json({ error: 'Supabase is not configured for deleting items.' });
    return;
  }

  const { data: existing, error: loadError } = await client
    .from('items')
    .select('id, user_id')
    .eq('id', itemId)
    .eq('user_id', userId)
    .maybeSingle();
  if (loadError) {
    res.status(500).json({ error: loadError.message || 'Could not load the item.' });
    return;
  }
  if (!existing) {
    res.status(404).json({ error: 'Item not found.' });
    return;
  }

  const { error: deleteError } = await client.from('items').delete().eq('id', itemId).eq('user_id', userId);
  if (deleteError) {
    res.status(500).json({ error: deleteError.message || 'Could not delete the item.' });
    return;
  }

  const memoryDeleted = await forgetSupabaseRecord(userId, 'items', itemId);
  res.json({ deleted: true, itemId, memoryDeleted });
}
