import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_ONBOARDING_STATE,
  reconcileProfileSources,
  serializeCompactAuthMetadata,
  serializeProfileToDbRow,
  deserializeDbRowToProfilePatch,
  mergeProfile,
  diagnoseProfileSchemaError,
  ONBOARDING_CACHE_V2_PREFIX,
  ONBOARDING_CACHE_V3_PREFIX,
  type AuthUserMetadataShape,
  type CachedOnboardingRecord,
  type CanonicalUserProfileRow,
  type HistoricalUserActivity,
  type OnboardingProfile,
  type OnboardingState,
  type RawUserProfileDbRow,
  type ReconcileProfileResult,
} from './profilePersistence';

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof localStorage !== 'undefined') {
      return localStorage;
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function readCachedOnboardingRecord(
  userId: string,
  storage: StorageLike | null = getDefaultStorage()
): CachedOnboardingRecord | null {
  if (!userId || !storage) return null;

  try {
    const rawV3 = storage.getItem(`${ONBOARDING_CACHE_V3_PREFIX}${userId}`);
    if (rawV3) {
      const parsed = JSON.parse(rawV3) as Partial<CachedOnboardingRecord>;
      if (parsed && parsed.userId === userId && parsed.state) {
        return {
          version: 3,
          userId,
          state: {
            ...DEFAULT_ONBOARDING_STATE,
            ...parsed.state,
            profile: mergeProfile(DEFAULT_ONBOARDING_STATE.profile, parsed.state.profile),
          },
          syncStatus: parsed.syncStatus || 'synced',
          localUpdatedAt: parsed.localUpdatedAt || parsed.lastSyncedAt || new Date(0).toISOString(),
          lastSyncedAt: parsed.lastSyncedAt,
          lastError: parsed.lastError,
        };
      }
    }

    // Legacy v2 cache compatibility (treated as unverified / legacy cache, NEVER trusts completed without server confirmation)
    const rawV2 = storage.getItem(`${ONBOARDING_CACHE_V2_PREFIX}${userId}`);
    if (rawV2) {
      const parsedV2 = JSON.parse(rawV2) as Partial<OnboardingState>;
      if (parsedV2 && parsedV2.profile) {
        return {
          version: 3,
          userId,
          state: {
            ...DEFAULT_ONBOARDING_STATE,
            ...parsedV2,
            profile: mergeProfile(DEFAULT_ONBOARDING_STATE.profile, parsedV2.profile),
          },
          syncStatus: 'idle',
          localUpdatedAt: new Date(0).toISOString(),
        };
      }
    }
  } catch {
    return null;
  }

  return null;
}

export function writeCachedOnboardingRecord(
  record: CachedOnboardingRecord,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!record.userId || !storage) return;
  try {
    storage.setItem(`${ONBOARDING_CACHE_V3_PREFIX}${record.userId}`, JSON.stringify(record));
    // Keep v2 updated only when synced for any legacy readers without trusting unverified completed
    if (record.syncStatus === 'synced') {
      storage.setItem(`${ONBOARDING_CACHE_V2_PREFIX}${record.userId}`, JSON.stringify(record.state));
    }
  } catch {
    /* ignore quota errors */
  }
}

export function clearCachedOnboardingRecord(
  userId: string,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!userId || !storage) return;
  try {
    storage.removeItem(`${ONBOARDING_CACHE_V3_PREFIX}${userId}`);
    storage.removeItem(`${ONBOARDING_CACHE_V2_PREFIX}${userId}`);
  } catch {
    /* ignore */
  }
}

export interface SaveProfileResult {
  ok: boolean;
  error?: string;
  code?:
    | 'AUTH_REQUIRED'
    | 'SUPABASE_UNCONFIGURED'
    | 'SCHEMA_MISMATCH'
    | 'DB_WRITE_FAILED'
    | 'REMOTE_VERIFICATION_FAILED';
  missingColumn?: string;
  suspectedMigration?: string;
  row?: RawUserProfileDbRow;
  metadataWarning?: string;
  state?: OnboardingState;
}

