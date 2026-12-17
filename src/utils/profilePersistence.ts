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
  cvStoragePath?: string;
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

export type ProfileHydrationStatus =
  | 'unauthenticated'
  | 'loading'
  | 'loaded_completed'
  | 'loaded_incomplete'
  | 'needs_account_recovery'
  | 'load_error';

export type ProfileSyncStatus = 'idle' | 'syncing' | 'synced' | 'pending_sync' | 'sync_error';

export interface CachedOnboardingRecord {
  version: 3;
  userId: string;
  state: OnboardingState;
  syncStatus: ProfileSyncStatus;
  localUpdatedAt: string;
  lastSyncedAt?: string;
  lastError?: string;
}

export interface ProfileDataJsonb {
  schemaVersion: 1;
  updatedAt: string;
  customGoalNote?: string;
  systemInstructions?: string;
  skills?: string[];
  cvUploadedAt?: string;
  cvStoragePath?: string;
  memberSince?: string;
  avatarUrl?: string;
  publicHandle?: string;
  showLocationOnCard?: boolean;
  showEmailOnCard?: boolean;
  // Canonical non-binary mirror for resilience across schema revisions
  richSnapshot?: {
    firstName?: string;
    lastName?: string;
    preferredName?: string;
    fullName?: string;
    phoneCountryCode?: string;
    phoneNumber?: string;
    linkedinUrl?: string;
    socialProfiles?: SocialProfiles;
    experiences?: ProfileExperience[];
    educations?: ProfileEducation[];
    country?: string;
    countryCode?: string;
    city?: string;
    region?: string;
    primaryLocationConfirmed?: boolean;
    background?: string;
    roleType?: string;
    goals?: string;
    goalCategories?: string[];
    opportunityTypes?: string[];
    notes?: string;
    cvFileName?: string;
    acceptedPrivacy?: boolean;
    acceptedTerms?: boolean;
    acceptedPoliciesAt?: string;
    theme?: string;
    extensionInstalled?: boolean;
  };
}

export interface CanonicalUserProfileRow {
  user_id: string;
  full_name: string | null;
  preferred_name: string | null;
  first_name: string | null;
  last_name: string | null;
  phone_country_code: string | null;
  phone_number: string | null;
  whatsapp_number: string | null;
  linkedin_url: string | null;
  social_profiles: SocialProfiles;
  experiences: ProfileExperience[];
  educations: ProfileEducation[];
  country: string | null;
  country_code: string | null;
  city: string | null;
  region: string | null;
  primary_location_confirmed: boolean;
  background: string | null;
  role_type: string | null;
  goals: string | null;
  goal_categories: string[];
  opportunity_types: string[] | null;
  notes: string | null;
  cv_file_name: string | null;
  accepted_privacy: boolean;
  accepted_terms: boolean;
  accepted_policies_at: string | null;
  theme: string | null;
  onboarding_completed: boolean;
  onboarding_step: number;
  extension_installed: boolean;
  spotlight_tour_completed: boolean;
  spotlight_tour_step: number;
  profile_data: ProfileDataJsonb;
  updated_at?: string;
}

export interface RawUserProfileDbRow extends Partial<CanonicalUserProfileRow> {
  id?: string;
  created_at?: string;
}

export interface AuthUserMetadataShape {
  onboarding_completed?: boolean;
  onboarding_step?: number;
  profile_updated_at?: string;
  clnch_profile?: Partial<OnboardingProfile>;
  avatar_url?: string;
  picture?: string;
}

export const DEFAULT_PROFILE: OnboardingProfile = {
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
  cvStoragePath: '',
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

export const DEFAULT_ONBOARDING_STATE: OnboardingState = {
  completed: false,
  step: 0,
  profile: DEFAULT_PROFILE,
  spotlightCompleted: false,
  spotlightStep: 0,
};

export const ONBOARDING_CACHE_V2_PREFIX = 'clnch_onboarding_v2_';
export const ONBOARDING_CACHE_V3_PREFIX = 'clnch_onboarding_v3_';

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

function asString(val: unknown): string {
  return typeof val === 'string' ? val : '';
}

function asStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  return val.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
}

function normalizeExperiences(val: unknown): ProfileExperience[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      id: isNonEmptyString(item.id) ? item.id : `exp-${idx}`,
      title: asString(item.title),
      organization: asString(item.organization),
      startDate: asString(item.startDate),
      endDate: asString(item.endDate),
      description: asString(item.description),
    }));
}

function normalizeEducations(val: unknown): ProfileEducation[] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .map((item, idx) => ({
      id: isNonEmptyString(item.id) ? item.id : `edu-${idx}`,
      degree: asString(item.degree),
      institution: asString(item.institution),
      startDate: asString(item.startDate),
      endDate: asString(item.endDate),
      description: asString(item.description),
    }));
}

function normalizeSocialProfiles(val: unknown): SocialProfiles {
  if (!val || typeof val !== 'object') return {};
  const src = val as Record<string, unknown>;
  const out: SocialProfiles = {};
  for (const key of ['x', 'instagram', 'youtube', 'tiktok', 'github', 'scholar', 'website'] as const) {
    if (isNonEmptyString(src[key])) {
      out[key] = src[key].trim();
    }
  }
  return out;
}

/**
 * Merges profile patches safely without clobbering existing populated values
 * when a later source only supplies empty strings/undefined.
 * Explicit replacements (like `clearable` edits via `mergeProfilePreserveAware(prev, patch, { allowEmptyOverwrite: true })`)
 * allow intentional clearing during UI editing, while hydration merges can protect populated fields.
 */
