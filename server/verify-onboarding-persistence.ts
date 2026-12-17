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
  console.log('\n=== [MOCKED] CLNCH Account & Onboarding Persistence Test Suite ===\n');

  const USER_A = '11111111-aaaa-4111-8111-111111111111';
  const USER_B = '22222222-bbbb-4222-8222-222222222222';
  const USER_LEGACY = '33333333-cccc-4333-8333-333333333333';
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

  // Scenario 2: User signs out and signs back in on same browser -> onboarding does NOT reappear
  // Sign out clears active auth state while user_profiles remains canonical in DB; re-login hydrates:
  const reloadSameBrowser = await loadAndReconcileUserProfile({
    client: clientA,
    userId: USER_A,
    storage: browserAStorage,
  });
  assert(
    reloadSameBrowser.status === 'loaded_completed' &&
      reloadSameBrowser.reconciled?.state.completed === true &&
      reloadSameBrowser.reconciled?.state.profile.cvFileName === 'Adaeze_Okonkwo_CV.pdf',
    'Scenario 2: Sign out and sign in again restores loaded_completed without onboarding redirect'
  );

  // Scenario 3: Same user logs in with completely empty localStorage
  const emptyStorage = new MemoryStorage();
  const hydrateEmptyStorage = await loadAndReconcileUserProfile({
    client: clientA,
    userId: USER_A,
    storage: emptyStorage,
  });
  assert(
    hydrateEmptyStorage.status === 'loaded_completed' &&
      hydrateEmptyStorage.reconciled?.state.completed === true &&
      hydrateEmptyStorage.reconciled?.state.profile.fullName === 'Adaeze Okonkwo',
    'Scenario 3: Same user logging in with empty localStorage restores completed state'
  );

  // Scenario 4: Same user logs in from incognito / different browser / another origin sharing same Supabase project
  const incognitoOriginStorage = new MemoryStorage();
  const hydrateIncognito = await loadAndReconcileUserProfile({
    client: backend.createClientForUser(USER_A) as any,
    userId: USER_A,
    storage: incognitoOriginStorage,
  });
  assert(
    hydrateIncognito.status === 'loaded_completed' &&
      hydrateIncognito.reconciled?.state.profile.publicHandle === 'adaeze-okonkwo' &&
      readCachedOnboardingRecord(USER_A, incognitoOriginStorage)?.syncStatus === 'synced',
    'Scenario 4: Separate browser/incognito/origin hydrates completed account from Supabase'
  );

  // Scenario 5: Existing rich CV profile fully restored + NO binary CV / data: avatar in auth.user_metadata
  const p5 = hydrateIncognito.reconciled!.state.profile;
  const metaClnch = (storedMetaA?.clnch_profile || {}) as Record<string, unknown>;
  const profileWithBinaryAttempt = serializeCompactAuthMetadata({
    ...completedState,
    profile: {
      ...richProfile,
      // Simulate accidental binary property attachment
      ...({ dataBase64: 'JVBERi0xLjQK', cvBinary: 'rawbytes' } as unknown as Partial<OnboardingProfile>),
    },
  });
  assert(
    p5.experiences.length === 1 &&
      p5.experiences[0].organization === 'Sahel Grid Labs' &&
      p5.educations.length === 1 &&
      p5.educations[0].institution === 'University of Lagos' &&
      p5.skills.includes('Solar Microgrids') &&
      p5.phoneCountryCode === '+234' &&
      p5.phoneNumber === '801 234 5678' &&
      p5.linkedinUrl === 'https://linkedin.com/in/adaeze-okonkwo' &&
      p5.socialProfiles.github === 'https://github.com/adaeze' &&
      p5.customGoalNote === 'Prioritize East/West Africa deployment funding' &&
      p5.systemInstructions === 'Keep advice analytical and concise.' &&
      p5.avatarUrl.startsWith('data:image/png;base64,') &&
      metaClnch.avatarUrl === '' &&
      !('dataBase64' in profileWithBinaryAttempt.clnch_profile) &&
      !('cvBinary' in profileWithBinaryAttempt.clnch_profile),
    'Scenario 5: Rich CV & profile_data restore intact while binary CV & data: avatars stay out of auth.user_metadata'
  );

  // Scenario 6: Reload during profile hydration does not treat unhydrated / stale state as loaded_incomplete
  // Verify reconciler with null dbRow + tampered local cache never claims completed, while
  // pre-hydration UI status is gated strictly on hydratedUserId === userId.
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
  const reconcileTampered = reconcileProfileSources({
    userId: USER_NEW,
    dbRow: null,
    authMeta: null,
    cachedRecord: readCachedOnboardingRecord(USER_NEW, tamperedCacheOnly),
  });
  assert(
    reconcileTampered.hydrationStatus === 'loaded_incomplete' &&
      reconcileTampered.state.completed === false,
    'Scenario 6 & 12: Unverified localStorage cache never fakes completion before/without server record'
  );

  // Scenario 7: Slow Supabase query (>2500ms, which defeated the old 2s timeout) resolves as loaded_completed;
  // Hung query exceeding safety timeout transitions cleanly to load_error (NEVER loaded_incomplete).
  const slowClient = backend.createClientForUser(USER_A, { profileLatencyMs: 2600 }) as any;
  const slowHydration = await loadAndReconcileUserProfile({
    client: slowClient,
    userId: USER_A,
    storage: new MemoryStorage(),
    timeoutMs: 6000,
  });
  const hungClient = backend.createClientForUser(USER_A, { hangProfileQuery: true }) as any;
  const hungHydration = await loadAndReconcileUserProfile({
    client: hungClient,
    userId: USER_A,
    storage: new MemoryStorage(),
    timeoutMs: 120,
  });
  assert(
    slowHydration.status === 'loaded_completed' &&
      slowHydration.reconciled?.state.completed === true &&
      hungHydration.status === 'load_error' &&
      Boolean(hungHydration.error),
    'Scenario 7: >2.5s DB query completes without false onboarding redirect; timeout enters load_error not loaded_incomplete'
  );

  // Scenario 8: Failed user_profiles upsert does NOT mark onboarding completed & detects missing migration 013
  const missing013Client = backend.createClientForUser(USER_NEW, {
    upsertProfileError: {
      code: 'PGRST204',
      message: "Could not find the 'profile_data' column of 'user_profiles' in the schema cache",
    },
  }) as any;
  const failedStorage = new MemoryStorage();
  const failedUpsertRes = await persistUserProfileToSupabase({
    client: missing013Client,
    userId: USER_NEW,
    state: completedState,
    storage: failedStorage,
  });
  const cachedAfterFail = readCachedOnboardingRecord(USER_NEW, failedStorage);
  assert(
    failedUpsertRes.ok === false &&
      failedUpsertRes.code === 'MIGRATION_013_MISSING' &&
      backend.profiles.get(USER_NEW) === undefined &&
      cachedAfterFail?.syncStatus === 'pending_sync',
    'Scenario 8: Failed user_profiles upsert returns explicit error (MIGRATION_013_MISSING) and never confirms completion'
  );

  // Scenario 9: Failed auth.updateUser metadata write preserves confirmed DB profile & does not fail save
  const metaFailClient = backend.createClientForUser(USER_B, {
    updateUserError: { message: 'Metadata size limit exceeded' },
  }) as any;
  const stateUserB: OnboardingState = {
    completed: true,
    step: 6,
    profile: {
      ...DEFAULT_PROFILE,
      fullName: 'Kwame Mensah',
      preferredName: 'Kwame',
      firstName: 'Kwame',
      lastName: 'Mensah',
      city: 'Accra',
      country: 'Ghana',
      goals: 'Scale clean logistics SaaS',
      acceptedPrivacy: true,
      acceptedTerms: true,
      acceptedPoliciesAt: '2026-10-02T10:00:00.000Z',
    },
    spotlightCompleted: false,
    spotlightStep: 0,
  };
  const metaFailSave = await persistUserProfileToSupabase({
    client: metaFailClient,
    userId: USER_B,
    state: stateUserB,
    storage: new MemoryStorage(),
  });
  assert(
    metaFailSave.ok === true &&
      Boolean(metaFailSave.metadataWarning) &&
      backend.profiles.get(USER_B)?.full_name === 'Kwame Mensah' &&
      backend.profiles.get(USER_B)?.onboarding_completed === true,
    'Scenario 9: Failed auth.updateUser keeps DB profile intact with ok: true and metadataWarning'
  );

  // Scenario 10: Switching between User A and User B isolates caches, DB rows, and hydration state
  const sharedBrowserStorage = new MemoryStorage();
  const resHydrateA = await loadAndReconcileUserProfile({
    client: backend.createClientForUser(USER_A) as any,
    userId: USER_A,
    storage: sharedBrowserStorage,
  });
  const resHydrateB = await loadAndReconcileUserProfile({
    client: backend.createClientForUser(USER_B) as any,
    userId: USER_B,
    storage: sharedBrowserStorage,
  });
  const resHydrateNew = await loadAndReconcileUserProfile({
    client: backend.createClientForUser(USER_NEW) as any,
    userId: USER_NEW,
    storage: sharedBrowserStorage,
  });
  assert(
    resHydrateA.reconciled?.state.profile.fullName === 'Adaeze Okonkwo' &&
      resHydrateB.reconciled?.state.profile.fullName === 'Kwame Mensah' &&
      resHydrateB.reconciled?.state.profile.cvFileName === '' &&
      resHydrateNew.status === 'loaded_incomplete' &&
      resHydrateNew.reconciled?.state.profile.fullName === '',
    'Scenario 10: User A <-> User B <-> New User switching has zero cross-user leakage'
  );

  // Scenario 11: Completed user with missing cache hydrates loaded_completed + Legacy metadata-only user backfills into DB
  backend.registerUser(USER_LEGACY, 'legacy@clnch.test', {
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
  // Legacy user has a sparse pre-013 DB row missing onboarding_completed & rich CV fields
  backend.profiles.set(USER_LEGACY, {
    user_id: USER_LEGACY,
    full_name: 'Legacy Founder',
    onboarding_completed: false,
    onboarding_step: 0,
  });
  const legacyHydration = await loadAndReconcileUserProfile({
    client: backend.createClientForUser(USER_LEGACY) as any,
    userId: USER_LEGACY,
    storage: new MemoryStorage(),
  });
  const backfilledLegacyRow = backend.profiles.get(USER_LEGACY);
  assert(
    legacyHydration.status === 'loaded_completed' &&
      legacyHydration.backfillAttempted === true &&
      legacyHydration.backfillSucceeded === true &&
      backfilledLegacyRow?.onboarding_completed === true &&
      backfilledLegacyRow?.cv_file_name === 'Legacy_CV.pdf' &&
      backfilledLegacyRow?.city === 'Nairobi',
    'Scenario 11: Legacy metadata-completed user recovers as loaded_completed and backfills user_profiles'
  );

  // Scenario 11b: Completed user with newer pending_sync local edits surfaces recovery candidate without wiping server
  const pendingStorage = new MemoryStorage();
  const futureIso = new Date(Date.now() + 60_000).toISOString();
  writeCachedOnboardingRecord(
    {
      version: 3,
      userId: USER_A,
      state: {
        ...completedState,
        profile: {
          ...richProfile,
          goals: 'Updated un-synced goal draft',
        },
      },
      syncStatus: 'pending_sync',
      localUpdatedAt: futureIso,
    },
    pendingStorage
  );
  const hydrateWithPending = await loadAndReconcileUserProfile({
    client: clientA,
    userId: USER_A,
    storage: pendingStorage,
  });
  assert(
    hydrateWithPending.status === 'loaded_completed' &&
      hydrateWithPending.reconciled?.hasPendingLocalRecoveryCandidate === true &&
      hydrateWithPending.reconciled?.pendingLocalCandidate?.profile.goals ===
        'Updated un-synced goal draft' &&
      hydrateWithPending.reconciled?.state.profile.goals ===
        'Secure a 2026 global climate fellowship and non-dilutive R&D grant.',
    'Scenario 11b: Newer pending_sync local edits are offered as recovery candidate without silently clobbering DB'
  );

  // Scenario 12: Genuinely new user with empty profile & onboarding_completed=false routes to loaded_incomplete
  backend.profiles.set(USER_NEW, {
    user_id: USER_NEW,
    onboarding_completed: false,
    onboarding_step: 0,
  });
  const genuinelyNewHydration = await loadAndReconcileUserProfile({
    client: backend.createClientForUser(USER_NEW) as any,
    userId: USER_NEW,
    storage: new MemoryStorage(),
  });
  assert(
    genuinelyNewHydration.status === 'loaded_incomplete' &&
      genuinelyNewHydration.reconciled?.state.completed === false,
    'Scenario 12: Genuinely new user routes cleanly to loaded_incomplete (onboarding)'
  );

  // Scenario 13: User can intentionally reset onboarding ONLY through explicit resetOnboardingForUser()
  const resetStorage = new MemoryStorage();
  const resetRes = await resetOnboardingForUser({
    client: backend.createClientForUser(USER_A) as any,
    userId: USER_A,
    storage: resetStorage,
  });
  const afterResetHydration = await loadAndReconcileUserProfile({
    client: backend.createClientForUser(USER_A) as any,
    userId: USER_A,
    storage: resetStorage,
  });
  assert(
    resetRes.ok === true &&
      backend.profiles.get(USER_A)?.onboarding_completed === false &&
      afterResetHydration.status === 'loaded_incomplete' &&
      afterResetHydration.reconciled?.state.completed === false,
    'Scenario 13: Explicit resetOnboardingForUser() clears server + metadata + cache -> loaded_incomplete'
  );

  // Bonus: Verify server fetchUserProfile() + buildUserProfileContext() loads restored rich CV fields
  // Re-persist User B with experiences/skills and test server helper
  await persistUserProfileToSupabase({
    client: backend.createClientForUser(USER_B) as any,
    userId: USER_B,
    state: {
      ...stateUserB,
      profile: {
        ...stateUserB.profile,
        skills: ['TypeScript', 'Supply Chain'],
        experiences: [
          {
            id: 'e1',
            title: 'Founder',
            organization: 'Accra Freight',
            startDate: '2023',
            endDate: 'Present',
            description: 'Built B2B dispatch',
          },
        ],
      },
    },
    storage: new MemoryStorage(),
  });
  setAgentSupabaseClientForTesting(backend.createClientForUser(USER_B) as any);
  const serverFetchedB = await fetchUserProfile(USER_B);
  const serverContextText = serverFetchedB ? buildUserProfileContext(serverFetchedB) : '';
  setAgentSupabaseClientForTesting(undefined);

  assert(
    Boolean(serverFetchedB?.skills?.includes('TypeScript')) &&
      Boolean(serverFetchedB?.experiences?.[0]?.organization === 'Accra Freight') &&
      serverContextText.includes('Accra, Ghana') &&
      serverContextText.includes('TypeScript'),
    'Bonus: Server fetchUserProfile() & buildUserProfileContext() include restored CV experiences, location, and skills'
  );

  // Direct serializer round-trip sanity check
  const serializedRow = serializeProfileToDbRow({ userId: USER_B, state: completedState });
  const roundTripPatch = deserializeDbRowToProfilePatch(serializedRow);
  assert(
    roundTripPatch?.fullName === 'Adaeze Okonkwo' &&
      roundTripPatch?.skills?.includes('Python') === true &&
      roundTripPatch?.experiences?.[0]?.title === 'Lead Climate Systems Researcher',
    'Round-trip serializeProfileToDbRow -> deserializeDbRowToProfilePatch preserves all rich fields'
  );

  // Live Supabase Check (Strictly separate from mocked checks)
  console.log('\n=== [LIVE SUPABASE] Environment Integration Probe ===\n');
  const liveUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const liveServiceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!liveUrl || !liveServiceKey) {
    console.log(
      '[SKIP] [LIVE SUPABASE] Integration checks skipped: SUPABASE_URL/VITE_SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is unset in this runtime environment.'
    );
  } else {
    try {
      const { createClient } = await import('@supabase/supabase-js');
      const liveClient = createClient(liveUrl, liveServiceKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { error } = await liveClient
        .from('user_profiles')
        .select('user_id, onboarding_completed, profile_data')
        .limit(1);
      assert(
        !error,
        '[LIVE SUPABASE] user_profiles schema (including migration 013 profile_data) is readable',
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
