import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { UserProfileContext, VoiceProfileContext } from '../context-builder';

export class PrivilegedSupabaseConfigError extends Error {
  public readonly code = 'PRIVILEGED_SUPABASE_UNCONFIGURED';
  constructor(message = 'Privileged Supabase client requires SUPABASE_SERVICE_ROLE_KEY.') {
    super(message);
    this.name = 'PrivilegedSupabaseConfigError';
  }
}

let privilegedSupabaseClient: SupabaseClient | null = null;
let cachedPrivilegedKeyFingerprint = '';
let agentSupabaseClientOverride: SupabaseClient | null | undefined = undefined;

export function setAgentSupabaseClientForTesting(client?: SupabaseClient | null): void {
  agentSupabaseClientOverride = client;
}

function getConfiguredSupabaseUrl(): string {
  return (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
}

function getConfiguredServiceRoleKey(): string {
  return (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
}

function getConfiguredAnonKey(): string {
  return (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
}

export function hasServerServiceRoleSupabase(): boolean {
  return Boolean(getConfiguredSupabaseUrl() && getConfiguredServiceRoleKey());
}

/**
 * Returns the privileged service-role Supabase client ONLY when SUPABASE_SERVICE_ROLE_KEY
 * is explicitly configured. NEVER falls back to SUPABASE_ANON_KEY or VITE_SUPABASE_ANON_KEY.
 */
export function getPrivilegedSupabaseClient(): SupabaseClient | null {
  if (agentSupabaseClientOverride !== undefined) {
    return agentSupabaseClientOverride;
  }

  const supabaseUrl = getConfiguredSupabaseUrl();
  const serviceRoleKey = getConfiguredServiceRoleKey();
  if (!supabaseUrl || !serviceRoleKey) {
    privilegedSupabaseClient = null;
    cachedPrivilegedKeyFingerprint = '';
    return null;
  }

  const fingerprint = `${supabaseUrl}::${serviceRoleKey}`;
  if (!privilegedSupabaseClient || cachedPrivilegedKeyFingerprint !== fingerprint) {
    privilegedSupabaseClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedPrivilegedKeyFingerprint = fingerprint;
  }

  return privilegedSupabaseClient;
}

export function requirePrivilegedSupabaseClient(): SupabaseClient {
  const client = getPrivilegedSupabaseClient();
  if (!client) {
    throw new PrivilegedSupabaseConfigError(
      'Privileged Supabase operations require SUPABASE_URL (or VITE_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY.'
    );
  }
  return client;
}

/**
 * Creates a strictly user-scoped Supabase client using the caller's Bearer JWT + anon key.
 * Enforces Supabase RLS and must NEVER be used as a substitute for privileged service-role operations.
 */
export function createUserScopedSupabaseClient(accessToken: string): SupabaseClient | null {
  const supabaseUrl = getConfiguredSupabaseUrl();
  const anonKey = getConfiguredAnonKey();
  const token = (accessToken || '').trim();
  if (!supabaseUrl || !anonKey || !token) {
    return null;
  }

  return createClient(supabaseUrl, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    },
  });
}

/**
 * Server-side privileged Supabase accessor. Strictly returns the service-role client (or null).
 */
export function getServerSupabaseClient(): SupabaseClient | null {
  return getPrivilegedSupabaseClient();
}

function isAuthenticatedUserId(userId?: string | null): userId is string {
  return typeof userId === 'string' && userId.trim().length > 0 && userId.trim() !== 'anonymous';
}

/**
 * Fetch a user's profile while enforcing user isolation.
 */
export async function fetchUserProfile(
  userId: string
): Promise<UserProfileContext | null> {
  const supabase = getPrivilegedSupabaseClient();
  if (!supabase || !isAuthenticatedUserId(userId)) return null;

  try {
    let { data: profile, error } = await supabase
      .from('user_profiles')
      .select(
        'full_name, preferred_name, background, role_type, goals, opportunity_types, city, country, experiences, educations, profile_data'
      )
      .eq('user_id', userId)
      .maybeSingle();

    if (error) {
      const code = String((error as { code?: string }).code || '').toUpperCase();
      const msg = String(error.message || '').toLowerCase();
      const isMissingCol =
        code === 'PGRST204' ||
        code === '42703' ||
        msg.includes('profile_data') ||
        (msg.includes('column') && msg.includes('does not exist'));
      if (isMissingCol) {
        const fallback = await supabase
          .from('user_profiles')
          .select('full_name, preferred_name, background, role_type, goals, opportunity_types')
          .eq('user_id', userId)
          .maybeSingle();
        profile = fallback.data as typeof profile;
        error = fallback.error;
      }
    }

    if (error || !profile) return null;

    const record = profile as Record<string, unknown>;
    const profileData =
      record.profile_data && typeof record.profile_data === 'object'
        ? (record.profile_data as Record<string, unknown>)
        : {};
    const snapshot =
      profileData.richSnapshot && typeof profileData.richSnapshot === 'object'
        ? (profileData.richSnapshot as Record<string, unknown>)
        : {};

    const skills = Array.isArray(profileData.skills)
      ? profileData.skills.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      : undefined;

    const rawExps = Array.isArray(record.experiences)
      ? record.experiences
      : Array.isArray(snapshot.experiences)
        ? snapshot.experiences
        : undefined;

    const rawEdus = Array.isArray(record.educations)
      ? record.educations
      : Array.isArray(snapshot.educations)
        ? snapshot.educations
        : undefined;

    return {
      fullName: (record.full_name as string) || (snapshot.fullName as string) || undefined,
      preferredName: (record.preferred_name as string) || (snapshot.preferredName as string) || undefined,
      background: (record.background as string) || (snapshot.background as string) || undefined,
      roleType: (record.role_type as string) || (snapshot.roleType as string) || undefined,
      goals: (record.goals as string) || (snapshot.goals as string) || undefined,
      opportunityTypes:
        (record.opportunity_types as string[]) ||
        (snapshot.opportunityTypes as string[]) ||
        undefined,
      city: (record.city as string) || (snapshot.city as string) || undefined,
      country: (record.country as string) || (snapshot.country as string) || undefined,
      skills: skills && skills.length > 0 ? skills : undefined,
      experiences: Array.isArray(rawExps) && rawExps.length > 0 ? (rawExps as UserProfileContext['experiences']) : undefined,
      educations: Array.isArray(rawEdus) && rawEdus.length > 0 ? (rawEdus as UserProfileContext['educations']) : undefined,
      systemInstructions:
        typeof profileData.systemInstructions === 'string' && profileData.systemInstructions.trim()
          ? profileData.systemInstructions
          : undefined,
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
  const supabase = getPrivilegedSupabaseClient();
  if (!supabase || !isAuthenticatedUserId(userId)) return null;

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
 * Fetch an application session and enforce authenticated user ownership.
 * Denies both cross-user records and legacy NULL-owner records to ordinary users.
 */
export async function fetchUserSession(
  sessionId: string,
  requestingUserId?: string
): Promise<SessionQueryResult> {
  if (!isAuthenticatedUserId(requestingUserId)) {
    return {
      session: null,
      unauthorized: true,
      error: 'Unauthorized: Authenticated user ID is required.',
    };
  }

  const supabase = getPrivilegedSupabaseClient();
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

    if (!session.user_id || session.user_id !== requestingUserId) {
      return {
        session: null,
        unauthorized: true,
        error: !session.user_id
          ? 'Unauthorized: Legacy unowned session cannot be accessed without admin recovery.'
          : 'Unauthorized: Session belongs to a different authenticated user.',
      };
    }

    return { session };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return { session: null, error: msg };
  }
}

/**
 * Fetch answers/messages for a session only after verifying parent session ownership
 * and filtering rows to the requesting user's own user_id (denying null-owner/foreign rows).
 */
export async function fetchSessionAnswers(
  sessionId: string,
  requestingUserId?: string
): Promise<Array<{ id: string; role: 'user' | 'assistant'; content: string; created_at: string }>> {
  const supabase = getPrivilegedSupabaseClient();
  if (!supabase || !sessionId || !isAuthenticatedUserId(requestingUserId)) return [];

  const parentOwnership = await fetchUserSession(sessionId, requestingUserId);
  if (parentOwnership.unauthorized || !parentOwnership.session) {
    return [];
  }

  try {
    const { data, error } = await supabase
      .from('application_answers')
      .select('id, role, content, created_at, user_id')
      .eq('session_id', sessionId)
      .eq('user_id', requestingUserId)
      .order('created_at', { ascending: true });

    if (error || !Array.isArray(data)) return [];
    return data
      .filter((row: Record<string, unknown>) => !('user_id' in row) ? false : row.user_id === requestingUserId)
      .map((row: Record<string, unknown>) => ({
        id: String(row.id),
        role: (row.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
        content: String(row.content ?? ''),
        created_at: String(row.created_at ?? ''),
      }));
  } catch {
    return [];
  }
}

/**
 * Fetch opportunity by ID while enforcing strict authenticated ownership.
 * Denies both cross-user records and legacy NULL-owner records to ordinary users.
 */
export async function fetchOpportunity(
  opportunityId: string,
  requestingUserId?: string
): Promise<Record<string, unknown> | null> {
  const supabase = getPrivilegedSupabaseClient();
  if (!supabase || !opportunityId || !isAuthenticatedUserId(requestingUserId)) return null;

  try {
    const { data, error } = await supabase
      .from('opportunities')
      .select('*')
      .eq('id', opportunityId)
      .maybeSingle();

    if (error || !data) return null;

    if (!data.user_id || data.user_id !== requestingUserId) {
      return null;
    }

    return data;
  } catch {
    return null;
  }
}

export type LegacyRecoverableTable =
  | 'application_sessions'
  | 'opportunities'
  | 'application_answers'
  | 'voice_profiles';

/**
 * Controlled operator-only recovery for legacy NULL-owner rows.
 * Never reassigns rows that already have a non-null owner.
 */
export async function adminRecoverLegacyNullOwnerRecord(params: {
  table: LegacyRecoverableTable;
  recordId: string;
  targetUserId: string;
  isAdmin: boolean;
}): Promise<{ success: boolean; error?: string }> {
  if (!params.isAdmin) {
    return {
      success: false,
      error: 'Forbidden: operator privileges required for legacy NULL-owner record recovery.',
    };
  }
  if (!params.recordId?.trim() || !isAuthenticatedUserId(params.targetUserId)) {
    return { success: false, error: 'Valid recordId and targetUserId are required.' };
  }

  const supabase = getPrivilegedSupabaseClient();
  if (!supabase) {
    return { success: false, error: 'Privileged Supabase client is not configured.' };
  }

  const { data: existing, error: fetchErr } = await supabase
    .from(params.table)
    .select('id, user_id')
    .eq('id', params.recordId.trim())
    .maybeSingle();

  if (fetchErr) {
    return { success: false, error: fetchErr.message };
  }
  if (!existing) {
    return { success: false, error: 'Legacy record not found.' };
  }
  if (existing.user_id !== null && existing.user_id !== undefined) {
    return {
      success: false,
      error: 'Conflict: record already has an owner and cannot be reassigned.',
    };
  }

  const { error: updateErr } = await supabase
    .from(params.table)
    .update({ user_id: params.targetUserId.trim() })
    .eq('id', params.recordId.trim())
    .is('user_id', null);

  if (updateErr) {
    return { success: false, error: updateErr.message };
  }

  return { success: true };
}

