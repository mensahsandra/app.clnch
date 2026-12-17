import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { UserProfileContext, VoiceProfileContext } from '../context-builder';

let serverSupabaseClient: SupabaseClient | null = null;

export function getServerSupabaseClient(): SupabaseClient | null {
  if (!serverSupabaseClient) {
    const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
    const supabaseKey = (
      process.env.SUPABASE_SERVICE_ROLE_KEY ||
      process.env.SUPABASE_ANON_KEY ||
      process.env.VITE_SUPABASE_ANON_KEY ||
      ''
    ).trim();
    if (supabaseUrl && supabaseKey) {
      serverSupabaseClient = createClient(supabaseUrl, supabaseKey);
    }
  }
  return serverSupabaseClient;
}

export function hasServerServiceRoleSupabase(): boolean {
  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return Boolean(supabaseUrl && serviceRoleKey);
}

/**
 * Fetch a user's profile while enforcing user isolation.
 */
export async function fetchUserProfile(
  userId: string
): Promise<UserProfileContext | null> {
  const supabase = getServerSupabaseClient();
  if (!supabase || !userId) return null;

  try {
    const { data: profile, error } = await supabase
      .from('user_profiles')
      .select('full_name, preferred_name, background, role_type, goals, opportunity_types')
      .eq('user_id', userId)
      .maybeSingle();

    if (error || !profile) return null;

    return {
      fullName: profile.full_name || undefined,
      preferredName: profile.preferred_name || undefined,
      background: profile.background || undefined,
      roleType: profile.role_type || undefined,
      goals: profile.goals || undefined,
      opportunityTypes: profile.opportunity_types || undefined,
    };
  } catch (err) {
    console.warn('[Agent Supabase] Error fetching user profile:', err);
    return null;
  }
}

/**
 * Fetch a user's voice profile.
 */
export async function fetchVoiceProfile(
  userId: string
): Promise<VoiceProfileContext | null> {
  const supabase = getServerSupabaseClient();
  if (!supabase || !userId) return null;

  try {
    const { data: voice, error } = await supabase
      .from('voice_profiles')
      .select('tone_schema')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error || !voice?.tone_schema) return null;

    return { toneSchema: voice.tone_schema };
  } catch (err) {
    console.warn('[Agent Supabase] Error fetching voice profile:', err);
    return null;
  }
}

export interface SessionQueryResult {
  session: Record<string, unknown> | null;
  error?: string;
  unauthorized?: boolean;
}

/**
 * Fetch an application session and enforce authenticated user boundaries.
 */
export async function fetchUserSession(
  sessionId: string,
  requestingUserId?: string
): Promise<SessionQueryResult> {
  const supabase = getServerSupabaseClient();
  if (!supabase || !sessionId) {
    return { session: null, error: 'Database unconfigured or sessionId missing.' };
  }

  try {
    const { data: session, error } = await supabase
      .from('application_sessions')
      .select('*')
      .eq('id', sessionId)
      .maybeSingle();

    if (error) {
      return { session: null, error: error.message };
    }
    if (!session) {
      return { session: null, error: `Session not found with ID "${sessionId}".` };
    }

    // Security check: User isolation
    if (session.user_id) {
      if (!requestingUserId || session.user_id !== requestingUserId) {
        return {
          session: null,
          unauthorized: true,
          error: 'Unauthorized: Session belongs to a different authenticated user.',
        };
      }
    }

    return { session };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { session: null, error: msg };
  }
}

/**
 * Fetch answers/messages for a session.
 */
export async function fetchSessionAnswers(
  sessionId: string
): Promise<Array<{ id: string; role: 'user' | 'assistant'; content: string; created_at: string }>> {
  const supabase = getServerSupabaseClient();
  if (!supabase || !sessionId) return [];

  try {
    const { data, error } = await supabase
      .from('application_answers')
      .select('id, role, content, created_at')
      .eq('session_id', sessionId)
      .order('created_at', { ascending: true });

    if (error || !data) return [];
    return data as Array<{ id: string; role: 'user' | 'assistant'; content: string; created_at: string }>;
  } catch {
    return [];
  }
}

/**
 * Fetch opportunity by ID while checking authorization if user-owned.
 */
export async function fetchOpportunity(
  opportunityId: string,
  requestingUserId?: string
): Promise<Record<string, unknown> | null> {
  const supabase = getServerSupabaseClient();
  if (!supabase || !opportunityId) return null;

  try {
    const { data, error } = await supabase
      .from('opportunities')
      .select('*')
      .eq('id', opportunityId)
      .maybeSingle();

    if (error || !data) return null;

    if (data.user_id && requestingUserId && data.user_id !== requestingUserId) {
      // Belongs to another user
      return null;
    }

    return data;
  } catch {
    return null;
  }
}
