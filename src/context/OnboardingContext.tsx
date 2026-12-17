import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  type ReactNode,
} from 'react';
import { useAuth } from './AuthContext';
import { supabase, isSupabaseConfigured } from '../services/supabase';
import { resolvePublicHandle, savePublicProfileSnapshot } from '../utils/publicProfile';
import {
  DEFAULT_ONBOARDING_STATE,
  DEFAULT_PROFILE,
  mergeProfile,
  type OnboardingProfile,
  type OnboardingState,
  type ProfileEducation,
  type ProfileExperience,
  type ProfileHydrationStatus,
  type ProfileSyncStatus,
  type SocialProfiles,
  type AuthUserMetadataShape,
} from '../utils/profilePersistence';
import {
  loadAndReconcileUserProfile,
  persistUserProfileToSupabase,
  resetOnboardingForUser,
  writeCachedOnboardingRecord,
  type SaveProfileResult,
} from '../utils/profileSyncEngine';

export type {
  ProfileExperience,
  ProfileEducation,
  SocialProfiles,
  OnboardingProfile,
  OnboardingState,
  ProfileHydrationStatus,
  ProfileSyncStatus,
  SaveProfileResult,
};

interface OnboardingContextValue extends OnboardingState {
  loading: boolean;
  hydrationStatus: ProfileHydrationStatus;
  hydratedUserId: string | null;
  hydrationError: string | null;
  hydrationErrorCode: string | null;
  missingColumn: string | null;
  suspectedMigration: string | null;
  recoveryReasons: string[];
  confirmLegacyAccountComplete: () => Promise<SaveProfileResult>;
  proceedToOnboardingFromRecovery: () => void;
  syncStatus: ProfileSyncStatus;
  saveError: string | null;
  clearSaveError: () => void;
  retryHydration: () => Promise<void>;
  hasPendingRecoveryCandidate: boolean;
  pendingRecoveryIsAdditiveOnly: boolean;
  applyPendingRecoveryCandidate: () => Promise<SaveProfileResult>;
  dismissPendingRecoveryCandidate: () => void;
  updateProfile: (patch: Partial<OnboardingProfile>) => void;
  setStep: (step: number) => void;
  setCompleted: (completed: boolean) => void;
  setSpotlightStep: (step: number) => void;
  setSpotlightCompleted: (completed: boolean) => void;
  saveProfile: (
    overrides?: Partial<OnboardingState> & { profilePatch?: Partial<OnboardingProfile> }
  ) => Promise<SaveProfileResult>;
  resetOnboarding: () => Promise<SaveProfileResult>;
  tips: Record<string, boolean>;
  dismissTip: (tipId: string) => Promise<void>;
  hasTip: (tipId: string) => boolean;
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

function syncPublicSnapshotFromState(userId: string, email: string | undefined, profile: OnboardingProfile) {
  const resolvedHandle = resolvePublicHandle(
    profile.publicHandle,
    profile.fullName || [profile.firstName, profile.lastName].filter(Boolean).join(' '),
    email
  );
  const locationDisplay = [profile.city, profile.country].filter(Boolean).join(', ');
  savePublicProfileSnapshot({
    handle: resolvedHandle,
    fullName:
      profile.fullName ||
      [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim() ||
      'CLNCH Member',
    headline: profile.roleType || profile.experiences[0]?.title || '',
    organization:
      profile.experiences[0]?.organization || profile.educations[0]?.institution || '',
    avatarUrl: profile.avatarUrl || '',
    memberSince: profile.memberSince,
    location: profile.showLocationOnCard && locationDisplay ? locationDisplay : undefined,
    verifiedEmail: profile.showEmailOnCard && email ? email : undefined,
    linkedinUrl: profile.linkedinUrl || undefined,
    socialProfiles: { ...profile.socialProfiles },
    experiences: profile.experiences.map((e) => ({
      id: e.id,
      title: e.title,
      organization: e.organization,
      startDate: e.startDate,
      endDate: e.endDate,
    })),
    educations: profile.educations.map((ed) => ({
      id: ed.id,
      degree: ed.degree,
      institution: ed.institution,
      startDate: ed.startDate,
      endDate: ed.endDate,
    })),
  });
  void userId;
}

export function OnboardingProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [state, setState] = useState<OnboardingState>(DEFAULT_ONBOARDING_STATE);
  const [hydratedUserId, setHydratedUserId] = useState<string | null>(null);
  const [hydrationStatus, setHydrationStatus] = useState<ProfileHydrationStatus>(
    userId ? 'loading' : 'unauthenticated'
  );
  const [hydrationError, setHydrationError] = useState<string | null>(null);
  const [hydrationErrorCode, setHydrationErrorCode] = useState<string | null>(null);
  const [missingColumn, setMissingColumn] = useState<string | null>(null);
  const [suspectedMigration, setSuspectedMigration] = useState<string | null>(null);
  const [recoveryReasons, setRecoveryReasons] = useState<string[]>([]);
  const [syncStatus, setSyncStatus] = useState<ProfileSyncStatus>('idle');
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pendingCandidate, setPendingCandidate] = useState<OnboardingState | null>(null);
  const [pendingRecoveryIsAdditiveOnly, setPendingRecoveryIsAdditiveOnly] = useState(false);
  const [tips, setTips] = useState<Record<string, boolean>>({});

