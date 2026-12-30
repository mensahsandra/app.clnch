/**
 * CLNCH Account & Onboarding Persistence Verification Suite
 *
 * Clearly distinguishes:
 *   [MOCKED]        Deterministic persistence, hydration, recovery & isolation tests
 *                   using an in-memory Supabase harness and isolated Storage instances.
 *   [LIVE SUPABASE] Real Supabase integration probe executed only when live
 *                   SUPABASE_URL / VITE_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
 *                   are present in the environment; otherwise explicitly reported SKIPPED.
 */

import {
  DEFAULT_ONBOARDING_STATE,
  DEFAULT_PROFILE,
  diagnoseProfileSchemaError,
  reconcileProfileSources,
  serializeCompactAuthMetadata,
  serializeProfileToDbRow,
  deserializeDbRowToProfilePatch,
  type AuthUserMetadataShape,
  type OnboardingProfile,
  type OnboardingState,
  type RawUserProfileDbRow,
} from '../src/utils/profilePersistence.ts';
import {
  loadAndReconcileUserProfile,
  persistUserProfileToSupabase,
  readCachedOnboardingRecord,
  resetOnboardingForUser,
  writeCachedOnboardingRecord,
  type StorageLike,
} from '../src/utils/profileSyncEngine.ts';
import {
  isAuthInvalidError,
  resolveVerifiedAuthSession,
  shouldDiscardStaleAuthResult,
  USER_CACHE_KEY,
  SESSION_CACHE_KEY,
} from '../src/context/AuthContext.tsx';
import {
  createAccessTokenProvider,
  createSafeAuthStorage,
} from '../src/services/supabase.ts';
import {
  fetchUserProfile,
  setAgentSupabaseClientForTesting,
} from './agent/supabase-client.ts';
import { buildUserProfileContext } from './context-builder.ts';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string, detail?: string): void {
  if (condition) {
    console.log(`[PASS] ${label}`);
    passed += 1;
  } else {
    console.error(`[FAIL] ${label}${detail ? ` -> ${detail}` : ''}`);
    failed += 1;
  }
}

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  keys(): string[] {
    return Array.from(this.map.keys());
  }
}

interface MockDbFailureConfig {
  selectProfileError?: { code?: string; message: string } | null;
  upsertProfileError?: { code?: string; message: string } | null;
  upsertReturnsCorruptRow?: boolean;
  updateUserError?: { message: string } | null;
  profileLatencyMs?: number;
  hangProfileQuery?: boolean;
}

class MockSupabaseBackend {
  public profiles = new Map<string, RawUserProfileDbRow>();
  public users = new Map<
    string,
    { id: string; email: string; user_metadata: Record<string, unknown> }
  >();
  public tips = new Map<string, Array<{ tip_id: string; dismissed: boolean }>>();
  public opportunities = new Map<string, Array<{ id: string }>>();
  public sessions = new Map<string, Array<{ id: string }>>();
  public voiceProfiles = new Map<string, Array<{ id: string }>>();
  public captures = new Map<string, Array<{ id: string }>>();
  public threads = new Map<string, Array<{ id: string }>>();

  registerUser(userId: string, email: string, userMetadata: Record<string, unknown> = {}) {
    this.users.set(userId, { id: userId, email, user_metadata: { ...userMetadata } });
  }

