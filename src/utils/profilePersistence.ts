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
  const fullPhone = [profile.phoneCountryCode, profile.phoneNumber]
    .filter((v) => Boolean(v && v.trim()))
    .join(' ')
    .trim();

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

export interface ReconcileProfileParams {
  userId: string;
  dbRow: RawUserProfileDbRow | null;
  authMeta?: AuthUserMetadataShape | null;
  cachedRecord?: CachedOnboardingRecord | null;
}

export interface ReconcileProfileResult {
  state: OnboardingState;
  hydrationStatus: 'loaded_completed' | 'loaded_incomplete';
  needsServerRecoveryBackfill: boolean;
  hasPendingLocalRecoveryCandidate: boolean;
  pendingLocalCandidate: OnboardingState | null;
  authoritativeUpdatedAt: string | null;
}

function parseTimestampMs(ts?: string | null): number {
  if (!ts) return 0;
  const parsed = Date.parse(ts);
  return Number.isFinite(parsed) ? parsed : 0;
}

function dbRowHasRichProfile(row: RawUserProfileDbRow | null): boolean {
  if (!row) return false;
  return Boolean(
    isNonEmptyString(row.cv_file_name) ||
      (Array.isArray(row.experiences) && row.experiences.length > 0) ||
      (Array.isArray(row.educations) && row.educations.length > 0) ||
      (row.profile_data &&
        typeof row.profile_data === 'object' &&
        Object.keys(row.profile_data).length > 0)
  );
}

/**
 * Deterministically reconciles database `user_profiles`, `auth.users.user_metadata`,
 * and optional browser cache.
 *
 * Rules:
 * - Database `user_profiles` is canonical.
 * - Missing localStorage cache NEVER causes a completed user to appear incomplete.
 * - Unverified localStorage cache NEVER marks a user completed when server-side evidence says incomplete.
 * - Legacy accounts with `user_metadata.onboarding_completed = true` and `clnch_profile`
 *   (from before migration 013 or partial writes) are safely recovered as completed and flagged
 *   for non-destructive backfill into `user_profiles`.
 * - Newer unsynchronized local cache (`syncStatus === 'pending_sync'`) is surfaced as a recovery
 *   candidate without silently overwriting a newer server row.
 */
export function reconcileProfileSources(
  params: ReconcileProfileParams
): ReconcileProfileResult {
  const { userId, dbRow, authMeta, cachedRecord } = params;
  const validCache =
    cachedRecord && cachedRecord.userId === userId ? cachedRecord : null;

  const dbCompleted = Boolean(dbRow?.onboarding_completed);
  const metaCompleted = Boolean(authMeta?.onboarding_completed);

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

  // Assemble server-verified profile:
  // Start from DEFAULT_PROFILE -> oauthAvatar -> authMeta.clnch_profile -> DB row (DB takes precedence over metadata).
  // Wait: if DB row is sparse (pre-013 legacy row missing rich fields) while authMeta has rich fields,
  // mergeHydrationPatch preserves authMeta rich fields without letting empty DB columns wipe them!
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

  // Only treat cache as a pending recovery candidate when cache was explicitly marked
  // pending_sync / sync_error AND is strictly newer than the server timestamp.
  const cacheIsPendingAndNewer =
    Boolean(validCache) &&
    (validCache!.syncStatus === 'pending_sync' || validCache!.syncStatus === 'sync_error') &&
    cacheUpdatedMs > Math.max(dbUpdatedMs, metaUpdatedMs);

  const serverCompleted = dbCompleted || metaCompleted;
  const serverStep =
    dbRow?.onboarding_step ??
    authMeta?.onboarding_step ??
    0;

  const serverState: OnboardingState = {
    completed: serverCompleted,
    step: Number.isFinite(serverStep) ? serverStep : 0,
    profile: serverProfile,
    spotlightCompleted: Boolean(dbRow?.spotlight_tour_completed),
    spotlightStep: dbRow?.spotlight_tour_step ?? 0,
  };

  // Detect whether legacy recovery backfill into user_profiles is needed
  const needsServerRecoveryBackfill = Boolean(
    (metaCompleted && !dbCompleted) ||
      (metaPatch &&
        Object.keys(metaPatch).length > 0 &&
        !dbRowHasRichProfile(dbRow))
  );

  // If DB is incomplete and cache has newer unsynchronized edits (NOT falsely forcing completion
  // if server has zero record, though preserving profile draft edits):
  const pendingLocalCandidate: OnboardingState | null =
    cacheIsPendingAndNewer && validCache
      ? {
          completed: serverCompleted || Boolean(validCache.state.completed),
          step: Math.max(serverState.step, validCache.state.step || 0),
          profile: mergeHydrationPatch(serverProfile, validCache.state.profile),
          spotlightCompleted:
            serverState.spotlightCompleted || Boolean(validCache.state.spotlightCompleted),
          spotlightStep: Math.max(
            serverState.spotlightStep,
            validCache.state.spotlightStep || 0
          ),
        }
      : null;

  // CRITICAL: Never mark an existing session completed purely from an unverified/stale cache!
  // Server-side evidence (dbRow.onboarding_completed OR authMeta.onboarding_completed) must confirm completion.
  const finalCompleted = serverCompleted;

  return {
    state: serverState,
    hydrationStatus: finalCompleted ? 'loaded_completed' : 'loaded_incomplete',
    needsServerRecoveryBackfill,
    hasPendingLocalRecoveryCandidate: Boolean(pendingLocalCandidate),
    pendingLocalCandidate,
    authoritativeUpdatedAt:
      dbUpdatedMs >= metaUpdatedMs
        ? dbRow?.updated_at || dbRow?.profile_data?.updatedAt || null
        : authMeta?.profile_updated_at || null,
  };
}

export function isSchemaMissingMigration013Error(error: {
  code?: string;
  message?: string;
} | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code || '').toUpperCase();
  const msg = String(error.message || '').toLowerCase();
  return (
    code === 'PGRST204' ||
    code === '42703' ||
    msg.includes('profile_data') ||
    msg.includes('schema cache') ||
    (msg.includes('column') && msg.includes('does not exist'))
  );
}