  const latestStateRef = useRef<OnboardingState>(state);
  latestStateRef.current = state;
  const activeUserIdRef = useRef<string | null>(userId);
  activeUserIdRef.current = userId;
  const writeChainRef = useRef<Promise<unknown>>(Promise.resolve());
  const hydrationGenerationRef = useRef(0);

  const runHydrationForUser = useCallback(
    async (targetUserId: string, fallbackMeta?: AuthUserMetadataShape | null) => {
      const generation = ++hydrationGenerationRef.current;

      setHydratedUserId(targetUserId);
      setHydrationStatus('loading');
      setHydrationError(null);
      setHydrationErrorCode(null);
      setMissingColumn(null);
      setSuspectedMigration(null);
      setRecoveryReasons([]);
      setSaveError(null);
      setPendingCandidate(null);
      setPendingRecoveryIsAdditiveOnly(false);
      setState(DEFAULT_ONBOARDING_STATE);
      latestStateRef.current = DEFAULT_ONBOARDING_STATE;
      setTips({});

      const result = await loadAndReconcileUserProfile({
        client: supabase,
        userId: targetUserId,
        fallbackAuthMeta: fallbackMeta,
        isConfigured: isSupabaseConfigured,
      });

      if (
        hydrationGenerationRef.current !== generation ||
        activeUserIdRef.current !== targetUserId
      ) {
        return;
      }

      if (result.status === 'load_error' || !result.reconciled) {
        setHydrationStatus('load_error');
        setHydrationErrorCode(result.errorCode || 'LOAD_FAILED');
        setMissingColumn(result.missingColumn || null);
        setSuspectedMigration(result.suspectedMigration || null);
        setHydrationError(
          result.error || 'Could not verify your account profile with Supabase.'
        );
        return;
      }

      setState(result.reconciled.state);
      latestStateRef.current = result.reconciled.state;
      setHydrationStatus(result.reconciled.hydrationStatus);
      setHydrationError(null);
      setHydrationErrorCode(null);
      setMissingColumn(null);
      setSuspectedMigration(null);
      setRecoveryReasons(result.reconciled.recoveryReasons);
      setTips(result.tips);
      setSyncStatus(
        result.reconciled.hasPendingLocalRecoveryCandidate ? 'pending_sync' : 'synced'
      );
      setPendingCandidate(result.reconciled.pendingLocalCandidate);
      setPendingRecoveryIsAdditiveOnly(result.reconciled.pendingRecoveryIsAdditiveOnly);

      if (result.reconciled.state.completed) {
        syncPublicSnapshotFromState(
          targetUserId,
          user?.email,
          result.reconciled.state.profile
        );
      }
    },
    [user?.email]
  );

