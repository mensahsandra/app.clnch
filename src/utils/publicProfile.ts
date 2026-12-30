export interface PublicClnchProfile {
  handle: string;
  fullName: string;
  headline: string;
  organization: string;
  avatarUrl: string;
  memberSince: string;
  location?: string;
  verifiedEmail?: string;
  linkedinUrl?: string;
  socialProfiles?: Record<string, string | undefined>;
  experiences?: Array<{
    id: string;
    title: string;
    organization: string;
    startDate: string;
    endDate: string;
  }>;
  educations?: Array<{
    id: string;
    degree: string;
    institution: string;
    startDate: string;
    endDate: string;
  }>;
}

const PUBLIC_PROFILE_CACHE_PREFIX = 'clnch_public_profile_v1_';

export function sanitizePublicHandle(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

export function resolvePublicHandle(
  explicitHandle?: string,
  fullName?: string,
  emailFallback?: string
): string {
  const fromExplicit = explicitHandle ? sanitizePublicHandle(explicitHandle) : '';
  if (fromExplicit) return fromExplicit;

  const fromName = fullName ? sanitizePublicHandle(fullName) : '';
  if (fromName) return fromName;

  const localPart = emailFallback ? emailFallback.split('@')[0] : '';
  const fromEmail = localPart ? sanitizePublicHandle(localPart) : '';
  return fromEmail || 'member';
}

export function buildPublicProfileUrls(handle: string): {
  path: string;
  displayUrl: string;
  qrUrl: string;
} {
  const safeHandle = sanitizePublicHandle(handle) || 'member';
  const path = `/u/${safeHandle}`;
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://app.clnch.tech';
  return {
    path,
    displayUrl: `clnch.tech${path}`,
    qrUrl: `${origin}${path}`,
  };
}

export function savePublicProfileSnapshot(snapshot: PublicClnchProfile): void {
  if (typeof window === 'undefined' || !snapshot.handle) return;
  try {
    localStorage.setItem(
      `${PUBLIC_PROFILE_CACHE_PREFIX}${snapshot.handle}`,
      JSON.stringify(snapshot)
    );
  } catch {
    /* ignore storage quota issues */
  }
}

export function loadPublicProfileSnapshot(handle: string): PublicClnchProfile | null {
  if (typeof window === 'undefined' || !handle) return null;
  try {
    const raw = localStorage.getItem(
      `${PUBLIC_PROFILE_CACHE_PREFIX}${sanitizePublicHandle(handle)}`
    );
    return raw ? (JSON.parse(raw) as PublicClnchProfile) : null;
  } catch {
    return null;
  }
}
