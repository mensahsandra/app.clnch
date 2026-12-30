import { supabase, isSupabaseConfigured } from './supabase';
import type { MemoryItem, WikiEntry, ReminderItem, ImportRecord, WorkflowItem, AboutYouSummary } from '../context/MemoryContext';
import type { StoredGoal, GoalItemLink } from './goalService';
import type { CanonicalCapture, CanonicalThread, CaptureThreadLink } from './unifiedContextService';

export const WORKSPACE_DOC_KEYS = {
  WIKI: 'wiki',
  REMINDERS: 'reminders',
  ABOUT_YOU: 'about_you',
  IMPORTS: 'imports',
  WORKFLOWS: 'workflows',
  STANDALONE_CAPTURES: 'standalone_captures',
  CUSTOM_THREADS: 'custom_threads',
  CAPTURE_THREAD_LINKS: 'capture_thread_links',
  CAPTURE_REASONS: 'capture_reasons',
} as const;

const LEGACY_MEMORY_KEYS = {
  MEMORIES: 'clnch_workspace_memories',
  WIKI: 'clnch_workspace_wiki',
  REMINDERS: 'clnch_workspace_reminders',
  ABOUT_YOU: 'clnch_workspace_about_you',
  IMPORTS: 'clnch_workspace_imports',
  WORKFLOWS: 'clnch_workspace_workflows',
};

const SEEDED_MEMORY_IDS = new Set(['mem-1', 'mem-2', 'mem-3', 'mem-4']);
const SEEDED_WIKI_IDS = new Set(['wiki-1', 'wiki-2', 'wiki-3']);
const SEEDED_REMINDER_IDS = new Set(['rem-1', 'rem-2', 'rem-3', 'rem-4']);
const SEEDED_WORKFLOW_IDS = new Set(['wf-student-portal', 'wf-grant-scout', 'wf-career-watch']);

export interface WorkspaceSnapshot {
  memories: MemoryItem[];
  wikiEntries: WikiEntry[];
  reminders: ReminderItem[];
  aboutYou: {
    professional: AboutYouSummary;
    casual: AboutYouSummary;
    personal: AboutYouSummary;
  };
  imports: ImportRecord[];
  workflows: WorkflowItem[];
}

export const EMPTY_ABOUT_YOU: WorkspaceSnapshot['aboutYou'] = {
  professional: { text: '', lastGenerated: '', includedFactIds: [] },
  casual: { text: '', lastGenerated: '', includedFactIds: [] },
  personal: { text: '', lastGenerated: '', includedFactIds: [] },
};

function scopedKey(base: string, userId: string): string {
  return `${base}:${userId}`;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore quota */
  }
}

function isSeededMemory(item: MemoryItem): boolean {
  return SEEDED_MEMORY_IDS.has(item.id);
}

function stripSeededMemories(items: MemoryItem[]): MemoryItem[] {
  return items.filter((item) => !isSeededMemory(item));
}

function stripSeededWiki(items: WikiEntry[]): WikiEntry[] {
  return items.filter((item) => !SEEDED_WIKI_IDS.has(item.id));
}

function stripSeededReminders(items: ReminderItem[]): ReminderItem[] {
  return items.filter((item) => !SEEDED_REMINDER_IDS.has(item.id));
}

function stripSeededWorkflows(items: WorkflowItem[]): WorkflowItem[] {
  return items.filter((item) => !SEEDED_WORKFLOW_IDS.has(item.id) && item.recipientEmail !== 'sandramensah7.SM@gmail.com');
}

function mapMemoryRow(row: Record<string, unknown>): MemoryItem {
  return {
    id: String(row.legacy_id || row.id),
    title: String(row.title || ''),
    content: String(row.content || ''),
    category: (row.category as MemoryItem['category']) || 'facts',
    sourceType: (row.source_type as MemoryItem['sourceType']) || 'user_provided',
    sourceName: typeof row.source_name === 'string' ? row.source_name : undefined,
    sourceUrl: typeof row.source_url === 'string' ? row.source_url : undefined,
    createdAt: String(row.created_at || new Date().toISOString()),
    connections: Array.isArray(row.connections) ? (row.connections as string[]) : [],
    archived: Boolean(row.archived),
  };
}