  useEffect(() => {
    if (!userId) {
      hydrationGenerationRef.current += 1;
      setState(DEFAULT_ONBOARDING_STATE);
      latestStateRef.current = DEFAULT_ONBOARDING_STATE;
      setHydratedUserId(null);
      setHydrationStatus('unauthenticated');
      setHydrationError(null);
      setHydrationErrorCode(null);
      setMissingColumn(null);
      setSuspectedMigration(null);
      setRecoveryReasons([]);
      setSyncStatus('idle');
      setSaveError(null);
      setPendingCandidate(null);
      setPendingRecoveryIsAdditiveOnly(false);
      setTips({});
      return;
    }

    void runHydrationForUser(
      userId,
      (user?.user_metadata || null) as AuthUserMetadataShape | null
    );
  }, [userId, runHydrationForUser]);

  const retryHydration = useCallback(async () => {
    if (!userId) return;
    await runHydrationForUser(
      userId,
      (user?.user_metadata || null) as AuthUserMetadataShape | null
    );
  }, [userId, user?.user_metadata, runHydrationForUser]);

  const updateProfile = useCallback(
    (patch: Partial<OnboardingProfile>) => {
      setState((prev) => {
        const nextProfile = mergeProfile(prev.profile, patch);
        const next: OnboardingState = { ...prev, profile: nextProfile };
        latestStateRef.current = next;
        if (userId) {
          writeCachedOnboardingRecord({
            version: 3,
            userId,
            state: next,
            syncStatus: 'pending_sync',
            localUpdatedAt: new Date().toISOString(),
          });
        }
        return next;
      });
    },
    [userId]
  );

  const setStep = useCallback(
    (step: number) => {
      setState((prev) => {
        const next: OnboardingState = { ...prev, step };
        latestStateRef.current = next;
        if (userId) {
          writeCachedOnboardingRecord({
            version: 3,
            userId,
            state: next,
            syncStatus: 'pending_sync',
            localUpdatedAt: new Date().toISOString(),
          });
        }
        return next;
      });
    },
    [userId]
  );

  const setCompleted = useCallback(
    (completed: boolean) => {
      setState((prev) => {
        const next: OnboardingState = { ...prev, completed };
        latestStateRef.current = next;
        return next;
      });
    },
    []
  );

  const setSpotlightStep = useCallback(
    (spotlightStep: number) => {
      setState((prev) => {
        const next: OnboardingState = { ...prev, spotlightStep };
        latestStateRef.current = next;
        return next;
      });
    },
    []
  );

  const setSpotlightCompleted = useCallback(
    (spotlightCompleted: boolean) => {
      setState((prev) => {
        const next: OnboardingState = { ...prev, spotlightCompleted };
        latestStateRef.current = next;
        return next;
      });
    },
    []
  );

  const clearSaveError = useCallback(() => {
    setSaveError(null);
  }, []);