  createClientForUser(activeUserId: string, failures: MockDbFailureConfig = {}) {
    const backend = this;

    const delay = (ms?: number) =>
      ms && ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();

    return {
      auth: {
        async getUser() {
          const u = backend.users.get(activeUserId) || null;
          return { data: { user: u }, error: u ? null : { message: 'No active user' } };
        },
        async updateUser(attrs: { data?: Record<string, unknown> }) {
          if (failures.updateUserError) {
            return { data: { user: null }, error: failures.updateUserError };
          }
          const u = backend.users.get(activeUserId);
          if (!u) {
            return { data: { user: null }, error: { message: 'User not found' } };
          }
          u.user_metadata = {
            ...u.user_metadata,
            ...(attrs?.data || {}),
          };
          return { data: { user: u }, error: null };
        },
      },
      from(table: string) {
        let eqUserId = '';
        let eqTipCols: Record<string, unknown> | null = null;
        let pendingUpsert: Record<string, unknown> | null = null;
        let mode: 'select' | 'upsert' | 'delete' = 'select';

        const execute = async (): Promise<{ data: unknown; error: unknown }> => {
          if (table === 'user_profiles') {
            if (mode === 'select') {
              if (failures.hangProfileQuery) {
                await new Promise(() => {});
              }
              await delay(failures.profileLatencyMs);
              if (failures.selectProfileError) {
                return { data: null, error: failures.selectProfileError };
              }
              const row = backend.profiles.get(eqUserId) || null;
              return { data: row ? structuredClone(row) : null, error: null };
            }

            if (mode === 'upsert') {
              await delay(failures.profileLatencyMs);
              if (failures.upsertProfileError) {
                return { data: null, error: failures.upsertProfileError };
              }
              if (!pendingUpsert) {
                return { data: null, error: { message: 'Missing upsert payload' } };
              }
              const targetUid = String(pendingUpsert.user_id || eqUserId);
              if (failures.upsertReturnsCorruptRow) {
                return {
                  data: {
                    user_id: targetUid,
                    onboarding_completed: false,
                  },
                  error: null,
                };
              }
              const existing = backend.profiles.get(targetUid) || {};
              const saved: RawUserProfileDbRow = {
                ...existing,
                ...(pendingUpsert as RawUserProfileDbRow),
                updated_at: String(pendingUpsert.updated_at || new Date().toISOString()),
              };
              backend.profiles.set(targetUid, saved);
              return { data: structuredClone(saved), error: null };
            }
          }

          if (table === 'user_tips') {
            if (mode === 'select') {
              return { data: backend.tips.get(eqUserId) || [], error: null };
            }
            if (mode === 'delete') {
              backend.tips.delete(eqUserId);
              return { data: null, error: null };
            }
            if (mode === 'upsert' && eqTipCols) {
              const uid = String(eqTipCols.user_id || eqUserId);
              const list = backend.tips.get(uid) || [];
              list.push({
                tip_id: String(eqTipCols.tip_id || ''),
                dismissed: Boolean(eqTipCols.dismissed),
              });
              backend.tips.set(uid, list);
              return { data: list, error: null };
            }
          }

          if (table === 'opportunities') {
            return { data: backend.opportunities.get(eqUserId) || [], error: null };
          }
          if (table === 'application_sessions') {
            return { data: backend.sessions.get(eqUserId) || [], error: null };
          }
          if (table === 'voice_profiles') {
            return { data: backend.voiceProfiles.get(eqUserId) || [], error: null };
          }
          if (table === 'captures') {
            return { data: backend.captures.get(eqUserId) || [], error: null };
          }
          if (table === 'threads') {
            return { data: backend.threads.get(eqUserId) || [], error: null };
          }

          return { data: null, error: null };
        };

        const chain: any = {
          select(_cols?: string) {
            return chain;
          },
          upsert(payload: Record<string, unknown>, _opts?: unknown) {
            mode = 'upsert';
            if (table === 'user_tips') {
              eqTipCols = payload;
            } else {
              pendingUpsert = payload;
            }
            return chain;
          },
          delete() {
            mode = 'delete';
            return chain;
          },
          eq(col: string, val: string) {
            if (col === 'user_id') eqUserId = val;
            if (mode === 'delete') {
              return execute();
            }
            return chain;
          },
          limit(_n: number) {
            return execute();
          },
          async maybeSingle() {
            return execute();
          },
          async single() {
            return execute();
          },
          then(resolve: (val: unknown) => unknown, reject: (err: unknown) => unknown) {
            return execute().then(resolve, reject);
          },
        };

        return chain;
      },
    };
  }
}

function buildRichTestProfile(): OnboardingProfile {
  return {
    ...DEFAULT_PROFILE,
    fullName: 'Adaeze Okonkwo',
    preferredName: 'Adaeze',
    firstName: 'Adaeze',
    lastName: 'Okonkwo',
    phoneCountryCode: '+234',
    phoneNumber: '801 234 5678',
    linkedinUrl: 'https://linkedin.com/in/adaeze-okonkwo',
    socialProfiles: {
      github: 'https://github.com/adaeze',
      x: 'https://x.com/adaeze',
      website: 'https://adaeze.dev',
    },
    experiences: [
      {
        id: 'exp-1',
        title: 'Lead Climate Systems Researcher',
        organization: 'Sahel Grid Labs',
        startDate: '2022',
        endDate: 'Present',
        description: 'Designed distributed microgrid telemetry across West Africa.',
      },
    ],
    educations: [
      {
        id: 'edu-1',
        degree: 'MSc Sustainable Energy Engineering',
        institution: 'University of Lagos',
        startDate: '2019',
        endDate: '2021',
        description: 'Thesis on solar forecasting.',
      },
    ],
    country: 'Nigeria',
    countryCode: 'NG',
    city: 'Lagos',
    region: 'Lagos State',
    primaryLocationConfirmed: true,
    background: 'Energy systems researcher & microgrid builder.',
    roleType: 'Researcher',
    goals: 'Secure a 2026 global climate fellowship and non-dilutive R&D grant.',
    goalCategories: ['fellowships', 'grants'],
    customGoalNote: 'Prioritize East/West Africa deployment funding',
    opportunityTypes: ['Fellowships', 'Grants'],
    notes: 'Prefer cohorts starting Autumn 2026.',
    systemInstructions: 'Keep advice analytical and concise.',
    skills: ['Solar Microgrids', 'Python', 'Policy Analysis'],
    cvFileName: 'Adaeze_Okonkwo_CV.pdf',
    cvUploadedAt: '2026-10-01T12:00:00.000Z',
    acceptedPrivacy: true,
    acceptedTerms: true,
    acceptedPoliciesAt: '2026-10-01T12:05:00.000Z',
    avatarUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    publicHandle: 'adaeze-okonkwo',
    showLocationOnCard: true,
    showEmailOnCard: false,
    theme: 'warm',
    extensionInstalled: true,
  };
}

