import { supabase } from './supabase';
import type { InquiryStage, ApplicationSession, ApplicationAnswer } from '../types';
import type {
  Artifact,
  AssessmentResultData,
  CaptureChecklistItem,
  CaptureChecklistStatus,
  ClnchPreparedAction,
  ContentUnderstanding,
  ContextualSuggestedAction,
} from '../types/intelligence';

export interface LocalSessionMetadata {
  inquiryQuery?: string;
  stage?: InquiryStage;
  assessment?: AssessmentResultData;
  preparedActions?: ClnchPreparedAction[];
  artifacts?: Artifact[];
  contentUnderstanding?: ContentUnderstanding;
  suggestedActions?: ContextualSuggestedAction[];
  checklistItems?: CaptureChecklistItem[];
  checklistStatus?: CaptureChecklistStatus;
  checklistUpdatedAt?: string;
  recommendedSteps?: string[];
  notes?: string;
  projectId?: string;
  projectTitle?: string;
}

const LOCAL_STORAGE_METADATA_KEY = 'clnch_session_metadata_map';

function getLocalMetadataMap(): Record<string, LocalSessionMetadata> {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_METADATA_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function getSessionMetadata(sessionId: string): LocalSessionMetadata {
  const map = getLocalMetadataMap();
  return map[sessionId] || {};
}

function isLocalOnlySessionId(sessionId: string): boolean {
  return !sessionId || sessionId.startsWith('sess_') || sessionId.startsWith('http_');
}

function persistMetadataToSupabase(sessionId: string, merged: LocalSessionMetadata): void {
  if (isLocalOnlySessionId(sessionId)) return;
  void supabase
    .from('application_sessions')
    .update({
      metadata: merged,
      last_active_at: new Date().toISOString(),
    })
    .eq('id', sessionId)
    .then(({ error }) => {
      if (error) {
        console.warn('[sessionService] Failed DB metadata sync:', error.message);
      }
    });
}

export function saveSessionMetadata(sessionId: string, patch: Partial<LocalSessionMetadata>): void {
  try {
    const map = getLocalMetadataMap();
    const merged: LocalSessionMetadata = {
      ...map[sessionId],
      ...patch,
    };
    map[sessionId] = merged;
    localStorage.setItem(LOCAL_STORAGE_METADATA_KEY, JSON.stringify(map));
    persistMetadataToSupabase(sessionId, merged);
  } catch (err) {
    console.error('Failed to save session metadata locally:', err);
  }
}

/**
 * Creates or retrieves a persistent CLNCH conversation session
 */
export async function createConversationSession(params: {
  title: string;
  org?: string;
  link?: string;
  opportunityId?: string;
  inquiryQuery?: string;
  stage?: InquiryStage;
  initialMessage?: string;
}): Promise<ApplicationSession> {
  const { data: { user } } = await supabase.auth.getUser();

  const title = params.title.trim() || 'New Inquiry';
  const org = params.org?.trim() || 'General Inquiry';
  const initialPreview = params.initialMessage?.slice(0, 120) || params.inquiryQuery?.slice(0, 120) || 'Started inquiry';

  // 1. Insert row in application_sessions
  const insertPayload: Record<string, unknown> = {
    opportunity_title: title,
    opportunity_org: org,
    opportunity_link: params.link || null,
    status: 'active',
    last_message_preview: initialPreview,
    last_active_at: new Date().toISOString(),
  };

  if (user?.id) {
    insertPayload.user_id = user.id;
  }
  if (params.opportunityId && params.opportunityId !== 'demo' && !params.opportunityId.startsWith('fc-')) {
    insertPayload.opportunity_id = params.opportunityId;
  }

  const { data, error } = await supabase
    .from('application_sessions')
    .insert(insertPayload)
    .select()
    .single();

  if (error || !data) {
    console.warn('Supabase session insert fallback to local session id:', error);
    // Return mock session if DB write fails
    const fallbackId = `sess_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const session: ApplicationSession = {
      id: fallbackId,
      opportunity_id: params.opportunityId,
      opportunity_title: title,
      opportunity_org: org,
      opportunity_link: params.link,
      status: 'active',
      inquiry_query: params.inquiryQuery,
      current_stage: params.stage || 'inquiry',
      last_message_preview: initialPreview,
      last_active_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };

    saveSessionMetadata(fallbackId, {
      inquiryQuery: params.inquiryQuery,
      stage: params.stage || 'inquiry',
    });

    return session;
  }

  const session = data as ApplicationSession;

  // Save metadata
  saveSessionMetadata(session.id, {
    inquiryQuery: params.inquiryQuery,
    stage: params.stage || 'inquiry',
  });

  return session;
}

/**
 * Loads a conversation session by its ID
 */
export async function getConversationSession(sessionId: string): Promise<ApplicationSession | null> {
  if (isLocalOnlySessionId(sessionId)) {
    const meta = getSessionMetadata(sessionId);
    if (meta.inquiryQuery) {
      return {
        id: sessionId,
        opportunity_title: meta.inquiryQuery,
        opportunity_org: 'General Inquiry',
        status: 'active',
        inquiry_query: meta.inquiryQuery,
        current_stage: meta.stage || 'inquiry',
        last_message_preview: meta.inquiryQuery.slice(0, 120),
        last_active_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
      };
    }
    return null;
  }

  const { data, error } = await supabase
    .from('application_sessions')
    .select('*')
    .eq('id', sessionId)
    .maybeSingle();

  if (error || !data) {
    // Check if we have local metadata for this ID
    const meta = getSessionMetadata(sessionId);
    if (meta.inquiryQuery) {
      return {
        id: sessionId,
        opportunity_title: meta.inquiryQuery,
        opportunity_org: 'General Inquiry',
        status: 'active',
        inquiry_query: meta.inquiryQuery,
        current_stage: meta.stage || 'inquiry',
        last_message_preview: meta.inquiryQuery.slice(0, 120),
        last_active_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
      };
    }
    return null;
  }

  const session = data as ApplicationSession & { metadata?: LocalSessionMetadata };
  const dbMeta =
    session.metadata && typeof session.metadata === 'object' ? session.metadata : undefined;
  const localMeta = getSessionMetadata(sessionId);

  if (dbMeta) {
    const dbUpdated = dbMeta.checklistUpdatedAt ? Date.parse(dbMeta.checklistUpdatedAt) : 0;
    const localUpdated = localMeta.checklistUpdatedAt ? Date.parse(localMeta.checklistUpdatedAt) : 0;
    const merged: LocalSessionMetadata =
      localUpdated > dbUpdated
        ? { ...dbMeta, ...localMeta }
        : { ...localMeta, ...dbMeta };
    try {
      const map = getLocalMetadataMap();
      map[sessionId] = merged;
      localStorage.setItem(LOCAL_STORAGE_METADATA_KEY, JSON.stringify(map));
    } catch {
      /* ignore local quota errors */
    }
  }

  const effectiveMeta = getSessionMetadata(sessionId);
  if (effectiveMeta.inquiryQuery && !session.inquiry_query) {
    session.inquiry_query = effectiveMeta.inquiryQuery;
  }
  if (effectiveMeta.stage && !session.current_stage) {
    session.current_stage = effectiveMeta.stage;
  }

  return session;
}

/**
 * Load all messages for a session
 */
export async function getSessionAnswers(sessionId: string): Promise<ApplicationAnswer[]> {
  if (isLocalOnlySessionId(sessionId)) {
    return [];
  }

  const { data, error } = await supabase
    .from('application_answers')
    .select('*')
    .eq('session_id', sessionId)
    .order('created_at', { ascending: true });

  if (error || !data) {
    return [];
  }

  return data as ApplicationAnswer[];
}

/**
 * Save an answer/message to Supabase and update session last_active_at
 */
export async function appendSessionMessage(
  sessionId: string,
  role: 'user' | 'assistant',
  content: string
): Promise<void> {
  if (isLocalOnlySessionId(sessionId)) {
    return;
  }

  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.id) {
    console.warn('[sessionService] Skipping appendSessionMessage: no authenticated Supabase user.');
    return;
  }

  const { error: insertError } = await supabase.from('application_answers').insert({
    session_id: sessionId,
    user_id: user.id,
    role,
    content,
  });
  if (insertError) {
    console.warn('[sessionService] Failed to persist application_answers message:', insertError.message);
  }

  const { error: sessionErr } = await supabase
    .from('application_sessions')
    .update({
      last_message_preview: content.slice(0, 120),
      last_active_at: new Date().toISOString(),
    })
    .eq('id', sessionId);
  if (sessionErr) {
    console.warn('[sessionService] Failed to update session preview:', sessionErr.message);
  }
}

/**
 * Update session stage or title
 */
export async function updateSessionStage(
  sessionId: string,
  stage: InquiryStage,
  additionalMeta?: Partial<LocalSessionMetadata>
): Promise<void> {
  saveSessionMetadata(sessionId, {
    stage,
    ...additionalMeta,
  });

  if (isLocalOnlySessionId(sessionId)) return;

  try {
    const { error } = await supabase
      .from('application_sessions')
      .update({
        last_active_at: new Date().toISOString(),
      })
      .eq('id', sessionId);
    if (error) {
      console.warn('[sessionService] Failed to touch session in DB:', error.message);
    }
  } catch (err) {
    console.warn('Failed to touch session in DB:', err);
  }
}

const PINNED_STORAGE_KEY = 'clnch_pinned_session_ids';
const LOCKED_STORAGE_KEY = 'clnch_locked_session_ids';

export function getPinnedSessionIds(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function togglePinSessionId(sessionId: string): boolean {
  try {
    const current = getPinnedSessionIds();
    const isPinned = current.includes(sessionId);
    const updated = isPinned ? current.filter((id) => id !== sessionId) : [sessionId, ...current];
    localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(updated));
    return !isPinned;
  } catch {
    return false;
  }
}

export function getLockedSessionIds(): string[] {
  try {
    const raw = localStorage.getItem(LOCKED_STORAGE_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

export function toggleLockSessionId(sessionId: string): boolean {
  try {
    const current = getLockedSessionIds();
    const isLocked = current.includes(sessionId);
    const updated = isLocked ? current.filter((id) => id !== sessionId) : [sessionId, ...current];
    localStorage.setItem(LOCKED_STORAGE_KEY, JSON.stringify(updated));
    return !isLocked;
  } catch {
    return false;
  }
}

/**
 * Updates a conversation title persistently
 */
export async function updateSessionTitle(sessionId: string, newTitle: string): Promise<boolean> {
  const cleanTitle = newTitle.trim();
  if (!cleanTitle) return false;

  saveSessionMetadata(sessionId, { inquiryQuery: cleanTitle });
  if (isLocalOnlySessionId(sessionId)) return true;

  try {
    const { error } = await supabase
      .from('application_sessions')
      .update({
        opportunity_title: cleanTitle,
        last_active_at: new Date().toISOString(),
      })
      .eq('id', sessionId);

    return !error;
  } catch (err) {
    console.warn('Failed to update title in DB:', err);
    return true; // Local storage updated
  }
}

/**
 * Updates session status (e.g. active vs archived)
 */
export async function updateSessionStatus(
  sessionId: string,
  status: 'active' | 'archived' | 'filed'
): Promise<boolean> {
  if (isLocalOnlySessionId(sessionId)) return true;

  try {
    const { error } = await supabase
      .from('application_sessions')
      .update({
        status,
        last_active_at: new Date().toISOString(),
      })
      .eq('id', sessionId);

    return !error;
  } catch (err) {
    console.warn('Failed to update status in DB:', err);
    return false;
  }
}

/**
 * Deletes a session and its associated answers
 */
export async function deleteConversationSession(sessionId: string): Promise<boolean> {
  try {
    let deleteSucceeded = true;
    if (!isLocalOnlySessionId(sessionId)) {
      await supabase.from('application_answers').delete().eq('session_id', sessionId);
      const { error } = await supabase.from('application_sessions').delete().eq('id', sessionId);
      deleteSucceeded = !error;
    }
    // Remove pin & lock if present
    const pinned = getPinnedSessionIds().filter((id) => id !== sessionId);
    localStorage.setItem(PINNED_STORAGE_KEY, JSON.stringify(pinned));
    const locked = getLockedSessionIds().filter((id) => id !== sessionId);
    localStorage.setItem(LOCKED_STORAGE_KEY, JSON.stringify(locked));
    return deleteSucceeded;
  } catch (err) {
    console.warn('Failed to delete session in DB:', err);
    return false;
  }
}

/**
 * Generates an intelligent, clean title from the user's first prompt
 */
export function generateInquiryTitle(firstMessage: string): string {
  const cleaned = firstMessage
    .replace(/^(\s*hello|hi|hey|can you|please|tell me|help me with)\s+/i, '')
    .replace(/[?.!]+$/, '')
    .trim();

  if (!cleaned) return 'Exploration Inquiry';

  // Take first 6 to 8 words
  const words = cleaned.split(/\s+/);
  if (words.length <= 7) {
    return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
  }

  const shortSlice = words.slice(0, 6).join(' ');
  return shortSlice.charAt(0).toUpperCase() + shortSlice.slice(1) + '...';
}

/**
 * Loads recent active conversation sessions
 */
export async function getRecentSessions(limit = 15): Promise<ApplicationSession[]> {
  try {
    const { data, error } = await supabase
      .from('application_sessions')
      .select('*')
      .order('last_active_at', { ascending: false })
      .limit(limit);

    if (error || !data) return [];
    return data as ApplicationSession[];
  } catch {
    return [];
  }
}