  const saveProfile = useCallback(
    async (
      overrides: Partial<OnboardingState> & { profilePatch?: Partial<OnboardingProfile> } = {}
    ): Promise<SaveProfileResult> => {
      if (!userId || !user) {
        const errResult: SaveProfileResult = {
          ok: false,
          code: 'AUTH_REQUIRED',
          error: 'Please sign in before saving your profile.',
        };
        setSaveError(errResult.error!);
        return errResult;
      }

      const executeWrite = async (): Promise<SaveProfileResult> => {
        if (activeUserIdRef.current !== userId) {
          return {
            ok: false,
            code: 'AUTH_REQUIRED',
            error: 'Signed-in account changed before save completed.',
          };
        }

        const baseState = latestStateRef.current;
        const { profilePatch, ...stateOverrides } = overrides;
        const mergedProfile = mergeProfile(
          baseState.profile,
          stateOverrides.profile,
          profilePatch
        );

        const targetState: OnboardingState = {
          ...baseState,
          ...stateOverrides,
          profile: mergedProfile,
        };

        // Update local profile draft immediately without prematurely flipping `completed` or `hydrationStatus`
        setState((prev) => ({
          ...prev,
          profile: mergedProfile,
          step:
            typeof stateOverrides.step === 'number' ? stateOverrides.step : prev.step,
          spotlightStep:
            typeof stateOverrides.spotlightStep === 'number'
              ? stateOverrides.spotlightStep
              : prev.spotlightStep,
          spotlightCompleted:
            typeof stateOverrides.spotlightCompleted === 'boolean'
              ? stateOverrides.spotlightCompleted
              : prev.spotlightCompleted,
          // Preserve prior confirmed completion until remote upsert confirms
          completed: prev.completed,
        }));
        setSyncStatus('syncing');
        setSaveError(null);

        const result = await persistUserProfileToSupabase({
          client: supabase,
          userId,
          state: targetState,
          isConfigured: isSupabaseConfigured,
        });

        if (activeUserIdRef.current !== userId) {
          return result;
        }

        if (!result.ok || !result.state) {
          setSyncStatus('sync_error');
          setSaveError(result.error || 'Could not save your profile to Supabase.');
          return result;
        }

        latestStateRef.current = result.state;
        setState(result.state);
        setHydratedUserId(userId);
        setHydrationStatus(
          result.state.completed ? 'loaded_completed' : 'loaded_incomplete'
        );
        setSyncStatus('synced');
        setSaveError(null);
        setPendingCandidate(null);

        syncPublicSnapshotFromState(userId, user.email, result.state.profile);

        return result;
      };

      // Serialize concurrent saveProfile() calls in FIFO order to prevent stale-write races
      const queued = writeChainRef.current.then(executeWrite, executeWrite);
      writeChainRef.current = queued.then(
        () => undefined,
        () => undefined
      );
      return queued;
    },
    [userId, user]
  );

  const applyPendingRecoveryCandidate = useCallback(async (): Promise<SaveProfileResult> => {
    if (!pendingCandidate) {
      return { ok: true, state: latestStateRef.current };
    }
    return saveProfile({
      completed: pendingCandidate.completed,
      step: pendingCandidate.step,
      profile: pendingCandidate.profile,
      spotlightCompleted: pendingCandidate.spotlightCompleted,
      spotlightStep: pendingCandidate.spotlightStep,
    });
  }, [pendingCandidate, saveProfile]);

  const dismissPendingRecoveryCandidate = useCallback(() => {
    setPendingCandidate(null);
    setPendingRecoveryIsAdditiveOnly(false);
    if (userId) {
      writeCachedOnboardingRecord({
        version: 3,
        userId,
        state: latestStateRef.current,
        syncStatus: 'synced',
        localUpdatedAt: new Date().toISOString(),
        lastSyncedAt: new Date().toISOString(),
      });
    }
    setSyncStatus('synced');
  }, [userId]);

  const confirmLegacyAccountComplete = useCallback(async (): Promise<SaveProfileResult> => {
    const res = await saveProfile({
      completed: true,
      step: 6,
      profile: latestStateRef.current.profile,
    });
    if (res.ok) {
      setRecoveryReasons([]);
    }
    return res;
  }, [saveProfile]);

  const proceedToOnboardingFromRecovery = useCallback(() => {
    setHydrationStatus('loaded_incomplete');
  }, []);

