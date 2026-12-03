import type { OnboardingProfile } from '../context/OnboardingContext';
import type { DiscoverItem, Opportunity, OpportunityCategory } from '../types';

const TYPE_TO_CATEGORY: Record<string, OpportunityCategory> = {
  fellowships: 'fellowship',
  fellowship: 'fellowship',
  scholarships: 'fellowship',
  scholarship: 'fellowship',
  grants: 'grant',
  grant: 'grant',
  jobs: 'job',
  job: 'job',
  accelerators: 'accelerator',
  accelerator: 'accelerator',
  conferences: 'conference',
  conference: 'conference',
  internships: 'internship',
  internship: 'internship',
  events: 'events',
  awards: 'grant',
};

function normalizeProfileTerms(profile: OnboardingProfile): string[] {
  const raw = [profile.goals, profile.roleType, profile.background]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const base = raw
    .split(/[^a-z0-9]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3);

  const extras: string[] = [];
  if (/(grad|master|phd|stud|scholar|fellow|tuition|academ)/.test(raw)) {
    extras.push('fellowship', 'research', 'bursary', 'scholars', 'education');
  }
  if (/(founder|startup|venture|build|seed|entrepreneur)/.test(raw)) {
    extras.push('accelerator', 'startup', 'founders', 'seed');
  }
  if (/(engineer|frontend|software|react|tech|ai|ml|developer)/.test(raw)) {
    extras.push('technology', 'ai', 'developer', 'react', 'frontend');
  }
  if (/(climate|energy|sustain|green)/.test(raw)) {
    extras.push('climate', 'sustainability', 'grant');
  }
  if (/(remote)/.test(raw)) {
    extras.push('remote');
  }

  return Array.from(new Set([...base, ...extras]));
}

export interface ProfileMatchResult {
  score: number;
  reasons: string[];
  hasProfileSignals: boolean;
}

export function matchDiscoverItemToProfile(
  item: DiscoverItem,
  profile: OnboardingProfile
): ProfileMatchResult {
  const selectedCategories = new Set(
    (profile.opportunityTypes || [])
      .map((t) => TYPE_TO_CATEGORY[t.toLowerCase().trim()])
      .filter((c): c is OpportunityCategory => Boolean(c))
  );
  const terms = normalizeProfileTerms(profile);
  const hasProfileSignals = selectedCategories.size > 0 || terms.length > 0;

  if (!hasProfileSignals) {
    return { score: 0, reasons: [], hasProfileSignals: false };
  }

  let score = 0;
  const reasons: string[] = [];

  if (selectedCategories.has(item.category)) {
    score += 4;
    const matchedLabel =
      profile.opportunityTypes.find(
        (t) => TYPE_TO_CATEGORY[t.toLowerCase().trim()] === item.category
      ) || item.category;
    reasons.push(`Matches ${matchedLabel}`);
  }

  const hay = [
    item.title,
    item.org,
    item.location,
    item.region || '',
    item.sector || '',
    ...(item.tags || []),
  ]
    .join(' ')
    .toLowerCase();

  const matchedTerms = terms.filter((term) => hay.includes(term));
  if (matchedTerms.length > 0) {
    score += Math.min(3, matchedTerms.length);
    reasons.push(profile.goals.trim() ? 'Aligns with your goals' : 'Aligns with your profile');
  }

  return {
    score,
    reasons: Array.from(new Set(reasons)),
    hasProfileSignals: true,
  };
}

export function getOpportunityFitCue(
  opp: Opportunity,
  profile: OnboardingProfile
): string | null {
  const selectedCategories = new Set(
    (profile.opportunityTypes || [])
      .map((t) => TYPE_TO_CATEGORY[t.toLowerCase().trim()])
      .filter((c): c is OpportunityCategory => Boolean(c))
  );

  if (opp.eligibility_regions && opp.eligibility_regions.length > 0) {
    return `Eligibility: ${opp.eligibility_regions.slice(0, 2).join(', ')}`;
  }

  if (selectedCategories.has(opp.category)) {
    return 'Matches saved interests';
  }

  const terms = normalizeProfileTerms(profile);
  if (terms.length > 0) {
    const hay = `${opp.title} ${opp.org} ${opp.description || ''} ${opp.location || ''}`.toLowerCase();
    if (terms.some((t) => hay.includes(t))) {
      return 'Aligns with your goals';
    }
  }

  return null;
}
