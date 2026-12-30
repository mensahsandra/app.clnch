import { getPrivilegedSupabaseClient } from '../agent/supabase-client.ts';

export interface ConfirmedMemoryFact {
  id: string;
  title: string;
  content: string;
  category?: string;
  sourceType?: string;
  sourceName?: string;
  sourceUrl?: string;
  confirmed: boolean;
}

export interface ActiveCaptureContext {
  title?: string;
  sourceUrl?: string;
  sourceLabel?: string;
  why?: string;
  captureType?: string;
  rawContent?: string;
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export async function fetchConfirmedUserMemories(userId: string): Promise<ConfirmedMemoryFact[]> {
  const supabase = getPrivilegedSupabaseClient();
  if (!supabase || !userId) return [];

  try {
    const { data, error } = await supabase
      .from('user_memories')
      .select('id, legacy_id, title, content, category, source_type, source_name, source_url, confirmed, archived')
      .eq('user_id', userId)
      .eq('archived', false)
      .eq('confirmed', true)
      .order('created_at', { ascending: false })
      .limit(40);

    if (error || !Array.isArray(data)) return [];

    return data
      .filter((row) => typeof row.title === 'string' && typeof row.content === 'string')
      .map((row) => ({
        id: String(row.legacy_id || row.id),
        title: String(row.title),
        content: String(row.content),
        category: typeof row.category === 'string' ? row.category : undefined,
        sourceType: typeof row.source_type === 'string' ? row.source_type : undefined,
        sourceName: typeof row.source_name === 'string' ? row.source_name : undefined,
        sourceUrl: typeof row.source_url === 'string' ? row.source_url : undefined,
        confirmed: row.confirmed !== false,
      }));
  } catch (err) {
    console.warn('[CLNCH Memory] Failed to load confirmed memories:', err);
    return [];
  }
}

export async function fetchActiveCaptureContext(params: {
  userId: string;
  sessionId?: string;
  opportunityId?: string;
}): Promise<ActiveCaptureContext | null> {
  const supabase = getPrivilegedSupabaseClient();
  if (!supabase || !params.userId) return null;

  try {
    if (params.sessionId && isUuid(params.sessionId)) {
      const { data } = await supabase
        .from('captures')
        .select('title, source_url, source_label, user_reason, capture_type, raw_content')
        .eq('user_id', params.userId)
        .eq('session_id', params.sessionId)
        .order('captured_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (data) {
        return {
          title: data.title || undefined,
          sourceUrl: data.source_url || undefined,
          sourceLabel: data.source_label || undefined,
          why: data.user_reason || undefined,
          captureType: data.capture_type || undefined,
          rawContent: data.raw_content || undefined,
        };
      }
    }

    if (params.opportunityId && isUuid(params.opportunityId)) {
      const { data } = await supabase
        .from('opportunities')
        .select('title, link, organization, original_capture_note, user_notes, description')
        .eq('user_id', params.userId)
        .eq('id', params.opportunityId)
        .maybeSingle();
      if (data) {
        return {
          title: data.title || undefined,
          sourceUrl: data.link || undefined,
          sourceLabel: data.organization || undefined,
          why: data.original_capture_note || data.user_notes || undefined,
          rawContent: data.description || undefined,
        };
      }
    }
  } catch (err) {
    console.warn('[CLNCH Memory] Failed to load active capture context:', err);
  }

  return null;
}

export function formatConfirmedMemoriesForPrompt(memories: ConfirmedMemoryFact[]): string {
  if (!memories.length) {
    return 'No confirmed memory facts are saved for this user.';
  }
  return memories
    .map((memory, index) => {
      const source = memory.sourceUrl || memory.sourceName || memory.sourceType || 'user-confirmed';
      return `[${index + 1}] ${memory.title}\n${memory.content}\nSource: ${source}`;
    })
    .join('\n\n');
}

export function formatActiveCaptureForPrompt(capture: ActiveCaptureContext | null | undefined): string {
  if (!capture) return '';
  const lines = [
    capture.title ? `Title: ${capture.title}` : '',
    capture.captureType ? `Type: ${capture.captureType}` : '',
    capture.sourceLabel ? `Source label: ${capture.sourceLabel}` : '',
    capture.sourceUrl ? `Source URL: ${capture.sourceUrl}` : '',
    capture.why ? `Why the user saved this: ${capture.why}` : 'Why the user saved this: not stated',
    capture.rawContent ? `Captured content excerpt: ${capture.rawContent.slice(0, 1200)}` : '',
  ].filter(Boolean);
  return lines.join('\n');
}