async function upsertDoc(userId: string, docKey: string, payload: unknown): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase.from('user_workspace_docs').upsert(
    {
      user_id: userId,
      doc_key: docKey,
      payload,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,doc_key' }
  );
  if (error) {
    console.warn('[CLNCH workspace] Failed to persist doc', docKey, error.message);
  }
}

async function readDoc<T>(userId: string, docKey: string, fallback: T): Promise<T> {
  if (!isSupabaseConfigured) return fallback;
  const { data, error } = await supabase
    .from('user_workspace_docs')
    .select('payload')
    .eq('user_id', userId)
    .eq('doc_key', docKey)
    .maybeSingle();
  if (error || data?.payload == null) return fallback;
  return data.payload as T;
}

export async function persistMemories(userId: string, memories: MemoryItem[]): Promise<void> {
  writeJson(scopedKey(LEGACY_MEMORY_KEYS.MEMORIES, userId), memories);
  if (!isSupabaseConfigured) return;

  const { data: existing } = await supabase
    .from('user_memories')
    .select('id, legacy_id')
    .eq('user_id', userId);

  const keep = new Set(memories.map((m) => m.id));
  const stale = (existing || []).filter((row) => !keep.has(String(row.legacy_id || row.id)));
  if (stale.length > 0) {
    await supabase
      .from('user_memories')
      .delete()
      .eq('user_id', userId)
      .in(
        'id',
        stale.map((row) => row.id)
      );
  }

  if (memories.length === 0) return;

  const rows = memories.map((memory) => ({
    user_id: userId,
    legacy_id: memory.id,
    title: memory.title,
    content: memory.content,
    category: memory.category,
    source_type: memory.sourceType,
    source_name: memory.sourceName || null,
    source_url: memory.sourceUrl || null,
    connections: memory.connections || [],
    archived: Boolean(memory.archived),
    confirmed: true,
    updated_at: new Date().toISOString(),
  }));

  const { error } = await supabase.from('user_memories').upsert(rows, { onConflict: 'user_id,legacy_id' });
  if (error) {
    // Unique index is partial; fall back to delete+insert for this user's current set.
    await supabase.from('user_memories').delete().eq('user_id', userId);
    const insert = await supabase.from('user_memories').insert(rows);
    if (insert.error) {
      console.warn('[CLNCH workspace] Failed to persist memories', insert.error.message);
    }
  }
}

export async function persistWiki(userId: string, wikiEntries: WikiEntry[]): Promise<void> {
  writeJson(scopedKey(LEGACY_MEMORY_KEYS.WIKI, userId), wikiEntries);
  await upsertDoc(userId, WORKSPACE_DOC_KEYS.WIKI, wikiEntries);
}

export async function persistReminders(userId: string, reminders: ReminderItem[]): Promise<void> {
  writeJson(scopedKey(LEGACY_MEMORY_KEYS.REMINDERS, userId), reminders);
  await upsertDoc(userId, WORKSPACE_DOC_KEYS.REMINDERS, reminders);
}

export async function persistAboutYou(userId: string, aboutYou: WorkspaceSnapshot['aboutYou']): Promise<void> {
  writeJson(scopedKey(LEGACY_MEMORY_KEYS.ABOUT_YOU, userId), aboutYou);
  await upsertDoc(userId, WORKSPACE_DOC_KEYS.ABOUT_YOU, aboutYou);
}

export async function persistImports(userId: string, imports: ImportRecord[]): Promise<void> {
  writeJson(scopedKey(LEGACY_MEMORY_KEYS.IMPORTS, userId), imports);
  await upsertDoc(userId, WORKSPACE_DOC_KEYS.IMPORTS, imports);
}

export async function persistWorkflows(userId: string, workflows: WorkflowItem[]): Promise<void> {
  writeJson(scopedKey(LEGACY_MEMORY_KEYS.WORKFLOWS, userId), workflows);
  await upsertDoc(userId, WORKSPACE_DOC_KEYS.WORKFLOWS, workflows);
}

export async function persistGoals(userId: string, goals: StoredGoal[]): Promise<void> {
  if (!isSupabaseConfigured) return;
  await supabase.from('user_goals').delete().eq('user_id', userId);
  if (goals.length === 0) return;
  const { error } = await supabase.from('user_goals').insert(
    goals.map((goal) => ({
      user_id: userId,
      legacy_id: goal.id,
      title: goal.title,
      subtitle: goal.subtitle,
      domain: goal.domain,
      icon_kind: goal.iconKind,
      tone: goal.tone,
      source: goal.source,
      payload: goal,
      updated_at: new Date().toISOString(),
    }))
  );
  if (error) console.warn('[CLNCH workspace] Failed to persist goals', error.message);
}

