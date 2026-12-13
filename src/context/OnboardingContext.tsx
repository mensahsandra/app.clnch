import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { useAuth } from './AuthContext';
import { supabase } from '../services/supabase';
import { resolvePublicHandle, savePublicProfileSnapshot } from '../utils/publicProfile';

export interface ProfileExperience {
  id: string;
  title: string;
  organization: string;
  startDate: string;
  endDate: string;
  description: string;
}

export interface ProfileEducation {
  id: string;
  degree: string;
  institution: string;
  startDate: string;
  endDate: string;
  description: string;
}

export interface SocialProfiles {
  x?: string;
  instagram?: string;
  youtube?: string;
  tiktok?: string;
  github?: string;
  scholar?: string;
  website?: string;
}

export interface OnboardingProfile {
  fullName: string;
  preferredName: string;
  firstName: string;
  lastName: string;
  phoneCountryCode: string;
  phoneNumber: string;
  linkedinUrl: string;
  socialProfiles: SocialProfiles;
  experiences: ProfileExperience[];
  educations: ProfileEducation[];
  country: string;
  countryCode: string;
  city: string;
  region: string;
  primaryLocationConfirmed: boolean;
  background: string;
  roleType: string;
  goals: string;
  goalCategories: string[];
  customGoalNote: string;
  opportunityTypes: string[];
  notes: string;
  systemInstructions: string;
  skills: string[];
  cvFileName: string;
  cvUploadedAt: string;
  acceptedPrivacy: boolean;
  acceptedTerms: boolean;
  acceptedPoliciesAt: string;
  memberSince: string;
  avatarUrl: string;
  publicHandle: string;
  showLocationOnCard: boolean;
  showEmailOnCard: boolean;
  theme: string;
  extensionInstalled: boolean;
}

export interface OnboardingState {
  completed: boolean;
  step: number;
  profile: OnboardingProfile;
  spotlightCompleted: boolean;
  spotlightStep: number;
}

interface OnboardingContextValue extends OnboardingState {
  loading: boolean;
  updateProfile: (patch: Partial<OnboardingProfile>) => void;
  setStep: (step: number) => void;
  setCompleted: (completed: boolean) => void;
  setSpotlightStep: (step: number) => void;
  setSpotlightCompleted: (completed: boolean) => void;
  saveProfile: (overrides?: Partial<OnboardingState> & { profilePatch?: Partial<OnboardingProfile> }) => Promise<void>;
  resetOnboarding: () => Promise<void>;
  tips: Record<string, boolean>;
  dismissTip: (tipId: string) => Promise<void>;
  hasTip: (tipId: string) => boolean;
}

const DEFAULT_PROFILE: OnboardingProfile = {
  fullName: '',
  preferredName: '',
  firstName: '',
  lastName: '',
  phoneCountryCode: '+233',
  phoneNumber: '',
  linkedinUrl: '',
  socialProfiles: {},
  experiences: [],
  educations: [],
  country: '',
  countryCode: '',
  city: '',
  region: '',
  primaryLocationConfirmed: false,
  background: '',
  roleType: '',
  goals: '',
  goalCategories: [],
  customGoalNote: '',
  opportunityTypes: [],
  notes: '',
  systemInstructions: '',
  skills: [],
  cvFileName: '',
  cvUploadedAt: '',
  acceptedPrivacy: false,
  acceptedTerms: false,
  acceptedPoliciesAt: '',
  memberSince: new Date().toLocaleDateString('en-US', { month: 'short', year: 'numeric' }),
  avatarUrl: '',
  publicHandle: '',
  showLocationOnCard: false,
  showEmailOnCard: false,
  theme: 'warm',
  extensionInstalled: false,
};

const DEFAULT_STATE: OnboardingState = {
  completed: false,
  step: 0,
  profile: DEFAULT_PROFILE,
  spotlightCompleted: false,
  spotlightStep: 0,
};

const ONBOARDING_CACHE_PREFIX = 'clnch_onboarding_v2_';

function mergeProfile(base: OnboardingProfile, ...patches: Array<Partial<OnboardingProfile> | undefined | null>): OnboardingProfile {
  let merged: OnboardingProfile = { ...base };
  for (const patch of patches) {
    if (!patch) continue;
    merged = {
      ...merged,
      ...patch,
      socialProfiles: {
        ...(merged.socialProfiles || {}),
        ...(patch.socialProfiles || {}),
      },
      experiences: Array.isArray(patch.experiences) ? patch.experiences : merged.experiences,
      educations: Array.isArray(patch.educations) ? patch.educations : merged.educations,
      goalCategories: Array.isArray(patch.goalCategories) ? patch.goalCategories : merged.goalCategories,
      opportunityTypes: Array.isArray(patch.opportunityTypes) ? patch.opportunityTypes : merged.opportunityTypes,
      skills: Array.isArray(patch.skills) ? patch.skills : merged.skills,
    };
  }
  if (!merged.fullName && (merged.firstName || merged.lastName)) {
    merged.fullName = [merged.firstName, merged.lastName].filter(Boolean).join(' ').trim();
  }
  if (!merged.firstName && merged.fullName) {
    const parts = merged.fullName.trim().split(/\s+/);
    merged.firstName = parts[0] || '';
    merged.lastName = merged.lastName || parts.slice(1).join(' ');
  }
  if (!merged.preferredName && merged.firstName) {
    merged.preferredName = merged.firstName;
  }
  return merged;
}