export async function persistUserProfileToSupabase(params: {
  client: Pick<SupabaseClient, 'from' | 'auth'>;
  userId: string;
  state: OnboardingState;
  isConfigured?: boolean;
  storage?: StorageLike | null;
}): Promise<SaveProfileResult> {
  const { client, userId, state, isConfigured = true, storage = getDefaultStorage() } = params;

  if (!userId || !userId.trim()) {
    return {
      ok: false,
      code: 'AUTH_REQUIRED',
      error: 'You must be signed in to save your profile.',
    };
  }

  if (!isConfigured) {
    return {
      ok: false,
      code: 'SUPABASE_UNCONFIGURED',
      error: 'Supabase is not configured in this deployment. Profile changes were not synced.',
    };
  }

  // Verify active authenticated user matches requested userId when auth.getUser is available
  try {
    const authCheck = await client.auth.getUser();
    const activeAuthUser = authCheck?.data?.user;
    if (activeAuthUser?.id && activeAuthUser.id !== userId) {
      return {
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'Session user mismatch detected. Please sign in again before saving.',
      };
    }
  } catch {
    // Allow explicit caller/session errors to surface during upsert if getUser fails transiently
  }

  const nowIso = new Date().toISOString();
  const dbPayload: CanonicalUserProfileRow = serializeProfileToDbRow({
    userId,
    state,
    updatedAt: nowIso,
  });

  // 1. Canonical DB upsert + confirmation readback
  let savedRow: RawUserProfileDbRow | null = null;
  let dbError: { code?: string; message?: string } | null = null;

  try {
    const upsertRes = await client
      .from('user_profiles')
      .upsert(dbPayload, { onConflict: 'user_id' })
      .select('*')
      .single();

    savedRow = (upsertRes?.data as RawUserProfileDbRow | null) ?? null;
    dbError = (upsertRes?.error as { code?: string; message?: string } | null) ?? null;
  } catch (err: unknown) {
    dbError = {
      message: err instanceof Error ? err.message : String(err),
    };
  }

  if (dbError) {
    const diag = diagnoseProfileSchemaError(dbError);
    const errorMsg = diag.message;

    // Save draft locally as pending_sync WITHOUT falsely marking remote onboarding complete
    writeCachedOnboardingRecord(
      {
        version: 3,
        userId,
        state: {
          ...state,
          completed: state.completed,
        },
        syncStatus: 'pending_sync',
        localUpdatedAt: nowIso,
        lastError: errorMsg,
      },
      storage
    );

    return {
      ok: false,
      code: diag.isSchemaMismatch ? 'SCHEMA_MISMATCH' : 'DB_WRITE_FAILED',
      missingColumn: diag.missingColumn,
      suspectedMigration: diag.suspectedMigration,
      error: errorMsg,
    };
  }

  if (
    !savedRow ||
    savedRow.user_id !== userId ||
    Boolean(savedRow.onboarding_completed) !== Boolean(state.completed)
  ) {
    const verifyErr =
      'Profile save could not be verified on the server. Please try saving again.';
    writeCachedOnboardingRecord(
      {
        version: 3,
        userId,
        state,
        syncStatus: 'pending_sync',
        localUpdatedAt: nowIso,
        lastError: verifyErr,
      },
      storage
    );
    return {
      ok: false,
      code: 'REMOTE_VERIFICATION_FAILED',
      error: verifyErr,
    };
  }

  // Re-hydrate confirmed canonical state from returned DB row
  const confirmedPatch = deserializeDbRowToProfilePatch(savedRow);
  const confirmedState: OnboardingState = {
    completed: Boolean(savedRow.onboarding_completed),
    step:
      typeof savedRow.onboarding_step === 'number'
        ? savedRow.onboarding_step
        : state.step,
    profile: mergeProfile(DEFAULT_ONBOARDING_STATE.profile, state.profile, confirmedPatch),
    spotlightCompleted: Boolean(savedRow.spotlight_tour_completed),
    spotlightStep:
      typeof savedRow.spotlight_tour_step === 'number'
        ? savedRow.spotlight_tour_step
        : state.spotlightStep,
  };

  // 2. Best-effort lightweight auth metadata mirror (never erases or fails confirmed DB save)
  let metadataWarning: string | undefined;
  try {
    const compactMeta = serializeCompactAuthMetadata(confirmedState, nowIso);
    const metaRes = await client.auth.updateUser({
      data: compactMeta,
    });
    if (metaRes?.error) {
      metadataWarning = metaRes.error.message || 'Auth metadata mirror update failed.';
    }
  } catch (err: unknown) {
    metadataWarning =
      err instanceof Error ? err.message : 'Auth metadata mirror update failed.';
  }

  writeCachedOnboardingRecord(
    {
      version: 3,
      userId,
      state: confirmedState,
      syncStatus: 'synced',
      localUpdatedAt: nowIso,
      lastSyncedAt: nowIso,
    },
    storage
  );

  return {
    ok: true,
    row: savedRow,
    metadataWarning,
    state: confirmedState,
  };
}