  const resetOnboarding = useCallback(async (): Promise<SaveProfileResult> => {
    if (!userId) {
      return {
        ok: false,
        code: 'AUTH_REQUIRED',
        error: 'You must be signed in to reset onboarding.',
      };
    }

    const result = await resetOnboardingForUser({
      client: supabase,
      userId,
      isConfigured: isSupabaseConfigured,
    });

    if (result.ok && result.state) {
      latestStateRef.current = result.state;
      setState(result.state);
      setHydratedUserId(userId);
      setHydrationStatus('loaded_incomplete');
      setSyncStatus('synced');
      setSaveError(null);
      setPendingCandidate(null);
      setTips({});
    } else {
      setSaveError(result.error || 'Could not reset onboarding.');
    }

    return result;
  }, [userId]);

  const dismissTip = useCallback(
    async (tipId: string) => {
      if (!userId) return;
      setTips((prev) => ({ ...prev, [tipId]: true }));
      try {
        await supabase.from('user_tips').upsert(
          {
            user_id: userId,
            tip_id: tipId,
            dismissed: true,
          },
          { onConflict: 'user_id, tip_id' }
        );
      } catch {
        /* ignore non-critical tip error */
      }
    },
    [userId]
  );

  const hasTip = useCallback(
    (tipId: string) => {
      return !tips[tipId];
    },
    [tips]
  );

  // Strict user isolation: if `userId` changed and effect hasn't finished resetting yet,
  // never expose another user's state or hydrated completion status.
  const isUserMismatch = Boolean(userId) && hydratedUserId !== userId;
  const effectiveState = !userId || isUserMismatch ? DEFAULT_ONBOARDING_STATE : state;
  const effectiveHydrationStatus: ProfileHydrationStatus = !userId
    ? 'unauthenticated'
    : isUserMismatch
      ? 'loading'
      : hydrationStatus;
  const effectiveLoading = Boolean(userId) && effectiveHydrationStatus === 'loading';
  const effectiveTips = !userId || isUserMismatch ? {} : tips;

  return (
    <OnboardingContext.Provider
      value={{
        ...effectiveState,
        loading: effectiveLoading,
        hydrationStatus: effectiveHydrationStatus,
        hydratedUserId: isUserMismatch ? null : hydratedUserId,
        hydrationError: isUserMismatch ? null : hydrationError,
        hydrationErrorCode: isUserMismatch ? null : hydrationErrorCode,
        missingColumn: isUserMismatch ? null : missingColumn,
        suspectedMigration: isUserMismatch ? null : suspectedMigration,
        recoveryReasons: isUserMismatch ? [] : recoveryReasons,
        confirmLegacyAccountComplete,
        proceedToOnboardingFromRecovery,
        syncStatus: isUserMismatch ? 'idle' : syncStatus,
        saveError: isUserMismatch ? null : saveError,
        clearSaveError,
        retryHydration,
        hasPendingRecoveryCandidate: !isUserMismatch && Boolean(pendingCandidate),
        pendingRecoveryIsAdditiveOnly: !isUserMismatch && pendingRecoveryIsAdditiveOnly,
        applyPendingRecoveryCandidate,
        dismissPendingRecoveryCandidate,
        updateProfile,
        setStep,
        setCompleted,
        setSpotlightStep,
        setSpotlightCompleted,
        saveProfile,
        resetOnboarding,
        tips: effectiveTips,
        dismissTip,
        hasTip,
      }}
    >
      {children}
    </OnboardingContext.Provider>
  );
}

export function useOnboarding() {
  const ctx = useContext(OnboardingContext);
  if (!ctx) throw new Error('useOnboarding must be used within OnboardingProvider');
  return ctx;
}

export const ONBOARDING_STEPS = [
  'Upload Resume',
  'Your Details',
  'Your Experience',
  'Welcome & Policies',
  'Your Location',
  'Your Goals',
  "You're In",
];

export const ROLE_TYPES = [
  'Founder',
  'Entrepreneur',
  'Builder',
  'Student',
  'Researcher',
  'Professional',
  'Freelancer',
];

export const OPPORTUNITY_TYPES = [
  'Fellowships',
  'Grants',
  'Jobs',
  'Accelerators',
  'Conferences',
  'Internships',
  'Scholarships',
  'Awards',
];