export function mergeProfile(
  base: OnboardingProfile,
  ...patches: Array<Partial<OnboardingProfile> | undefined | null>
): OnboardingProfile {
  let merged: OnboardingProfile = {
    ...base,
    socialProfiles: { ...(base.socialProfiles || {}) },
    experiences: Array.isArray(base.experiences) ? [...base.experiences] : [],
    educations: Array.isArray(base.educations) ? [...base.educations] : [],
    goalCategories: Array.isArray(base.goalCategories) ? [...base.goalCategories] : [],
    opportunityTypes: Array.isArray(base.opportunityTypes) ? [...base.opportunityTypes] : [],
    skills: Array.isArray(base.skills) ? [...base.skills] : [],
  };

  for (const patch of patches) {
    if (!patch) continue;
    const nextSocials: SocialProfiles = { ...(merged.socialProfiles || {}) };
    if (patch.socialProfiles && typeof patch.socialProfiles === 'object') {
      for (const [k, v] of Object.entries(patch.socialProfiles)) {
        if (typeof v === 'string') {
          if (v.trim()) {
            nextSocials[k as keyof SocialProfiles] = v;
          } else {
            delete nextSocials[k as keyof SocialProfiles];
          }
        }
      }
    }

    merged = {
      ...merged,
      ...patch,
      socialProfiles: nextSocials,
      experiences: Array.isArray(patch.experiences) ? patch.experiences : merged.experiences,
      educations: Array.isArray(patch.educations) ? patch.educations : merged.educations,
      goalCategories: Array.isArray(patch.goalCategories)
        ? patch.goalCategories
        : merged.goalCategories,
      opportunityTypes: Array.isArray(patch.opportunityTypes)
        ? patch.opportunityTypes
        : merged.opportunityTypes,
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

/**
 * Merges hydration patches while refusing to overwrite an already-populated field
 * with an empty string, empty array, or false default from an incomplete source.
 */
function mergeHydrationPatch(
  base: OnboardingProfile,
  patch: Partial<OnboardingProfile> | undefined | null
): OnboardingProfile {
  if (!patch) return base;
  const safePatch: Partial<OnboardingProfile> = {};

  const stringKeys: Array<keyof OnboardingProfile> = [
    'fullName',
    'preferredName',
    'firstName',
    'lastName',
    'phoneCountryCode',
    'phoneNumber',
    'linkedinUrl',
    'country',
    'countryCode',
    'city',
    'region',
    'background',
    'roleType',
    'goals',
    'customGoalNote',
    'notes',
    'systemInstructions',
    'cvFileName',
    'cvUploadedAt',
    'cvStoragePath',
    'acceptedPoliciesAt',
    'memberSince',
    'avatarUrl',
    'publicHandle',
    'theme',
  ];

  for (const key of stringKeys) {
    const val = patch[key];
    if (typeof val === 'string' && val.trim().length > 0) {
      (safePatch as Record<string, unknown>)[key] = val;
    }
  }

  const boolKeys: Array<keyof OnboardingProfile> = [
    'primaryLocationConfirmed',
    'acceptedPrivacy',
    'acceptedTerms',
    'showLocationOnCard',
    'showEmailOnCard',
    'extensionInstalled',
  ];

  for (const key of boolKeys) {
    const val = patch[key];
    if (val === true) {
      (safePatch as Record<string, unknown>)[key] = true;
    } else if (typeof val === 'boolean' && typeof base[key] !== 'boolean') {
      (safePatch as Record<string, unknown>)[key] = val;
    }
  }

  if (patch.socialProfiles && Object.keys(patch.socialProfiles).length > 0) {
    safePatch.socialProfiles = {
      ...(base.socialProfiles || {}),
      ...patch.socialProfiles,
    };
  }
  if (Array.isArray(patch.experiences) && patch.experiences.length > 0) {
    safePatch.experiences = patch.experiences;
  }
  if (Array.isArray(patch.educations) && patch.educations.length > 0) {
    safePatch.educations = patch.educations;
  }
  if (Array.isArray(patch.goalCategories) && patch.goalCategories.length > 0) {
    safePatch.goalCategories = patch.goalCategories;
  }
  if (Array.isArray(patch.opportunityTypes) && patch.opportunityTypes.length > 0) {
    safePatch.opportunityTypes = patch.opportunityTypes;
  }
  if (Array.isArray(patch.skills) && patch.skills.length > 0) {
    safePatch.skills = patch.skills;
  }

  return mergeProfile(base, safePatch);
}

/**
 * Strips any binary data or huge base64 strings before putting a mirror into JSONB or auth metadata.
 * Specifically:
 * - Never includes raw CV file binaries (`dataBase64`, `rawFile`, etc.).
 * - For `auth.users.user_metadata`, omits `data:` avatar URIs so JWT/user_metadata never fails due to size limits.
 */
export function sanitizeProfileForStorage(profile: OnboardingProfile): OnboardingProfile {
  const clean = mergeProfile(DEFAULT_PROFILE, profile);
  // Ensure no accidental binary property leaks even if passed via `any`
  const record = clean as unknown as Record<string, unknown>;
  delete record.dataBase64;
  delete record.cvBinary;
  delete record.fileBuffer;
  return clean;
}

export function serializeCompactAuthMetadata(
  state: OnboardingState,
  updatedAt = new Date().toISOString()
): {
  onboarding_completed: boolean;
  onboarding_step: number;
  profile_updated_at: string;
  clnch_profile: Partial<OnboardingProfile>;
} {
  const clean = sanitizeProfileForStorage(state.profile);
  // Exclude large base64 data: URLs from user_metadata so GoTrue never rejects or bloats JWTs
  const safeAvatar =
    clean.avatarUrl && !clean.avatarUrl.startsWith('data:') ? clean.avatarUrl : '';

  return {
    onboarding_completed: Boolean(state.completed),
    onboarding_step: Number.isFinite(state.step) ? state.step : 0,
    profile_updated_at: updatedAt,
    clnch_profile: {
      fullName: clean.fullName,
      preferredName: clean.preferredName,
      firstName: clean.firstName,
      lastName: clean.lastName,
      phoneCountryCode: clean.phoneCountryCode,
      phoneNumber: clean.phoneNumber,
      linkedinUrl: clean.linkedinUrl,
      socialProfiles: clean.socialProfiles,
      experiences: clean.experiences,
      educations: clean.educations,
      country: clean.country,
      countryCode: clean.countryCode,
      city: clean.city,
      region: clean.region,
      primaryLocationConfirmed: clean.primaryLocationConfirmed,
      background: clean.background,
      roleType: clean.roleType,
      goals: clean.goals,
      goalCategories: clean.goalCategories,
      customGoalNote: clean.customGoalNote,
      opportunityTypes: clean.opportunityTypes,
      notes: clean.notes,
      systemInstructions: clean.systemInstructions,
      skills: clean.skills,
      cvFileName: clean.cvFileName,
      cvUploadedAt: clean.cvUploadedAt,
      cvStoragePath: clean.cvStoragePath || '',
      acceptedPrivacy: clean.acceptedPrivacy,
      acceptedTerms: clean.acceptedTerms,
      acceptedPoliciesAt: clean.acceptedPoliciesAt,
      memberSince: clean.memberSince,
      avatarUrl: safeAvatar,
      publicHandle: clean.publicHandle,
      showLocationOnCard: clean.showLocationOnCard,
      showEmailOnCard: clean.showEmailOnCard,
      theme: clean.theme,
      extensionInstalled: clean.extensionInstalled,
    },
  };
}

export function serializeProfileToDbRow(params: {
  userId: string;
  state: OnboardingState;
  updatedAt?: string;
}): CanonicalUserProfileRow {
  const updatedAt = params.updatedAt || new Date().toISOString();
  const profile = sanitizeProfileForStorage(params.state.profile);
  const fullName =
    profile.fullName.trim() ||
    [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim();
  const fullPhone = profile.phoneNumber.trim()
    ? [profile.phoneCountryCode, profile.phoneNumber]
        .filter((v) => Boolean(v && v.trim()))
        .join(' ')
        .trim()
    : '';

  const profileData: ProfileDataJsonb = {
    schemaVersion: 1,
    updatedAt,
    customGoalNote: profile.customGoalNote || '',
    systemInstructions: profile.systemInstructions || '',
    skills: profile.skills,
    cvUploadedAt: profile.cvUploadedAt || '',
    cvStoragePath: profile.cvStoragePath || '',
    memberSince: profile.memberSince || '',
    avatarUrl: profile.avatarUrl || '',
    publicHandle: profile.publicHandle || '',
    showLocationOnCard: Boolean(profile.showLocationOnCard),
    showEmailOnCard: Boolean(profile.showEmailOnCard),
    richSnapshot: {
      firstName: profile.firstName,
      lastName: profile.lastName,
      preferredName: profile.preferredName,
      fullName,
      phoneCountryCode: profile.phoneCountryCode,
      phoneNumber: profile.phoneNumber,
      linkedinUrl: profile.linkedinUrl,
      socialProfiles: profile.socialProfiles,
      experiences: profile.experiences,
      educations: profile.educations,
      country: profile.country,
      countryCode: profile.countryCode,
      city: profile.city,
      region: profile.region,
      primaryLocationConfirmed: Boolean(profile.primaryLocationConfirmed),
      background: profile.background,
      roleType: profile.roleType,
      goals: profile.goals,
      goalCategories: profile.goalCategories,
      opportunityTypes: profile.opportunityTypes,
      notes: profile.notes,
      cvFileName: profile.cvFileName,
      acceptedPrivacy: Boolean(profile.acceptedPrivacy),
      acceptedTerms: Boolean(profile.acceptedTerms),
      acceptedPoliciesAt: profile.acceptedPoliciesAt,
      theme: profile.theme,
      extensionInstalled: Boolean(profile.extensionInstalled),
    },
  };

  return {
    user_id: params.userId,
    full_name: fullName || null,
    preferred_name: profile.preferredName.trim() || profile.firstName.trim() || null,
    first_name: profile.firstName.trim() || null,
    last_name: profile.lastName.trim() || null,
    phone_country_code: profile.phoneCountryCode.trim() || null,
    phone_number: profile.phoneNumber.trim() || null,
    whatsapp_number: fullPhone || null,
    linkedin_url: profile.linkedinUrl.trim() || null,
    social_profiles: profile.socialProfiles || {},
    experiences: profile.experiences || [],
    educations: profile.educations || [],
    country: profile.country.trim() || null,
    country_code: profile.countryCode.trim() || null,
    city: profile.city.trim() || null,
    region: profile.region.trim() || null,
    primary_location_confirmed: Boolean(profile.primaryLocationConfirmed),
    background: profile.background.trim() || null,
    role_type: profile.roleType.trim() || profile.experiences[0]?.title || null,
    goals: profile.goals.trim() || null,
    goal_categories: profile.goalCategories || [],
    opportunity_types:
      profile.opportunityTypes.length > 0 ? profile.opportunityTypes : [],
    notes: profile.notes.trim() || null,
    cv_file_name: profile.cvFileName.trim() || null,
    accepted_privacy: Boolean(profile.acceptedPrivacy),
    accepted_terms: Boolean(profile.acceptedTerms),
    accepted_policies_at: profile.acceptedPoliciesAt || null,
    theme: profile.theme || 'warm',
    onboarding_completed: Boolean(params.state.completed),
    onboarding_step: Number.isFinite(params.state.step) ? params.state.step : 0,
    extension_installed: Boolean(profile.extensionInstalled),
    spotlight_tour_completed: Boolean(params.state.spotlightCompleted),
    spotlight_tour_step: Number.isFinite(params.state.spotlightStep)
      ? params.state.spotlightStep
      : 0,
    profile_data: profileData,
    updated_at: updatedAt,
  };
}

export function deserializeDbRowToProfilePatch(
  row: RawUserProfileDbRow | null | undefined
): Partial<OnboardingProfile> | null {
  if (!row) return null;

  const profileData =
    row.profile_data && typeof row.profile_data === 'object'
      ? (row.profile_data as Partial<ProfileDataJsonb>)
      : undefined;
  const snapshot =
    profileData?.richSnapshot && typeof profileData.richSnapshot === 'object'
      ? profileData.richSnapshot
      : undefined;

  // Build baseline patch from profile_data JSONB first, then overlay authoritative top-level columns
  let patch: Partial<OnboardingProfile> = {};

  if (snapshot) {
    patch = {
      ...patch,
      firstName: asString(snapshot.firstName),
      lastName: asString(snapshot.lastName),
      preferredName: asString(snapshot.preferredName),
      fullName: asString(snapshot.fullName),
      phoneCountryCode: asString(snapshot.phoneCountryCode),
      phoneNumber: asString(snapshot.phoneNumber),
      linkedinUrl: asString(snapshot.linkedinUrl),
      socialProfiles: normalizeSocialProfiles(snapshot.socialProfiles),
      experiences: normalizeExperiences(snapshot.experiences),
      educations: normalizeEducations(snapshot.educations),
      country: asString(snapshot.country),
      countryCode: asString(snapshot.countryCode),
      city: asString(snapshot.city),
      region: asString(snapshot.region),
      primaryLocationConfirmed: Boolean(snapshot.primaryLocationConfirmed),
      background: asString(snapshot.background),
      roleType: asString(snapshot.roleType),
      goals: asString(snapshot.goals),
      goalCategories: asStringArray(snapshot.goalCategories),
      opportunityTypes: asStringArray(snapshot.opportunityTypes),
      notes: asString(snapshot.notes),
      cvFileName: asString(snapshot.cvFileName),
      acceptedPrivacy: Boolean(snapshot.acceptedPrivacy),
      acceptedTerms: Boolean(snapshot.acceptedTerms),
      acceptedPoliciesAt: asString(snapshot.acceptedPoliciesAt),
      theme: asString(snapshot.theme),
      extensionInstalled: Boolean(snapshot.extensionInstalled),
    };
  }

  if (profileData) {
    if (isNonEmptyString(profileData.customGoalNote)) {
      patch.customGoalNote = profileData.customGoalNote;
    }
    if (isNonEmptyString(profileData.systemInstructions)) {
      patch.systemInstructions = profileData.systemInstructions;
    }
    if (Array.isArray(profileData.skills) && profileData.skills.length > 0) {
      patch.skills = asStringArray(profileData.skills);
    }
    if (isNonEmptyString(profileData.cvUploadedAt)) {
      patch.cvUploadedAt = profileData.cvUploadedAt;
    }
    if (isNonEmptyString(profileData.cvStoragePath)) {
      patch.cvStoragePath = profileData.cvStoragePath;
    }
    if (isNonEmptyString(profileData.memberSince)) {
      patch.memberSince = profileData.memberSince;
    }
    if (isNonEmptyString(profileData.avatarUrl)) {
      patch.avatarUrl = profileData.avatarUrl;
    }
    if (isNonEmptyString(profileData.publicHandle)) {
      patch.publicHandle = profileData.publicHandle;
    }
    if (typeof profileData.showLocationOnCard === 'boolean') {
      patch.showLocationOnCard = profileData.showLocationOnCard;
    }
    if (typeof profileData.showEmailOnCard === 'boolean') {
      patch.showEmailOnCard = profileData.showEmailOnCard;
    }
  }

  // Top-level columns override snapshot when non-empty / populated
  if (isNonEmptyString(row.full_name)) patch.fullName = row.full_name;
  if (isNonEmptyString(row.preferred_name)) patch.preferredName = row.preferred_name;
  if (isNonEmptyString(row.first_name)) patch.firstName = row.first_name;
  if (isNonEmptyString(row.last_name)) patch.lastName = row.last_name;
  if (isNonEmptyString(row.phone_country_code)) patch.phoneCountryCode = row.phone_country_code;
  if (isNonEmptyString(row.phone_number)) patch.phoneNumber = row.phone_number;
  if (!isNonEmptyString(patch.phoneNumber) && isNonEmptyString(row.whatsapp_number)) {
    const parts = row.whatsapp_number.trim().split(/\s+/);
    if (parts.length >= 2 && parts[0].startsWith('+')) {
      patch.phoneCountryCode = patch.phoneCountryCode || parts[0];
      patch.phoneNumber = parts.slice(1).join(' ');
    } else {
      patch.phoneNumber = row.whatsapp_number.trim();
    }
  }
  if (isNonEmptyString(row.linkedin_url)) patch.linkedinUrl = row.linkedin_url;

  const colSocials = normalizeSocialProfiles(row.social_profiles);
  if (Object.keys(colSocials).length > 0) {
    patch.socialProfiles = { ...(patch.socialProfiles || {}), ...colSocials };
  }

  const colExperiences = normalizeExperiences(row.experiences);
  if (colExperiences.length > 0) {
    patch.experiences = colExperiences;
  }

  const colEducations = normalizeEducations(row.educations);
  if (colEducations.length > 0) {
    patch.educations = colEducations;
  }

  if (isNonEmptyString(row.country)) patch.country = row.country;
  if (isNonEmptyString(row.country_code)) patch.countryCode = row.country_code;
  if (isNonEmptyString(row.city)) patch.city = row.city;
  if (isNonEmptyString(row.region)) patch.region = row.region;
  if (row.primary_location_confirmed === true) {
    patch.primaryLocationConfirmed = true;
  }
  if (isNonEmptyString(row.background)) patch.background = row.background;
  if (isNonEmptyString(row.role_type)) patch.roleType = row.role_type;
  if (isNonEmptyString(row.goals)) patch.goals = row.goals;

  const colGoalCats = asStringArray(row.goal_categories);
  if (colGoalCats.length > 0) patch.goalCategories = colGoalCats;

  const colOppTypes = asStringArray(row.opportunity_types);
  if (colOppTypes.length > 0) patch.opportunityTypes = colOppTypes;

  if (isNonEmptyString(row.notes)) patch.notes = row.notes;
  if (isNonEmptyString(row.cv_file_name)) patch.cvFileName = row.cv_file_name;
  if (row.accepted_privacy === true) patch.acceptedPrivacy = true;
  if (row.accepted_terms === true) patch.acceptedTerms = true;
  if (isNonEmptyString(row.accepted_policies_at)) {
    patch.acceptedPoliciesAt = row.accepted_policies_at;
  }
  if (isNonEmptyString(row.theme)) patch.theme = row.theme;
  if (row.extension_installed === true) patch.extensionInstalled = true;

  return patch;
}

export interface HistoricalUserActivity {
  opportunitiesCount?: number;
  sessionsCount?: number;
  voiceProfilesCount?: number;
  capturesCount?: number;
  threadsCount?: number;
  dismissedTipsCount?: number;
}

export interface ReconcileProfileParams {
  userId: string;
  dbRow: RawUserProfileDbRow | null;
  authMeta?: AuthUserMetadataShape | null;
  cachedRecord?: CachedOnboardingRecord | null;
  historicalActivity?: HistoricalUserActivity | null;
}

export interface ReconcileProfileResult {
  state: OnboardingState;
  hydrationStatus: 'loaded_completed' | 'loaded_incomplete' | 'needs_account_recovery';
  needsServerRecoveryBackfill: boolean;
  recoveryReasons: string[];
  hasPendingLocalRecoveryCandidate: boolean;
  pendingLocalCandidate: OnboardingState | null;
  pendingRecoveryIsAdditiveOnly: boolean;
  authoritativeUpdatedAt: string | null;
}

function parseTimestampMs(ts?: string | null): number {
  if (!ts) return 0;
  const parsed = Date.parse(ts);
  return Number.isFinite(parsed) ? parsed : 0;
}

function profileDataHasSubstantiveContent(rawPd: unknown): boolean {
  if (!rawPd || typeof rawPd !== 'object') return false;
  const pd = rawPd as Partial<ProfileDataJsonb>;
  if (
    isNonEmptyString(pd.customGoalNote) ||
    isNonEmptyString(pd.systemInstructions) ||
    (Array.isArray(pd.skills) && pd.skills.length > 0) ||
    isNonEmptyString(pd.cvUploadedAt) ||
    isNonEmptyString(pd.cvStoragePath) ||
    isNonEmptyString(pd.avatarUrl) ||
    isNonEmptyString(pd.publicHandle)
  ) {
    return true;
  }
  const snap = pd.richSnapshot;
  if (!snap || typeof snap !== 'object') return false;
  return Boolean(
    isNonEmptyString(snap.background) ||
      isNonEmptyString(snap.roleType) ||
      isNonEmptyString(snap.goals) ||
      isNonEmptyString(snap.notes) ||
      isNonEmptyString(snap.cvFileName) ||
      isNonEmptyString(snap.linkedinUrl) ||
      isNonEmptyString(snap.phoneNumber) ||
      isNonEmptyString(snap.city) ||
      isNonEmptyString(snap.country) ||
      (Array.isArray(snap.experiences) && snap.experiences.length > 0) ||
      (Array.isArray(snap.educations) && snap.educations.length > 0) ||
      (Array.isArray(snap.goalCategories) && snap.goalCategories.length > 0) ||
      (Array.isArray(snap.opportunityTypes) && snap.opportunityTypes.length > 0) ||
      (snap.socialProfiles && Object.keys(normalizeSocialProfiles(snap.socialProfiles)).length > 0) ||
      (snap.acceptedPrivacy && snap.acceptedTerms)
  );
}

function metaPatchHasSubstantiveContent(
  metaPatch: Partial<OnboardingProfile> | null | undefined
): boolean {
  if (!metaPatch) return false;
  return Boolean(
    isNonEmptyString(metaPatch.cvFileName) ||
      isNonEmptyString(metaPatch.background) ||
      isNonEmptyString(metaPatch.goals) ||
      isNonEmptyString(metaPatch.roleType) ||
      isNonEmptyString(metaPatch.notes) ||
      isNonEmptyString(metaPatch.phoneNumber) ||
      isNonEmptyString(metaPatch.linkedinUrl) ||
      isNonEmptyString(metaPatch.city) ||
      isNonEmptyString(metaPatch.country) ||
      (Array.isArray(metaPatch.skills) && metaPatch.skills.length > 0) ||
      (Array.isArray(metaPatch.experiences) && metaPatch.experiences.length > 0) ||
      (Array.isArray(metaPatch.educations) && metaPatch.educations.length > 0) ||
      (Array.isArray(metaPatch.goalCategories) && metaPatch.goalCategories.length > 0) ||
      (Array.isArray(metaPatch.opportunityTypes) && metaPatch.opportunityTypes.length > 0) ||
      (metaPatch.acceptedPrivacy && metaPatch.acceptedTerms)
  );
}

function dbRowHasRichProfile(row: RawUserProfileDbRow | null): boolean {
  if (!row) return false;
  return Boolean(
    isNonEmptyString(row.cv_file_name) ||
      (Array.isArray(row.experiences) && row.experiences.length > 0) ||
      (Array.isArray(row.educations) && row.educations.length > 0) ||
      profileDataHasSubstantiveContent(row.profile_data)
  );
}

/**
 * Evaluates reliable legacy/historical evidence beyond `handle_new_user()` defaults.
 * Explicitly ignores `full_name` / `preferred_name` alone because migration 014's
 * signup trigger copies OAuth display names on fresh signups.
 */
function evaluateLegacyEvidence(params: {
  dbRow: RawUserProfileDbRow | null;
  authMeta?: AuthUserMetadataShape | null;
  historicalActivity?: HistoricalUserActivity | null;
}): {
  establishesCompletion: boolean;
  hasAmbiguousReturningEvidence: boolean;
  reasons: string[];
} {
  const { dbRow, authMeta, historicalActivity } = params;
  const reasons: string[] = [];

  const metaPatch = authMeta?.clnch_profile || null;
  const hasMetaCompleted = Boolean(authMeta?.onboarding_completed);
  const hasMetaStepComplete = (authMeta?.onboarding_step ?? 0) >= 6;
  const hasMetaPolicies = Boolean(metaPatch?.acceptedPrivacy && metaPatch?.acceptedTerms);
  const hasMetaProfile = Boolean(
    metaPatch &&
      (isNonEmptyString(metaPatch.cvFileName) ||
        isNonEmptyString(metaPatch.background) ||
        isNonEmptyString(metaPatch.goals) ||
        isNonEmptyString(metaPatch.roleType) ||
        (Array.isArray(metaPatch.experiences) && metaPatch.experiences.length > 0) ||
        (Array.isArray(metaPatch.educations) && metaPatch.educations.length > 0))
  );

  const dbHasSubstantiveProfile = Boolean(
    dbRow &&
      (isNonEmptyString(dbRow.background) ||
        isNonEmptyString(dbRow.role_type) ||
        isNonEmptyString(dbRow.goals) ||
        (isNonEmptyString(dbRow.whatsapp_number) &&
          dbRow.whatsapp_number.replace(/\D/g, '').length >= 6) ||
        isNonEmptyString(dbRow.phone_number) ||
        isNonEmptyString(dbRow.linkedin_url) ||
        isNonEmptyString(dbRow.notes) ||
        isNonEmptyString(dbRow.cv_file_name) ||
        (Array.isArray(dbRow.opportunity_types) && dbRow.opportunity_types.length > 0) ||
        (Array.isArray(dbRow.goal_categories) && dbRow.goal_categories.length > 0) ||
        (Array.isArray(dbRow.experiences) && dbRow.experiences.length > 0) ||
        (Array.isArray(dbRow.educations) && dbRow.educations.length > 0) ||
        profileDataHasSubstantiveContent(dbRow.profile_data))
  );

  const dbHasPolicies = Boolean(dbRow?.accepted_privacy && dbRow?.accepted_terms);
  const dbHasSpotlight = Boolean(
    dbRow?.spotlight_tour_completed || (dbRow?.spotlight_tour_step ?? 0) > 0
  );

  const opps = historicalActivity?.opportunitiesCount ?? 0;
  const sessions = historicalActivity?.sessionsCount ?? 0;
  const voices = historicalActivity?.voiceProfilesCount ?? 0;
  const captures = historicalActivity?.capturesCount ?? 0;
  const threads = historicalActivity?.threadsCount ?? 0;
  const tips = historicalActivity?.dismissedTipsCount ?? 0;
  const hasWorkspaceRecords = opps + sessions + voices + captures + threads > 0;

  if (hasMetaCompleted) reasons.push('Legacy auth metadata marks onboarding completed');
  if (hasMetaPolicies) reasons.push('Accepted policy consent found in auth metadata');
  if (hasMetaProfile) reasons.push('Saved legacy profile fields found in auth metadata');
  if (dbHasSpotlight) reasons.push('Prior workspace tour progress recorded');
  if (dbHasPolicies) reasons.push('Accepted Privacy & Terms recorded on profile');
  if (dbHasSubstantiveProfile) reasons.push('Existing profile/CV details found in user_profiles');
  if (opps > 0) reasons.push('Saved opportunities found in account');
  if (sessions > 0) reasons.push('Saved application sessions found in account');
  if (voices > 0) reasons.push('Saved voice profile found in account');
  if (captures > 0 || threads > 0) reasons.push('Saved captures or research threads found in account');
  if (tips > 0) reasons.push('Prior workspace tip dismissals recorded');

  const establishesCompletion = Boolean(
    dbRow?.onboarding_completed ||
      hasMetaCompleted ||
      hasMetaStepComplete ||
      hasMetaPolicies ||
      dbHasSpotlight ||
      (dbHasPolicies && dbHasSubstantiveProfile) ||
      (hasWorkspaceRecords && (dbHasSubstantiveProfile || hasMetaProfile))
  );

  const onboardingStep = dbRow?.onboarding_step ?? authMeta?.onboarding_step ?? 0;
  const isCleanMidWizardDraft =
    !dbRow?.onboarding_completed &&
    onboardingStep >= 1 &&
    onboardingStep <= 5 &&
    !hasWorkspaceRecords &&
    !dbHasSpotlight &&
    !hasMetaCompleted &&
    !hasMetaPolicies;

  const hasAmbiguousReturningEvidence =
    !establishesCompletion &&
    !isCleanMidWizardDraft &&
    Boolean(hasWorkspaceRecords || tips > 0 || dbHasSubstantiveProfile || hasMetaProfile);

  return {
    establishesCompletion,
    hasAmbiguousReturningEvidence,
    reasons,
  };
}

/**
 * Deterministically reconciles database `user_profiles`, `auth.users.user_metadata`,
 * verified historical records, and optional browser cache.
 *
 * Rules:
 * - Database `user_profiles` is canonical.
 * - Missing localStorage cache NEVER causes a completed user to appear incomplete.
 * - Unverified localStorage cache NEVER marks a user completed when server-side evidence does not.
 * - Returning accounts missing `onboarding_completed` are evaluated against reliable server
 *   evidence (`user_profiles`, `auth.user_metadata`, `opportunities`, `application_sessions`,
 *   `voice_profiles`, `captures`, `threads`, `user_tips`) rather than being blindly treated
 *   as brand-new users.
 * - If completion cannot be established yet returning-account evidence exists, status becomes
 *   `needs_account_recovery` instead of silently starting fresh onboarding.
 * - Pending local changes never overwrite newer server fields.
 */
export function reconcileProfileSources(
  params: ReconcileProfileParams
): ReconcileProfileResult {
  const { userId, dbRow, authMeta, cachedRecord, historicalActivity } = params;
  const validCache =
    cachedRecord && cachedRecord.userId === userId ? cachedRecord : null;

  const dbCompleted = Boolean(dbRow?.onboarding_completed);

  const dbUpdatedMs = Math.max(
    parseTimestampMs(dbRow?.updated_at),
    parseTimestampMs(dbRow?.profile_data?.updatedAt)
  );
  const metaUpdatedMs = parseTimestampMs(authMeta?.profile_updated_at);
  const cacheUpdatedMs = parseTimestampMs(validCache?.localUpdatedAt);

  const oauthAvatar =
    isNonEmptyString(authMeta?.avatar_url)
      ? authMeta!.avatar_url
      : isNonEmptyString(authMeta?.picture)
        ? authMeta!.picture
        : '';

  const dbPatch = deserializeDbRowToProfilePatch(dbRow);
  const metaPatch = authMeta?.clnch_profile || null;

  let serverProfile = mergeProfile(DEFAULT_PROFILE);
  if (oauthAvatar) {
    serverProfile = mergeHydrationPatch(serverProfile, { avatarUrl: oauthAvatar });
  }
  if (metaPatch) {
    serverProfile = mergeHydrationPatch(serverProfile, metaPatch);
  }
  if (dbPatch) {
    serverProfile = mergeHydrationPatch(serverProfile, dbPatch);
  }

  const evidence = evaluateLegacyEvidence({
    dbRow,
    authMeta,
    historicalActivity,
  });

  const serverCompleted = dbCompleted || evidence.establishesCompletion;
  const serverStep =
    dbRow?.onboarding_step ??
    authMeta?.onboarding_step ??
    (serverCompleted ? 6 : 0);

  const serverState: OnboardingState = {
    completed: serverCompleted,
    step: Number.isFinite(serverStep) ? serverStep : 0,
    profile: serverProfile,
    spotlightCompleted: Boolean(dbRow?.spotlight_tour_completed),
    spotlightStep: dbRow?.spotlight_tour_step ?? 0,
  };

  const needsServerRecoveryBackfill = Boolean(
    (serverCompleted && !dbCompleted) ||
      (metaPatchHasSubstantiveContent(metaPatch) && !dbRowHasRichProfile(dbRow))
  );

  // Pending-sync local draft handling without overwriting newer server data
  const hasPendingCache =
    Boolean(validCache) &&
    (validCache!.syncStatus === 'pending_sync' || validCache!.syncStatus === 'sync_error');
  const latestServerMs = Math.max(dbUpdatedMs, metaUpdatedMs);
  const cacheIsStrictlyNewerThanServer = hasPendingCache && cacheUpdatedMs > latestServerMs;
  const serverIsNewerThanPendingCache =
    hasPendingCache && latestServerMs > 0 && cacheUpdatedMs <= latestServerMs;

  let pendingLocalCandidate: OnboardingState | null = null;
  let pendingRecoveryIsAdditiveOnly = false;

  if (validCache && cacheIsStrictlyNewerThanServer) {
    // Local failed save happened after the latest server timestamp
    pendingLocalCandidate = {
      completed: serverCompleted || Boolean(validCache.state.completed),
      step: Math.max(serverState.step, validCache.state.step || 0),
      profile: mergeHydrationPatch(serverProfile, validCache.state.profile),
      spotlightCompleted:
        serverState.spotlightCompleted || Boolean(validCache.state.spotlightCompleted),
      spotlightStep: Math.max(
        serverState.spotlightStep,
        validCache.state.spotlightStep || 0
      ),
    };
  } else if (validCache && serverIsNewerThanPendingCache) {
    // Server has newer updates: only preserve local fields where server is empty, never overwrite newer server data
    const additiveProfile = mergeHydrationPatch(validCache.state.profile, serverProfile);
    if (JSON.stringify(additiveProfile) !== JSON.stringify(serverProfile)) {
      pendingRecoveryIsAdditiveOnly = true;
      pendingLocalCandidate = {
        completed: serverCompleted,
        step: serverState.step,
        profile: additiveProfile,
        spotlightCompleted: serverState.spotlightCompleted,
        spotlightStep: serverState.spotlightStep,
      };
    }
  }

  let hydrationStatus: ReconcileProfileResult['hydrationStatus'] = 'loaded_incomplete';
  if (serverCompleted) {
    hydrationStatus = 'loaded_completed';
  } else if (evidence.hasAmbiguousReturningEvidence) {
    hydrationStatus = 'needs_account_recovery';
  }

  return {
    state: serverState,
    hydrationStatus,
    needsServerRecoveryBackfill,
    recoveryReasons: evidence.reasons,
    hasPendingLocalRecoveryCandidate: Boolean(pendingLocalCandidate),
    pendingLocalCandidate,
    pendingRecoveryIsAdditiveOnly,
    authoritativeUpdatedAt:
      dbUpdatedMs >= metaUpdatedMs
        ? dbRow?.updated_at || dbRow?.profile_data?.updatedAt || null
        : authMeta?.profile_updated_at || null,
  };
}

export const USER_PROFILE_COLUMN_MIGRATIONS: Record<string, string> = {
  // Migration 004
  id: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  user_id: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  full_name: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  preferred_name: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  background: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  role_type: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  goals: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  opportunity_types: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  theme: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  onboarding_completed: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  onboarding_step: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  extension_installed: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  spotlight_tour_completed: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  spotlight_tour_step: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  created_at: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  updated_at: '004 (20260627003312_004_user_profiles_and_onboarding.sql)',
  // Migration 005
  whatsapp_number: '005 (20260703185602_005_add_whatsapp_to_user_profiles.sql)',
  // Migration 013
  first_name: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  last_name: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  phone_country_code: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  phone_number: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  linkedin_url: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  social_profiles: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  experiences: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  educations: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  country: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  country_code: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  city: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  region: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  primary_location_confirmed: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  goal_categories: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  notes: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  cv_file_name: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  accepted_privacy: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  accepted_terms: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  accepted_policies_at: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
  profile_data: '013 (20261213000000_013_rich_onboarding_and_profile.sql)',
};

export interface ProfileSchemaDiagnosis {
  isSchemaMismatch: boolean;
  missingTable?: string;
  missingColumn?: string;
  suspectedMigration?: string;
  message: string;
}

export function diagnoseProfileSchemaError(error: {
  code?: string;
  message?: string;
} | null | undefined): ProfileSchemaDiagnosis {
  if (!error) {
    return {
      isSchemaMismatch: false,
      message: 'Unknown database error.',
    };
  }

  const code = String(error.code || '').toUpperCase();
  const rawMessage = String(error.message || '').trim();
  const lower = rawMessage.toLowerCase();

  // Extract PostgREST column error: Could not find the '<col>' column of '<table>' in the schema cache
  const pgrstColMatch = rawMessage.match(/Could not find the ['"]([a-zA-Z0-9_]+)['"] column of ['"]([a-zA-Z0-9_.]+)['"]/i);
  // Extract PostgreSQL column error: column "<col>" of relation "<table>" does not exist OR column <table>.<col> does not exist
  const pgColMatch =
    rawMessage.match(/column\s+["']([a-zA-Z0-9_]+)["']\s+of\s+relation\s+["']([a-zA-Z0-9_.]+)["']\s+does not exist/i) ||
    rawMessage.match(/column\s+[a-zA-Z0-9_]+\.([a-zA-Z0-9_]+)\s+does not exist/i) ||
    rawMessage.match(/column\s+["']([a-zA-Z0-9_]+)["']\s+does not exist/i);

  const missingColumn = pgrstColMatch?.[1] || pgColMatch?.[1];
  const tableMatch =
    rawMessage.match(/Could not find the table ['"]([a-zA-Z0-9_.]+)['"]/i) ||
    rawMessage.match(/relation\s+["']([a-zA-Z0-9_.]+)["']\s+does not exist/i);
  const missingTable = tableMatch?.[1] || pgrstColMatch?.[2] || pgColMatch?.[2];

  // Missing unique constraint for ON CONFLICT (user_id)
  if (code === '42P10' || lower.includes('no unique or exclusion constraint matching the on conflict')) {
    const suspectedMigration = '006 (20260703190834_006_fix_user_profiles_unique_user_id.sql)';
    return {
      isSchemaMismatch: true,
      missingTable: 'user_profiles',
      missingColumn: 'user_id (unique constraint)',
      suspectedMigration,
      message: `Database schema mismatch on user_profiles: unique constraint on user_id is missing (apply migration ${suspectedMigration}).`,
    };
  }

  const looksLikeSchemaError =
    Boolean(missingColumn) ||
    Boolean(missingTable) ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    code === '42703' ||
    code === '42P01' ||
    lower.includes('schema cache') ||
    (lower.includes('column') && lower.includes('does not exist'));

  if (!looksLikeSchemaError) {
    return {
      isSchemaMismatch: false,
      message: rawMessage || 'Database operation failed.',
    };
  }

  if (missingColumn) {
    const knownMigration = USER_PROFILE_COLUMN_MIGRATIONS[missingColumn];
    const migrationNote = knownMigration
      ? `apply migration ${knownMigration}`
      : 'verify target table schema and reload PostgREST schema cache';
    return {
      isSchemaMismatch: true,
      missingTable: missingTable || 'user_profiles',
      missingColumn,
      suspectedMigration: knownMigration,
      message: `Database schema mismatch on ${missingTable || 'user_profiles'}: column '${missingColumn}' is missing (${migrationNote}).`,
    };
  }

  if (missingTable) {
    const tableMigration =
      missingTable.includes('user_profiles') || missingTable.includes('user_tips')
        ? '004 (20260627003312_004_user_profiles_and_onboarding.sql)'
        : undefined;
    return {
      isSchemaMismatch: true,
      missingTable,
      suspectedMigration: tableMigration,
      message: tableMigration
        ? `Database table '${missingTable}' is missing (apply migration ${tableMigration}).`
        : `Database table '${missingTable}' is missing in Supabase.`,
    };
  }

  return {
    isSchemaMismatch: true,
    message: rawMessage || 'Database schema cache is out of sync with the application.',
  };
}