export interface LoadHydrationResult {
  status:
    | 'loaded_completed'
    | 'loaded_incomplete'
    | 'needs_account_recovery'
    | 'load_error';
  error?: string;
  errorCode?:
    | 'AUTH_REQUIRED'
    | 'SUPABASE_UNCONFIGURED'
    | 'SCHEMA_MISMATCH'
    | 'LOAD_FAILED'
    | 'TIMEOUT';
  missingColumn?: string;
  suspectedMigration?: string;
  reconciled?: ReconcileProfileResult;
  tips: Record<string, boolean>;
  backfillAttempted?: boolean;
  backfillSucceeded?: boolean;
}

async function safeCountProbe(
  client: Pick<SupabaseClient, 'from'>,
  table: string,
  userId: string
): Promise<number> {
  try {
    const res = await client.from(table).select('id').eq('user_id', userId).limit(1);
    if (!res?.error && Array.isArray(res?.data)) {
      return res.data.length;
    }
  } catch {
    /* ignore optional legacy probe errors */
  }
  return 0;
}

export async function loadAndReconcileUserProfile(params: {
  client: Pick<SupabaseClient, 'from' | 'auth'>;
  userId: string;
  fallbackAuthMeta?: AuthUserMetadataShape | null;
  isConfigured?: boolean;
  storage?: StorageLike | null;
  timeoutMs?: number;
}): Promise<LoadHydrationResult> {
  const {
    client,
    userId,
    fallbackAuthMeta = null,
    isConfigured = true,
    storage = getDefaultStorage(),
    timeoutMs = 15_000,
  } = params;

  if (!userId || !userId.trim()) {
    return {
      status: 'load_error',
      errorCode: 'AUTH_REQUIRED',
      error: 'Missing authenticated user identifier.',
      tips: {},
    };
  }

  if (!isConfigured) {
    return {
      status: 'load_error',
      errorCode: 'SUPABASE_UNCONFIGURED',
      error: 'Supabase is not configured for this deployment.',
      tips: {},
    };
  }

  const cachedRecord = readCachedOnboardingRecord(userId, storage);

  const runFetch = async (): Promise<LoadHydrationResult> => {
    const [
      profileRes,
      authUserRes,
      tipsRes,
      opportunitiesCount,
      sessionsCount,
      voiceProfilesCount,
      capturesCount,
      threadsCount,
    ] = await Promise.all([
      client.from('user_profiles').select('*').eq('user_id', userId).maybeSingle(),
      client.auth
        .getUser()
        .catch(() => ({ data: { user: null }, error: null })),
      client.from('user_tips').select('tip_id, dismissed').eq('user_id', userId),
      safeCountProbe(client, 'opportunities', userId),
      safeCountProbe(client, 'application_sessions', userId),
      safeCountProbe(client, 'voice_profiles', userId),
      safeCountProbe(client, 'captures', userId),
      safeCountProbe(client, 'threads', userId),
    ]);

    if (profileRes?.error) {
      const diag = diagnoseProfileSchemaError(profileRes.error);
      return {
        status: 'load_error',
        errorCode: diag.isSchemaMismatch ? 'SCHEMA_MISMATCH' : 'LOAD_FAILED',
        missingColumn: diag.missingColumn,
        suspectedMigration: diag.suspectedMigration,
        error: diag.message,
        tips: {},
      };
    }

    const dbRow = (profileRes?.data as RawUserProfileDbRow | null) ?? null;
    const liveAuthUser = authUserRes?.data?.user;
    if (liveAuthUser?.id && liveAuthUser.id !== userId) {
      return {
        status: 'load_error',
        errorCode: 'AUTH_REQUIRED',
        error: 'Authenticated session changed during profile loading.',
        tips: {},
      };
    }

    const authMeta = ((liveAuthUser?.user_metadata || fallbackAuthMeta || {}) as AuthUserMetadataShape);

    const tipsMap: Record<string, boolean> = {};
    let dismissedTipsCount = 0;
    if (Array.isArray(tipsRes?.data)) {
      for (const t of tipsRes.data as Array<{ tip_id?: string; dismissed?: boolean }>) {
        if (t?.tip_id) {
          tipsMap[t.tip_id] = Boolean(t.dismissed);
          if (t.dismissed) dismissedTipsCount += 1;
        }
      }
    }

    const historicalActivity: HistoricalUserActivity = {
      opportunitiesCount,
      sessionsCount,
      voiceProfilesCount,
      capturesCount,
      threadsCount,
      dismissedTipsCount,
    };

    const reconciled = reconcileProfileSources({
      userId,
      dbRow,
      authMeta,
      cachedRecord,
      historicalActivity,
    });

    let backfillAttempted = false;
    let backfillSucceeded = false;

    // Non-destructive backfill when recovery confirms completion
    if (reconciled.hydrationStatus === 'loaded_completed' && reconciled.needsServerRecoveryBackfill) {
      backfillAttempted = true;
      const backfillRes = await persistUserProfileToSupabase({
        client,
        userId,
        state: reconciled.state,
        isConfigured,
        storage,
      });
      backfillSucceeded = backfillRes.ok;
    } else if (
      reconciled.hydrationStatus === 'loaded_completed' &&
      !reconciled.hasPendingLocalRecoveryCandidate
    ) {
      writeCachedOnboardingRecord(
        {
          version: 3,
          userId,
          state: reconciled.state,
          syncStatus: 'synced',
          localUpdatedAt:
            reconciled.authoritativeUpdatedAt || new Date().toISOString(),
          lastSyncedAt: new Date().toISOString(),
        },
        storage
      );
    }

    return {
      status: reconciled.hydrationStatus,
      reconciled,
      tips: tipsMap,
      backfillAttempted,
      backfillSucceeded,
    };
  };

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race<LoadHydrationResult>([
      runFetch(),
      new Promise<LoadHydrationResult>((resolve) => {
        timeoutHandle = setTimeout(() => {
          resolve({
            status: 'load_error',
            errorCode: 'TIMEOUT',
            error:
              'Loading your account took longer than expected. Please check your connection and retry.',
            tips: {},
          });
        }, timeoutMs);
      }),
    ]);
    return result;
  } catch (err: unknown) {
    return {
      status: 'load_error',
      errorCode: 'LOAD_FAILED',
      error:
        err instanceof Error
          ? err.message
          : 'Unexpected error while loading your profile.',
      tips: {},
    };
  } finally {
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
  }
}