export async function persistGoalLinks(userId: string, links: GoalItemLink[]): Promise<void> {
  if (!isSupabaseConfigured) return;
  await supabase.from('user_goal_links').delete().eq('user_id', userId);
  if (links.length === 0) return;
  const { error } = await supabase.from('user_goal_links').insert(
    links.map((link) => ({
      user_id: userId,
      link_id: link.id,
      goal_legacy_id: link.goalId,
      item_type: link.itemType,
      item_id: link.itemId,
      title: link.title || null,
      linked_by: link.linkedBy,
    }))
  );
  if (error) console.warn('[CLNCH workspace] Failed to persist goal links', error.message);
}

export async function persistStandaloneCaptures(userId: string, captures: CanonicalCapture[]): Promise<void> {
  writeJson(`clnch_standalone_captures_v1:${userId}`, captures);
  await upsertDoc(userId, WORKSPACE_DOC_KEYS.STANDALONE_CAPTURES, captures);
  if (!isSupabaseConfigured) return;

  for (const capture of captures) {
    const row = {
      user_id: userId,
      legacy_id: capture.id,
      capture_type: capture.captureType,
      title: capture.title,
      source_url: capture.sourceUrl || null,
      domain: capture.domain || null,
      source_label: capture.sourceLabel || null,
      raw_content: capture.rawContent || capture.description || null,
      user_reason: capture.userReason || null,
      ai_interpretation: capture.aiInterpretation || null,
      thumbnail_url: capture.thumbnailUrl || null,
      file_name: capture.fileName || null,
      file_type: capture.fileType || null,
      file_size: capture.fileSize || null,
      opportunity_id: capture.opportunityId || null,
      session_id: capture.sessionId || null,
      status: 'active',
      updated_at: new Date().toISOString(),
    };
    const { error } = await supabase.from('captures').upsert(row, { onConflict: 'user_id,legacy_id' });
    if (error) {
      const existing = await supabase
        .from('captures')
        .select('id')
        .eq('user_id', userId)
        .eq('legacy_id', capture.id)
        .maybeSingle();
      if (existing.data?.id) {
        await supabase.from('captures').update(row).eq('id', existing.data.id).eq('user_id', userId);
      } else {
        await supabase.from('captures').insert(row);
      }
    }
  }
}

export async function persistCustomThreads(userId: string, threads: CanonicalThread[]): Promise<void> {
  writeJson(`clnch_custom_threads_v1:${userId}`, threads);
  await upsertDoc(userId, WORKSPACE_DOC_KEYS.CUSTOM_THREADS, threads);
}

export async function persistCaptureThreadLinks(userId: string, links: CaptureThreadLink[]): Promise<void> {
  writeJson(`clnch_capture_thread_links_v1:${userId}`, links);
  await upsertDoc(userId, WORKSPACE_DOC_KEYS.CAPTURE_THREAD_LINKS, links);
}

export async function persistCaptureRecord(params: {
  userId: string;
  legacyId: string;
  captureType: string;
  title: string;
  sourceUrl?: string;
  sourceLabel?: string;
  rawContent?: string;
  userReason?: string;
  sessionId?: string;
  opportunityId?: string;
  fileName?: string;
}): Promise<void> {
  if (!isSupabaseConfigured) return;
  const row = {
    user_id: params.userId,
    legacy_id: params.legacyId,
    capture_type: ['link', 'screenshot', 'document', 'note', 'conversation', 'email', 'idea'].includes(params.captureType)
      ? params.captureType
      : 'note',
    title: params.title,
    source_url: params.sourceUrl || null,
    source_label: params.sourceLabel || null,
    raw_content: params.rawContent || null,
    user_reason: params.userReason || null,
    session_id: params.sessionId || null,
    opportunity_id: params.opportunityId || null,
    file_name: params.fileName || null,
    status: 'active',
    updated_at: new Date().toISOString(),
  };
  const existing = await supabase
    .from('captures')
    .select('id')
    .eq('user_id', params.userId)
    .eq('legacy_id', params.legacyId)
    .maybeSingle();
  if (existing.data?.id) {
    await supabase.from('captures').update(row).eq('id', existing.data.id);
  } else {
    await supabase.from('captures').insert(row);
  }
}