async function runTests() {
  console.log('\n=== [MOCKED] CLNCH Auth, Routing & Onboarding Persistence Test Suite ===\n');

  // ─────────────────────────────────────────────────────────────────────────────
  // SECTION E.1 & E.2: Authentication authority (never trust cached user over Supabase session)
  // ─────────────────────────────────────────────────────────────────────────────
  const noSessionStorage = new MemoryStorage();
  const nullAuthClient: any = {
    auth: {
      async getSession() {
        return { data: { session: null }, error: null };
      },
      async refreshSession() {
        return { data: { session: null }, error: { message: 'No refresh token' } };
      },
      async getUser() {
        return { data: { user: null }, error: { message: 'No session' } };
      },
      async signOut() {
        return { error: null };
      },
    },
  };
  const authResNoCache = await resolveVerifiedAuthSession(nullAuthClient, noSessionStorage, true);
  assert(
    authResNoCache.user === null && authResNoCache.session === null,
    'Journey E.1: No Supabase session and no cached user -> unauthenticated (shows AuthPage)'
  );

  const staleCacheStorage = new MemoryStorage();
  staleCacheStorage.setItem(
    USER_CACHE_KEY,
    JSON.stringify({ id: 'stale-user-1', email: 'stale@clnch.test' })
  );
  staleCacheStorage.setItem(
    SESSION_CACHE_KEY,
    JSON.stringify({ access_token: 'stale-jwt', user: { id: 'stale-user-1' } })
  );
  const authResStaleCache = await resolveVerifiedAuthSession(
    nullAuthClient,
    staleCacheStorage,
    true
  );
  assert(
    authResStaleCache.user === null &&
      authResStaleCache.session === null &&
      staleCacheStorage.getItem(USER_CACHE_KEY) === null &&
      staleCacheStorage.getItem(SESSION_CACHE_KEY) === null,
    'Journey E.2: Stale cached user without valid Supabase session clears cache and shows AuthPage'
  );

  // Also test: getSession returns a revoked JWT rejected by getUser() -> clears cache & returns null
  const revokedStorage = new MemoryStorage();
  revokedStorage.setItem(USER_CACHE_KEY, JSON.stringify({ id: 'revoked-1' }));
  let signedOutCalled = false;
  const revokedAuthClient: any = {
    auth: {
      async getSession() {
        return {
          data: {
            session: {
              access_token: 'revoked-jwt',
              expires_at: Math.floor(Date.now() / 1000) + 3600,
              user: { id: 'revoked-1', email: 'revoked@clnch.test' },
            },
          },
          error: null,
        };
      },
      async getUser() {
        return { data: { user: null }, error: { status: 401, message: 'Invalid JWT' } };
      },
      async signOut() {
        signedOutCalled = true;
        return { error: null };
      },
    },
  };
  const authResRevoked = await resolveVerifiedAuthSession(revokedAuthClient, revokedStorage, true);
  assert(
    authResRevoked.user === null &&
      signedOutCalled &&
      revokedStorage.getItem(USER_CACHE_KEY) === null,
    'Journey E.2b: Revoked session JWT rejected by auth.getUser clears cache and falls back to AuthPage'
  );

  // Valid Supabase session check
  const validAuthStorage = new MemoryStorage();
  const validAuthClient: any = {
    auth: {
      async getSession() {
        return {
          data: {
            session: {
              access_token: 'valid-jwt',
              expires_at: Math.floor(Date.now() / 1000) + 3600,
              user: { id: 'valid-user-1', email: 'adaeze@clnch.test' },
            },
          },
          error: null,
        };
      },
      async getUser() {
        return {
          data: { user: { id: 'valid-user-1', email: 'adaeze@clnch.test' } },
          error: null,
        };
      },
    },
  };
  const authResValid = await resolveVerifiedAuthSession(validAuthClient, validAuthStorage, true);
  assert(
    authResValid.user?.id === 'valid-user-1' &&
      authResValid.session?.access_token === 'valid-jwt',
    'Journey E.3 (Auth part): Valid Supabase session verifies cleanly and establishes user'
  );

  // Regression: Stale access token rejected by getUser(401) recovers via ONE refreshSession() without signOut()
  let staleRecoverySignOut = false;
  let staleRecoveryRefreshCalls = 0;
  const staleTokenClient: any = {
    auth: {
      async getSession() {
        return {
          data: {
            session: {
              access_token: 'stale-access-jwt',
              refresh_token: 'good-refresh',
              expires_at: Math.floor(Date.now() / 1000) + 300,
              user: { id: 'recover-1', email: 'recover@clnch.test' },
            },
          },
          error: null,
        };
      },
      async getUser(jwt?: string) {
        if (jwt === 'stale-access-jwt') {
          return { data: { user: null }, error: { status: 401, message: 'Invalid JWT' } };
        }
        return {
          data: { user: { id: 'recover-1', email: 'recover@clnch.test' } },
          error: null,
        };
      },
      async refreshSession() {
        staleRecoveryRefreshCalls += 1;
        return {
          data: {
            session: {
              access_token: 'fresh-access-jwt',
              refresh_token: 'next-refresh',
              expires_at: Math.floor(Date.now() / 1000) + 3600,
              user: { id: 'recover-1', email: 'recover@clnch.test' },
            },
          },
          error: null,
        };
      },
      async signOut() {
        staleRecoverySignOut = true;
        return { error: null };
      },
    },
  };
  const recoveredAuth = await resolveVerifiedAuthSession(
    staleTokenClient,
    new MemoryStorage(),
    true
  );
  assert(
    recoveredAuth.user?.id === 'recover-1' &&
      recoveredAuth.session?.access_token === 'fresh-access-jwt' &&
      staleRecoveryRefreshCalls === 1 &&
      !staleRecoverySignOut,
    'Regression (Auto-Logout): Stale access token recovers via one refreshSession() without signing user out'
  );

  // Regression: Both getUser() and refreshSession() fail as revoked -> clears cache and signs out LOCALLY only
  let doubleFailSignOut = false;
  let doubleFailSignOutScope: string | undefined;
  const doubleFailStorage = new MemoryStorage();
  doubleFailStorage.setItem(USER_CACHE_KEY, JSON.stringify({ id: 'dead-1' }));
  const doubleFailClient: any = {
    auth: {
      async getSession() {
        return {
          data: {
            session: {
              access_token: 'dead-jwt',
              refresh_token: 'revoked-refresh',
              expires_at: Math.floor(Date.now() / 1000) + 300,
              user: { id: 'dead-1', email: 'dead@clnch.test' },
            },
          },
          error: null,
        };
      },
      async getUser() {
        return { data: { user: null }, error: { status: 401, message: 'Invalid JWT' } };
      },
      async refreshSession() {
        return {
          data: { session: null },
          error: { status: 400, code: 'refresh_token_already_used', message: 'Invalid Refresh Token' },
        };
      },
      async signOut(opts?: { scope?: string }) {
        doubleFailSignOut = true;
        doubleFailSignOutScope = opts?.scope;
        return { error: null };
      },
    },
  };
  const doubleFailRes = await resolveVerifiedAuthSession(doubleFailClient, doubleFailStorage, true);
  assert(
    doubleFailRes.user === null &&
      doubleFailSignOut &&
      doubleFailSignOutScope === 'local' &&
      doubleFailStorage.getItem(USER_CACHE_KEY) === null,
    'Regression (Auto-Logout): Revoked token failing both getUser() and refreshSession() signs out locally only (keeps other devices active)'
  );

  // Regression: Unrelated error text containing "not found"/"invalid" does NOT trigger signOut()
  let unrelatedSignOut = false;
  const unrelatedErrClient: any = {
    auth: {
      async getSession() {
        return {
          data: {
            session: {
              access_token: 'good-jwt',
              expires_at: Math.floor(Date.now() / 1000) + 3600,
              user: { id: 'stable-1', email: 'stable@clnch.test' },
            },
          },
          error: null,
        };
      },
      async getUser() {
        return { data: { user: null }, error: { status: 500, message: 'Upstream profile cache not found' } };
      },
      async signOut() {
        unrelatedSignOut = true;
        return { error: null };
      },
    },
  };
  const unrelatedRes = await resolveVerifiedAuthSession(unrelatedErrClient, new MemoryStorage(), true);
  assert(
    !isAuthInvalidError({ status: 500, message: 'Upstream profile cache not found' }) &&
      !unrelatedSignOut &&
      unrelatedRes.user?.id === 'stable-1',
    'Regression (Auto-Logout): Non-auth 500/"not found" error never forces signOut()'
  );

  // Regression: Transient proactive refresh error (within 10s expiry window) preserves unexpired session
  let transientSignOut = false;
  const transientRefreshClient: any = {
    auth: {
      async getSession() {
        return {
          data: {
            session: {
              access_token: 'still-unexpired-jwt',
              expires_at: Math.floor(Date.now() / 1000) + 5,
              user: { id: 'transient-1', email: 'transient@clnch.test' },
            },
          },
          error: null,
        };
      },
      async refreshSession() {
        return {
          data: { session: null },
          error: { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' },
        };
      },
      async signOut() {
        transientSignOut = true;
        return { error: null };
      },
    },
  };
  const transientRes = await resolveVerifiedAuthSession(transientRefreshClient, new MemoryStorage(), true);
  assert(
    transientRes.user?.id === 'transient-1' && !transientSignOut,
    'Regression (Auto-Logout): Transient network error during proactive refresh keeps unexpired session alive'
  );

  // Regression: Stale initial verification epoch guard
  assert(
    shouldDiscardStaleAuthResult(0, 1) === true && shouldDiscardStaleAuthResult(1, 1) === false,
    'Regression (Auto-Logout): Auth epoch guard discards stale null session resolution after a newer sign-in'
  );

  // Regression: safeStorage never resurrects a deleted session key from memoryStorage
  const backing = new MemoryStorage();
  const safeAuthStore = createSafeAuthStorage(() => backing);
  safeAuthStore.setItem('sb-test-auth-token', '{"refresh_token":"old-token"}');
  backing.removeItem('sb-test-auth-token'); // simulate sign-out/update in another tab
  assert(
    safeAuthStore.getItem('sb-test-auth-token') === null,
    'Regression (Auto-Logout): safeStorage does not resurrect stale removed refresh tokens from memory'
  );

  // Regression: Concurrent getValidAccessToken(true) calls deduplicate to ONE refreshSession() call
  let concurrentRefreshCount = 0;
  const dedupedTokenGetter = createAccessTokenProvider(
    {
      async getSession() {
        return { data: { session: null }, error: null } as any;
      },
      async refreshSession() {
        concurrentRefreshCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 25));
        return {
          data: {
            session: {
              access_token: 'deduped-jwt',
              refresh_token: 'rotated-once',
              expires_at: Math.floor(Date.now() / 1000) + 3600,
              user: { id: 'u-dedupe' },
            },
          },
          error: null,
        } as any;
      },
    },
    () => true
  );
  const [tok1, tok2, tok3] = await Promise.all([
    dedupedTokenGetter(true),
    dedupedTokenGetter(true),
    dedupedTokenGetter(true),
  ]);
  const serialTok = await dedupedTokenGetter(true);
  assert(
    concurrentRefreshCount === 1 &&
      tok1 === 'deduped-jwt' &&
      tok2 === 'deduped-jwt' &&
      tok3 === 'deduped-jwt' &&
      serialTok === 'deduped-jwt',
    'Regression (Auto-Logout): Concurrent & serial back-to-back force-refresh calls reuse one refreshSession() within cooldown'
  );

  // ─────────────────────────────────────────────────────────────────────────────
  // Onboarding, Recovery, Schema Diagnostics, CV Draft Retention & Multi-User Isolation
  // ─────────────────────────────────────────────────────────────────────────────
  const USER_A = '11111111-aaaa-4111-8111-111111111111';
  const USER_B = '22222222-bbbb-4222-8222-222222222222';
  const USER_LEGACY_META = '33333333-cccc-4333-8333-333333333333';
  const USER_LEGACY_HIST = '33333333-dddd-4333-8333-444444444444';
  const USER_NEW = '44444444-dddd-4444-8444-444444444444';

  const backend = new MockSupabaseBackend();
  backend.registerUser(USER_A, 'adaeze@clnch.test');
  backend.registerUser(USER_B, 'kwame@clnch.test');
  backend.registerUser(USER_NEW, 'newuser@clnch.test');

  const browserAStorage = new MemoryStorage();
  const richProfile = buildRichTestProfile();
  const completedState: OnboardingState = {
    completed: true,
    step: 6,
    profile: richProfile,
    spotlightCompleted: true,
    spotlightStep: 4,
  };

  // Scenario 1: New user completes onboarding; profile persists to user_profiles + compact metadata + cache
  const clientA = backend.createClientForUser(USER_A) as any;
  const saveRes1 = await persistUserProfileToSupabase({
    client: clientA,
    userId: USER_A,
    state: completedState,
    storage: browserAStorage,
  });
  const storedDbRowA = backend.profiles.get(USER_A);
  const storedMetaA = backend.users.get(USER_A)?.user_metadata as AuthUserMetadataShape;
  assert(
    saveRes1.ok === true &&
      Boolean(storedDbRowA?.onboarding_completed) &&
      storedDbRowA?.cv_file_name === 'Adaeze_Okonkwo_CV.pdf' &&
      Array.isArray(storedDbRowA?.experiences) &&
      storedDbRowA.experiences.length === 1 &&
      Array.isArray(storedDbRowA?.educations) &&
      storedDbRowA.educations.length === 1 &&
      storedDbRowA?.city === 'Lagos' &&
      storedDbRowA?.country === 'Nigeria' &&
      storedDbRowA?.accepted_privacy === true &&
      storedDbRowA?.accepted_terms === true &&
      Boolean(storedMetaA?.onboarding_completed),
    'Scenario 1: New user completes onboarding and full rich row + metadata persist'
  );

  // Journey E.3 / Scenarios 2-4: Valid session + returning user restores workspace (same browser, empty cache, incognito)
  const hydrateEmptyStorage = await loadAndReconcileUserProfile({
    client: clientA,
    userId: USER_A,
    storage: new MemoryStorage(),
  });
  assert(
    hydrateEmptyStorage.status === 'loaded_completed' &&
      hydrateEmptyStorage.reconciled?.state.completed === true &&
      hydrateEmptyStorage.reconciled?.state.profile.fullName === 'Adaeze Okonkwo' &&
      hydrateEmptyStorage.reconciled?.state.profile.cvFileName === 'Adaeze_Okonkwo_CV.pdf',
    'Journey E.3: Valid session and completed returning user restores workspace even with empty localStorage'
  );

  // Scenario 5: Rich CV & profile_data restore intact while binary CV & data: avatars stay out of auth.user_metadata
  const p5 = hydrateEmptyStorage.reconciled!.state.profile;
  const metaClnch = (storedMetaA?.clnch_profile || {}) as Record<string, unknown>;
  const profileWithBinaryAttempt = serializeCompactAuthMetadata({
    ...completedState,
    profile: {
      ...richProfile,
      ...({ dataBase64: 'JVBERi0xLjQK', cvBinary: 'rawbytes' } as unknown as Partial<OnboardingProfile>),
    },
  });
  assert(
    p5.experiences.length === 1 &&
      p5.experiences[0].organization === 'Sahel Grid Labs' &&
      p5.educations.length === 1 &&
      p5.educations[0].institution === 'University of Lagos' &&
      p5.skills.includes('Solar Microgrids') &&
      p5.avatarUrl.startsWith('data:image/png;base64,') &&
      metaClnch.avatarUrl === '' &&
      !('dataBase64' in profileWithBinaryAttempt.clnch_profile) &&
      !('cvBinary' in profileWithBinaryAttempt.clnch_profile),
    'Scenario 5: Rich CV & profile_data restore intact while binary CV & data: avatars stay out of auth.user_metadata'
  );

  // Journey E.4: Valid session and genuinely new user (even with trigger-populated OAuth display name) -> onboarding
  backend.profiles.set(USER_NEW, {
    user_id: USER_NEW,
    full_name: 'Kofi Mensah',
    preferred_name: 'Kofi',
    onboarding_completed: false,
    onboarding_step: 0,
  });
  const tamperedCacheOnly = new MemoryStorage();
  writeCachedOnboardingRecord(
    {
      version: 3,
      userId: USER_NEW,
      state: { ...DEFAULT_ONBOARDING_STATE, completed: true },
      syncStatus: 'synced',
      localUpdatedAt: new Date().toISOString(),
    },
    tamperedCacheOnly
  );
  const newUserHydration = await loadAndReconcileUserProfile({
    client: backend.createClientForUser(USER_NEW) as any,
    userId: USER_NEW,
    storage: tamperedCacheOnly,
  });
  assert(
    newUserHydration.status === 'loaded_incomplete' &&
      newUserHydration.reconciled?.state.completed === false,
    'Journey E.4: Valid session + genuinely new user (with trigger full_name & stale cache) routes to onboarding'
  );

  // Journey E.5a: Existing user with legacy metadata recovers without repeating onboarding
  backend.registerUser(USER_LEGACY_META, 'legacy@clnch.test', {
    onboarding_completed: true,
    onboarding_step: 6,
    profile_updated_at: '2026-08-01T00:00:00.000Z',
    clnch_profile: {
      fullName: 'Legacy Founder',
      firstName: 'Legacy',
      lastName: 'Founder',
      city: 'Nairobi',
      country: 'Kenya',
      cvFileName: 'Legacy_CV.pdf',
      acceptedPrivacy: true,
      acceptedTerms: true,
    },
  });
  backend.profiles.set(USER_LEGACY_META, {
    user_id: USER_LEGACY_META,
    full_name: 'Legacy Founder',
    onboarding_completed: false,
    onboarding_step: 0,
  });
  const legacyMetaHydration = await loadAndReconcileUserProfile({
    client: backend.createClientForUser(USER_LEGACY_META) as any,
    userId: USER_LEGACY_META,
    storage: new MemoryStorage(),
  });
  assert(
    legacyMetaHydration.status === 'loaded_completed' &&
      legacyMetaHydration.backfillAttempted === true &&
      legacyMetaHydration.backfillSucceeded === true &&
      backend.profiles.get(USER_LEGACY_META)?.onboarding_completed === true,
    'Journey E.5a: Existing user with legacy auth metadata recovers as loaded_completed without repeating onboarding'
  );

  // Journey E.5b: Existing user with historical workspace records (e.g. opportunities) & missing completion flag ->
  // NEVER treated as genuinely new user; enters needs_account_recovery (or recovers if substantive profile present)
  backend.registerUser(USER_LEGACY_HIST, 'historical@clnch.test');
  backend.profiles.set(USER_LEGACY_HIST, {
    user_id: USER_LEGACY_HIST,
    full_name: 'Amara Bello',
    onboarding_completed: false,
    onboarding_step: 0,
  });
  backend.opportunities.set(USER_LEGACY_HIST, [{ id: 'opp-hist-1' }]);
  const legacyHistHydration = await loadAndReconcileUserProfile({
    client: backend.createClientForUser(USER_LEGACY_HIST) as any,
    userId: USER_LEGACY_HIST,
    storage: new MemoryStorage(),
  });
  assert(
    legacyHistHydration.status === 'needs_account_recovery' &&
      (legacyHistHydration.reconciled?.recoveryReasons.length ?? 0) > 0,
    'Journey E.5b: Returning user with historical workspace records & missing flag enters needs_account_recovery (not new-user onboarding)'
  );

  // Journey E.6: Missing migration -> database recovery error (load_error), NOT new-user state, with accurate column/migration diagnosis
  const diag005 = diagnoseProfileSchemaError({
    code: 'PGRST204',
    message: "Could not find the 'whatsapp_number' column of 'user_profiles' in the schema cache",
  });
  const diag013 = diagnoseProfileSchemaError({
    code: 'PGRST204',
    message: "Could not find the 'profile_data' column of 'user_profiles' in the schema cache",
  });
  const diagUnknown = diagnoseProfileSchemaError({
    code: '42703',
    message: 'column user_profiles.custom_unknown_col does not exist',
  });
  const missingMigrationReadClient = backend.createClientForUser(USER_NEW, {
    selectProfileError: {
      code: '42P01',
      message: 'relation "public.user_profiles" does not exist',
    },
  }) as any;
  const missingMigLoad = await loadAndReconcileUserProfile({
    client: missingMigrationReadClient,
    userId: USER_NEW,
    storage: new MemoryStorage(),
  });
  assert(
    diag005.suspectedMigration?.startsWith('005') &&
      diag013.suspectedMigration?.startsWith('013') &&
      diagUnknown.isSchemaMismatch === true &&
      !diagUnknown.suspectedMigration &&
      missingMigLoad.status === 'load_error' &&
      missingMigLoad.errorCode === 'SCHEMA_MISMATCH',
    'Journey E.6: Missing migration shows database recovery error (not new-user state) and accurately diagnoses 005 vs 013 vs other columns'
  );

  // Journey E.7: CV parsed successfully, DB save fails -> retains extracted draft in pending_sync & merges cleanly without overwriting newer server data
  const cvDraftStorage = new MemoryStorage();
  const cvParsedState: OnboardingState = {
    completed: false,
    step: 0,
    profile: {
      ...DEFAULT_PROFILE,
      firstName: 'Kofi',
      lastName: 'Mensah',
      fullName: 'Kofi Mensah',
      cvFileName: 'Kofi_CV.pdf',
      experiences: [
        {
          id: 'exp-cv-1',
          title: 'Product Engineer',
          organization: 'Kumasi Labs',
          startDate: '2023',
          endDate: 'Present',
          description: 'Built fintech rails',
        },
      ],
      skills: ['TypeScript', 'PostgreSQL'],
    },
    spotlightCompleted: false,
    spotlightStep: 0,
  };
  const missing013SaveClient = backend.createClientForUser(USER_NEW, {
    upsertProfileError: {
      code: 'PGRST204',
      message: "Could not find the 'profile_data' column of 'user_profiles' in the schema cache",
    },
  }) as any;
  const failedCvSave = await persistUserProfileToSupabase({
    client: missing013SaveClient,
    userId: USER_NEW,
    state: cvParsedState,
    storage: cvDraftStorage,
  });
  const savedDraft = readCachedOnboardingRecord(USER_NEW, cvDraftStorage);

  // Now simulate recovery: retry save against fixed backend without re-uploading CV
  const retryCvSave = await persistUserProfileToSupabase({
    client: backend.createClientForUser(USER_NEW) as any,
    userId: USER_NEW,
    state: savedDraft!.state,
    storage: cvDraftStorage,
  });

  // Also test additive pending-draft recovery when server has a NEWER field update:
  const serverNewerMs = new Date(Date.now() + 120_000).toISOString();
  const olderPendingMs = new Date(Date.now() + 10_000).toISOString();
  const serverNewerReconcile = reconcileProfileSources({
    userId: USER_A,
    dbRow: {
      ...backend.profiles.get(USER_A)!,
      goals: 'Authoritative newer server goal',
      updated_at: serverNewerMs,
    },
    authMeta: {},
    cachedRecord: {
      version: 3,
      userId: USER_A,
      state: {
        ...completedState,
        profile: {
          ...richProfile,
          goals: 'Older local draft goal that must NOT overwrite server',
          customGoalNote: 'Unsaved local note missing on server',
        },
      },
      syncStatus: 'pending_sync',
      localUpdatedAt: olderPendingMs,
    },
  });
  assert(
    failedCvSave.ok === false &&
      failedCvSave.code === 'SCHEMA_MISMATCH' &&
      failedCvSave.missingColumn === 'profile_data' &&
      savedDraft?.syncStatus === 'pending_sync' &&
      savedDraft.state.profile.cvFileName === 'Kofi_CV.pdf' &&
      savedDraft.state.profile.skills.includes('TypeScript') &&
      retryCvSave.ok === true &&
      backend.profiles.get(USER_NEW)?.cv_file_name === 'Kofi_CV.pdf' &&
      serverNewerReconcile.pendingLocalCandidate?.profile.goals ===
        'Authoritative newer server goal',
    'Journey E.7: Parsed CV survives DB write failure, retries without re-upload, and never overwrites newer server fields'
  );

  // Journey E.8 / Scenario 10: Two different accounts have zero cross-account leakage
  await persistUserProfileToSupabase({
    client: backend.createClientForUser(USER_B) as any,
    userId: USER_B,
    state: {
      completed: true,
      step: 6,
      profile: {
        ...DEFAULT_PROFILE,
        fullName: 'Kwame Mensah',
        preferredName: 'Kwame',
        city: 'Accra',
        country: 'Ghana',
        skills: ['Supply Chain'],
        acceptedPrivacy: true,
        acceptedTerms: true,
      },
      spotlightCompleted: false,
      spotlightStep: 0,
    },
    storage: new MemoryStorage(),
  });
  const sharedBrowserStorage = new MemoryStorage();
  const hydrateA = await loadAndReconcileUserProfile({
    client: backend.createClientForUser(USER_A) as any,
    userId: USER_A,
    storage: sharedBrowserStorage,
  });
  const hydrateB = await loadAndReconcileUserProfile({
    client: backend.createClientForUser(USER_B) as any,
    userId: USER_B,
    storage: sharedBrowserStorage,
  });
  assert(
    hydrateA.reconciled?.state.profile.fullName === 'Adaeze Okonkwo' &&
      hydrateB.reconciled?.state.profile.fullName === 'Kwame Mensah' &&
      hydrateB.reconciled?.state.profile.cvFileName === '' &&
      hydrateA.reconciled?.state.profile.city === 'Lagos' &&
      hydrateB.reconciled?.state.profile.city === 'Accra',
    'Journey E.8: Two different accounts maintain strict profile & cache isolation'
  );

  // Scenario 7: >2.5s slow DB query resolves loaded_completed; hung query triggers load_error
  const slowHydration = await loadAndReconcileUserProfile({
    client: backend.createClientForUser(USER_A, { profileLatencyMs: 2600 }) as any,
    userId: USER_A,
    storage: new MemoryStorage(),
    timeoutMs: 6000,
  });
  const hungHydration = await loadAndReconcileUserProfile({
    client: backend.createClientForUser(USER_A, { hangProfileQuery: true }) as any,
    userId: USER_A,
    storage: new MemoryStorage(),
    timeoutMs: 120,
  });
  assert(
    slowHydration.status === 'loaded_completed' &&
      hungHydration.status === 'load_error' &&
      hungHydration.errorCode === 'TIMEOUT',
    'Scenario 7: Slow >2.5s query completes without onboarding redirect; timeout triggers load_error'
  );

  // Scenario 9: Failed auth.updateUser metadata write keeps DB save intact with ok: true + metadataWarning
  const metaFailSave = await persistUserProfileToSupabase({
    client: backend.createClientForUser(USER_B, {
      updateUserError: { message: 'Metadata size limit exceeded' },
    }) as any,
    userId: USER_B,
    state: hydrateB.reconciled!.state,
    storage: new MemoryStorage(),
  });
  assert(
    metaFailSave.ok === true &&
      Boolean(metaFailSave.metadataWarning) &&
      backend.profiles.get(USER_B)?.onboarding_completed === true,
    'Scenario 9: Failed auth.updateUser keeps DB profile intact with metadataWarning'
  );

  // Scenario 13: Explicit resetOnboardingForUser clears DB + metadata + cache
  const resetStorage = new MemoryStorage();
  const resetRes = await resetOnboardingForUser({
    client: backend.createClientForUser(USER_A) as any,
    userId: USER_A,
    storage: resetStorage,
  });
  const afterReset = await loadAndReconcileUserProfile({
    client: backend.createClientForUser(USER_A) as any,
    userId: USER_A,
    storage: resetStorage,
  });
  assert(
    resetRes.ok === true &&
      afterReset.status === 'loaded_incomplete' &&
      afterReset.reconciled?.state.completed === false,
    'Scenario 13: Explicit resetOnboardingForUser clears server + metadata + cache -> loaded_incomplete'
  );

  // Server fetchUserProfile() + buildUserProfileContext() check
  setAgentSupabaseClientForTesting(backend.createClientForUser(USER_B) as any);
  const serverFetchedB = await fetchUserProfile(USER_B);
  const serverContextText = serverFetchedB ? buildUserProfileContext(serverFetchedB) : '';
  setAgentSupabaseClientForTesting(undefined);
  assert(
    Boolean(serverFetchedB?.skills?.includes('Supply Chain')) &&
      serverContextText.includes('Accra, Ghana'),
    'Bonus: Server fetchUserProfile() & buildUserProfileContext() include restored location & skills'
  );

  // Direct serializer round-trip check
  const serializedRow = serializeProfileToDbRow({ userId: USER_B, state: completedState });
  const roundTripPatch = deserializeDbRowToProfilePatch(serializedRow);
  assert(
    roundTripPatch?.fullName === 'Adaeze Okonkwo' &&
      roundTripPatch?.skills?.includes('Python') === true,
    'Round-trip serializeProfileToDbRow -> deserializeDbRowToProfilePatch preserves rich fields'
  );

  // ─────────────────────────────────────────────────────────────────────────────
  // [LIVE SUPABASE] Environment Integration Probe (Strictly separate)
  // ─────────────────────────────────────────────────────────────────────────────
  console.log('\n=== [LIVE SUPABASE] Environment Integration Probe ===\n');
  const liveUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const liveServiceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!liveUrl || !liveServiceKey) {
    console.log(
      '[SKIP] [LIVE SUPABASE] Live schema & RLS verification skipped: SUPABASE_URL/VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is unset in this runtime environment.'
    );
  } else {
    try {
      const { createClient } = await import('@supabase/supabase-js');
      const liveClient = createClient(liveUrl, liveServiceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const requiredCols = Object.keys(serializeProfileToDbRow({ userId: USER_B, state: completedState }));
      const { error } = await liveClient
        .from('user_profiles')
        .select(requiredCols.join(','))
        .limit(1);
      assert(
        !error,
        `[LIVE SUPABASE] All ${requiredCols.length} serialized user_profiles columns are present`,
        error?.message
      );
    } catch (err: unknown) {
      assert(
        false,
        '[LIVE SUPABASE] Connection failed',
        err instanceof Error ? err.message : String(err)
      );
    }
  }

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test harness error:', err);
  process.exit(1);
});