export async function resetOnboardingForUser(params: {
  client: Pick<SupabaseClient, 'from' | 'auth'>;
  userId: string;
  isConfigured?: boolean;
  storage?: StorageLike | null;
}): Promise<SaveProfileResult> {
  const { client, userId, isConfigured = true, storage = getDefaultStorage() } = params;

  if (!userId || !userId.trim()) {
    return {
      ok: false,
      code: 'AUTH_REQUIRED',
      error: 'You must be signed in to reset onboarding.',
    };
  }
  if (!isConfigured) {
    return {
      ok: false,
      code: 'SUPABASE_UNCONFIGURED',
      error: 'Supabase is not configured.',
    };
  }

  const resetState: OnboardingState = {
    completed: false,
    step: 0,
    profile: { ...DEFAULT_ONBOARDING_STATE.profile },
    spotlightCompleted: false,
    spotlightStep: 0,
  };

  const nowIso = new Date().toISOString();
  const dbRow = serializeProfileToDbRow({
    userId,
    state: resetState,
    updatedAt: nowIso,
  });

  const { data, error } = await client
    .from('user_profiles')
    .upsert(dbRow, { onConflict: 'user_id' })
    .select('*')
    .single();

  if (error) {
    return {
      ok: false,
      code: 'DB_WRITE_FAILED',
      error: error.message || 'Could not reset onboarding in the database.',
    };
  }

  let metadataWarning: string | undefined;
  try {
    const metaRes = await client.auth.updateUser({
      data: serializeCompactAuthMetadata(resetState, nowIso),
    });
    if (metaRes?.error) {
      metadataWarning = metaRes.error.message;
    }
  } catch (err: unknown) {
    metadataWarning = err instanceof Error ? err.message : 'Metadata reset failed.';
  }

  try {
    await client.from('user_tips').delete().eq('user_id', userId);
  } catch {
    /* non-critical */
  }

  clearCachedOnboardingRecord(userId, storage);

  return {
    ok: true,
    row: data as RawUserProfileDbRow,
    metadataWarning,
    state: resetState,
  };
}