function readLegacyArray<T>(globalKey: string, userId: string): T[] {
  const scoped = readJson<T[]>(scopedKey(globalKey, userId), []);
  if (Array.isArray(scoped) && scoped.length > 0) return scoped;
  const legacy = readJson<T[]>(globalKey, []);
  return Array.isArray(legacy) ? legacy : [];
}

export async function hydrateWorkspace(userId: string): Promise<WorkspaceSnapshot> {
  const empty: WorkspaceSnapshot = {
    memories: [],
    wikiEntries: [],
    reminders: [],
    aboutYou: EMPTY_ABOUT_YOU,
    imports: [],
    workflows: [],
  };

  if (!userId) return empty;

  let memories: MemoryItem[] = [];
  if (isSupabaseConfigured) {
    const { data, error } = await supabase
      .from('user_memories')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });
    if (!error && Array.isArray(data) && data.length > 0) {
      memories = data.map((row) => mapMemoryRow(row as Record<string, unknown>));
    }
  }

  if (memories.length === 0) {
    const local = stripSeededMemories(readLegacyArray<MemoryItem>(LEGACY_MEMORY_KEYS.MEMORIES, userId));
    if (local.length > 0) {
      memories = local;
      await persistMemories(userId, memories);
    }
  } else {
    writeJson(scopedKey(LEGACY_MEMORY_KEYS.MEMORIES, userId), memories);
  }

  const wikiRemote = await readDoc<WikiEntry[] | null>(userId, WORKSPACE_DOC_KEYS.WIKI, null);
  let wikiEntries = Array.isArray(wikiRemote) ? wikiRemote : [];
  if (wikiEntries.length === 0) {
    wikiEntries = stripSeededWiki(readLegacyArray<WikiEntry>(LEGACY_MEMORY_KEYS.WIKI, userId));
    if (wikiEntries.length > 0) await persistWiki(userId, wikiEntries);
  }

  const remindersRemote = await readDoc<ReminderItem[] | null>(userId, WORKSPACE_DOC_KEYS.REMINDERS, null);
  let reminders = Array.isArray(remindersRemote) ? remindersRemote : [];
  if (reminders.length === 0) {
    reminders = stripSeededReminders(readLegacyArray<ReminderItem>(LEGACY_MEMORY_KEYS.REMINDERS, userId));
    if (reminders.length > 0) await persistReminders(userId, reminders);
  }

  const aboutRemote = await readDoc<WorkspaceSnapshot['aboutYou'] | null>(userId, WORKSPACE_DOC_KEYS.ABOUT_YOU, null);
  let aboutYou = aboutRemote && typeof aboutRemote === 'object' ? aboutRemote : EMPTY_ABOUT_YOU;
  if (!aboutYou.professional?.text && !aboutYou.casual?.text && !aboutYou.personal?.text) {
    const localAbout = readJson<WorkspaceSnapshot['aboutYou'] | null>(LEGACY_MEMORY_KEYS.ABOUT_YOU, null)
      || readJson<WorkspaceSnapshot['aboutYou'] | null>(scopedKey(LEGACY_MEMORY_KEYS.ABOUT_YOU, userId), null);
    if (localAbout?.professional?.text && !localAbout.professional.text.includes('mission-driven software engineer')) {
      aboutYou = localAbout;
      await persistAboutYou(userId, aboutYou);
    } else {
      aboutYou = EMPTY_ABOUT_YOU;
    }
  }

  const importsRemote = await readDoc<ImportRecord[] | null>(userId, WORKSPACE_DOC_KEYS.IMPORTS, null);
  let imports = Array.isArray(importsRemote) ? importsRemote : [];
  if (imports.length === 0) {
    imports = readLegacyArray<ImportRecord>(LEGACY_MEMORY_KEYS.IMPORTS, userId);
    if (imports.length > 0) await persistImports(userId, imports);
  }

  const workflowsRemote = await readDoc<WorkflowItem[] | null>(userId, WORKSPACE_DOC_KEYS.WORKFLOWS, null);
  let workflows = Array.isArray(workflowsRemote) ? workflowsRemote : [];
  if (workflows.length === 0) {
    workflows = stripSeededWorkflows(readLegacyArray<WorkflowItem>(LEGACY_MEMORY_KEYS.WORKFLOWS, userId));
    if (workflows.length > 0) await persistWorkflows(userId, workflows);
  }

  if (isSupabaseConfigured) {
    const { data: goalRows } = await supabase.from('user_goals').select('payload, legacy_id').eq('user_id', userId);
    if (Array.isArray(goalRows) && goalRows.length > 0) {
      const goals = goalRows
        .map((row) => (row.payload && typeof row.payload === 'object' ? (row.payload as StoredGoal) : null))
        .filter((g): g is StoredGoal => Boolean(g?.id));
      writeJson(`clnch_explicit_goals_v1_${userId}`, goals);
    } else {
      const localGoals = readJson<StoredGoal[]>(`clnch_explicit_goals_v1_${userId}`, []);
      if (Array.isArray(localGoals) && localGoals.length > 0) {
        await persistGoals(userId, localGoals);
      }
    }

    const { data: linkRows } = await supabase.from('user_goal_links').select('*').eq('user_id', userId);
    if (Array.isArray(linkRows) && linkRows.length > 0) {
      const links: GoalItemLink[] = linkRows.map((row) => ({
        id: String(row.link_id),
        goalId: String(row.goal_legacy_id),
        itemType: row.item_type as GoalItemLink['itemType'],
        itemId: String(row.item_id),
        title: typeof row.title === 'string' ? row.title : undefined,
        linkedBy: (row.linked_by as GoalItemLink['linkedBy']) || 'user',
        createdAt: String(row.created_at || new Date().toISOString()),
      }));
      writeJson(`clnch_goal_item_links_v1_${userId}`, links);
    } else {
      const localLinks = readJson<GoalItemLink[]>(`clnch_goal_item_links_v1_${userId}`, []);
      if (Array.isArray(localLinks) && localLinks.length > 0) {
        await persistGoalLinks(userId, localLinks);
      }
    }

    const capturesDoc = await readDoc<CanonicalCapture[] | null>(userId, WORKSPACE_DOC_KEYS.STANDALONE_CAPTURES, null);
    if (Array.isArray(capturesDoc) && capturesDoc.length > 0) {
      writeJson(`clnch_standalone_captures_v1:${userId}`, capturesDoc);
    } else {
      const localCaptures = readJson<CanonicalCapture[]>(`clnch_standalone_captures_v1:${userId}`, []);
      if (localCaptures.length > 0) await persistStandaloneCaptures(userId, localCaptures);
    }

    const threadsDoc = await readDoc<CanonicalThread[] | null>(userId, WORKSPACE_DOC_KEYS.CUSTOM_THREADS, null);
    if (Array.isArray(threadsDoc) && threadsDoc.length > 0) {
      writeJson(`clnch_custom_threads_v1:${userId}`, threadsDoc);
    } else {
      const localThreads = readJson<CanonicalThread[]>(`clnch_custom_threads_v1:${userId}`, []);
      if (localThreads.length > 0) await persistCustomThreads(userId, localThreads);
    }

    const linksDoc = await readDoc<CaptureThreadLink[] | null>(userId, WORKSPACE_DOC_KEYS.CAPTURE_THREAD_LINKS, null);
    if (Array.isArray(linksDoc) && linksDoc.length > 0) {
      writeJson(`clnch_capture_thread_links_v1:${userId}`, linksDoc);
    } else {
      const localLinks = readJson<CaptureThreadLink[]>(`clnch_capture_thread_links_v1:${userId}`, []);
      if (localLinks.length > 0) await persistCaptureThreadLinks(userId, localLinks);
    }
  }

  writeJson(scopedKey(LEGACY_MEMORY_KEYS.WIKI, userId), wikiEntries);
  writeJson(scopedKey(LEGACY_MEMORY_KEYS.REMINDERS, userId), reminders);
  writeJson(scopedKey(LEGACY_MEMORY_KEYS.ABOUT_YOU, userId), aboutYou);
  writeJson(scopedKey(LEGACY_MEMORY_KEYS.IMPORTS, userId), imports);
  writeJson(scopedKey(LEGACY_MEMORY_KEYS.WORKFLOWS, userId), workflows);

  return { memories, wikiEntries, reminders, aboutYou, imports, workflows };
}

export function queuePersist(task: () => Promise<void>): void {
  void task().catch((err) => {
    console.warn('[CLNCH workspace] Persist failed', err);
  });
}