function getCachedState(userId?: string): OnboardingState | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(`${ONBOARDING_CACHE_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as OnboardingState;
    return {
      ...DEFAULT_STATE,
      ...parsed,
      profile: mergeProfile(DEFAULT_PROFILE, parsed.profile),
    };
  } catch {
    return null;
  }
}

function setCachedState(userId: string, s: OnboardingState) {
  try {
    localStorage.setItem(`${ONBOARDING_CACHE_PREFIX}${userId}`, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export function OnboardingProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [state, setState] = useState<OnboardingState>(() => {
    const cached = user ? getCachedState(user.id) : null;
    return cached || DEFAULT_STATE;
  });
  const [loading, setLoading] = useState(() => {
    if (!user) return false;
    const cached = getCachedState(user.id);
    return !cached;
  });
  const [tips, setTips] = useState<Record<string, boolean>>({});

  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId) {
      setState(DEFAULT_STATE);
      setTips({});
      setLoading(false);
      return;
    }

    const cached = getCachedState(userId);
    if (cached) {
      setState(cached);
    } else {
      setLoading(true);
    }

    let isMounted = true;

    const load = async () => {
      const timer = setTimeout(() => {
        if (isMounted) setLoading(false);
      }, 2000);

      try {
        const [{ data: profile }, authUserRes, { data: tipsData }] = await Promise.all([
          supabase.from('user_profiles').select('*').eq('user_id', userId).maybeSingle(),
          supabase.auth.getUser().catch(() => ({ data: { user: null } })),
          supabase.from('user_tips').select('tip_id, dismissed').eq('user_id', userId),
        ]);

        if (!isMounted) return;

        const authUser = authUserRes?.data?.user || user;
        const authMeta = (authUser?.user_metadata || {}) as {
          onboarding_completed?: boolean;
          onboarding_step?: number;
          clnch_profile?: Partial<OnboardingProfile>;
          avatar_url?: string;
          picture?: string;
        };

        const dbCompleted = Boolean(profile?.onboarding_completed);
        const metaCompleted = Boolean(authMeta?.onboarding_completed);
        const cachedCompleted = Boolean(cached?.completed);

        const oauthAvatar =
          authMeta?.clnch_profile?.avatarUrl === undefined && !cached?.profile?.avatarUrl
            ? authMeta.avatar_url || authMeta.picture || ''
            : '';

        const dbPatch: Partial<OnboardingProfile> = profile
          ? {
              fullName: profile.full_name || '',
              preferredName: profile.preferred_name || '',
              background: profile.background || '',
              roleType: profile.role_type || '',
              goals: profile.goals || '',
              opportunityTypes: Array.isArray(profile.opportunity_types) ? profile.opportunity_types : [],
              theme: profile.theme || 'warm',
              extensionInstalled: Boolean(profile.extension_installed),
            }
          : {};

        const mergedProfile = mergeProfile(
          DEFAULT_PROFILE,
          oauthAvatar ? { avatarUrl: oauthAvatar } : undefined,
          dbPatch,
          authMeta?.clnch_profile,
          cached?.profile
        );

        const nextState: OnboardingState = {
          completed: dbCompleted || metaCompleted || cachedCompleted,
          step: profile?.onboarding_step ?? authMeta?.onboarding_step ?? cached?.step ?? 0,
          profile: mergedProfile,
          spotlightCompleted: profile?.spotlight_tour_completed ?? cached?.spotlightCompleted ?? false,
          spotlightStep: profile?.spotlight_tour_step ?? cached?.spotlightStep ?? 0,
        };

        setState(nextState);
        setCachedState(userId, nextState);

        if (tipsData) {
          const tipsMap: Record<string, boolean> = {};
          for (const t of tipsData) {
            tipsMap[t.tip_id] = t.dismissed;
          }
          setTips(tipsMap);
        }
      } catch (err) {
        console.warn('Failed to load onboarding state from Supabase:', err);
      } finally {
        clearTimeout(timer);
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    void load();

    return () => {
      isMounted = false;
    };
  }, [userId]);

  const updateProfile = useCallback(
    (patch: Partial<OnboardingProfile>) => {
      setState((prev) => {
        const nextProfile = mergeProfile(prev.profile, patch);
        const next = { ...prev, profile: nextProfile };
        if (user) setCachedState(user.id, next);
        return next;
      });
    },
    [user]
  );

  const setStep = useCallback(
    (step: number) => {
      setState((prev) => {
        const next = { ...prev, step };
        if (user) setCachedState(user.id, next);
        return next;
      });
    },
    [user]
  );

  const setCompleted = useCallback(
    (completed: boolean) => {
      setState((prev) => {
        const next = { ...prev, completed };
        if (user) setCachedState(user.id, next);
        return next;
      });
    },
    [user]
  );

  const setSpotlightStep = useCallback(
    (spotlightStep: number) => {
      setState((prev) => {
        const next = { ...prev, spotlightStep };
        if (user) setCachedState(user.id, next);
        return next;
      });
    },
    [user]
  );

  const setSpotlightCompleted = useCallback(
    (spotlightCompleted: boolean) => {
      setState((prev) => {
        const next = { ...prev, spotlightCompleted };
        if (user) setCachedState(user.id, next);
        return next;
      });
    },
    [user]
  );

  const saveProfile = useCallback(
    async (
      overrides: Partial<OnboardingState> & { profilePatch?: Partial<OnboardingProfile> } = {}
    ) => {
      if (!user) return;
      const { profilePatch, ...stateOverrides } = overrides;
      const mergedProfile = mergeProfile(
        state.profile,
        stateOverrides.profile,
        profilePatch
      );
      const nextState: OnboardingState = {
        ...state,
        ...stateOverrides,
        profile: mergedProfile,
      };
      setState(nextState);
      setCachedState(user.id, nextState);

      const { profile, completed, step, spotlightCompleted, spotlightStep } = nextState;
      const fullPhone = [profile.phoneCountryCode, profile.phoneNumber].filter(Boolean).join(' ').trim();

      const resolvedHandle = resolvePublicHandle(
        profile.publicHandle,
        profile.fullName || [profile.firstName, profile.lastName].filter(Boolean).join(' '),
        user.email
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
        verifiedEmail:
          profile.showEmailOnCard && user.email ? user.email : undefined,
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

      try {
        await Promise.allSettled([
          supabase.from('user_profiles').upsert(
            {
              user_id: user.id,
              full_name: profile.fullName || null,
              preferred_name: profile.preferredName || profile.firstName || null,
              background: profile.background || null,
              role_type: profile.roleType || profile.experiences[0]?.title || null,
              goals: profile.goals || null,
              opportunity_types:
                profile.opportunityTypes.length > 0 ? profile.opportunityTypes : null,
              whatsapp_number: fullPhone || null,
              theme: profile.theme || null,
              onboarding_completed: completed,
              onboarding_step: step,
              extension_installed: profile.extensionInstalled,
              spotlight_tour_completed: spotlightCompleted,
              spotlight_tour_step: spotlightStep,
            },
            { onConflict: 'user_id' }
          ),
          supabase.auth.updateUser({
            data: {
              onboarding_completed: completed,
              onboarding_step: step,
              clnch_profile: profile,
            },
          }),
        ]);
      } catch (err) {
        console.warn('Could not sync profile to Supabase:', err);
      }
    },
    [user, state]
  );

  const resetOnboarding = useCallback(async () => {
    if (!user) return;
    const resetState = {
      ...DEFAULT_STATE,
      profile: { ...DEFAULT_PROFILE },
    };
    setState(resetState);
    setCachedState(user.id, resetState);
    setTips({});
    try {
      await Promise.allSettled([
        supabase.from('user_profiles').upsert(
          {
            user_id: user.id,
            onboarding_completed: false,
            onboarding_step: 0,
            spotlight_tour_completed: false,
            spotlight_tour_step: 0,
          },
          { onConflict: 'user_id' }
        ),
        supabase.auth.updateUser({
          data: {
            onboarding_completed: false,
            onboarding_step: 0,
          },
        }),
        supabase.from('user_tips').delete().eq('user_id', user.id),
      ]);
    } catch {
      /* ignore */
    }
  }, [user]);

  const dismissTip = useCallback(
    async (tipId: string) => {
      if (!user) return;
      setTips((prev) => ({ ...prev, [tipId]: true }));
      try {
        await supabase.from('user_tips').upsert(
          {
            user_id: user.id,
            tip_id: tipId,
            dismissed: true,
          },
          { onConflict: 'user_id, tip_id' }
        );
      } catch {
        /* ignore */
      }
    },
    [user]
  );

  const hasTip = useCallback(
    (tipId: string) => {
      return !tips[tipId];
    },
    [tips]
  );

  return (
    <OnboardingContext.Provider
      value={{
        ...state,
        loading,
        updateProfile,
        setStep,
        setCompleted,
        setSpotlightStep,
        setSpotlightCompleted,
        saveProfile,
        resetOnboarding,
        tips,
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
