import {
  archiveGoalEntry,
  getArchivedGoals,
  getGoalCustomizations,
  restoreArchivedGoal,
  saveGoalCustomization,
  type GoalCustomization,
  type GoalIconKind,
  type GoalTone,
} from '../utils/goalArchive';
import type { OnboardingProfile } from '../context/OnboardingContext';
import type { ApplicationSession, Opportunity } from '../types';

export type GoalDomain = 'career' | 'academic' | 'funding' | 'research' | 'events' | 'other';

export interface StoredGoal {
  id: string;
  title: string;
  domain: GoalDomain;
  subtitle: string;
  iconKind: GoalIconKind;
  tone: GoalTone;
  createdAt: string;
  source: 'user' | 'onboarding' | 'ai_suggested_accepted';
}

export type GoalLinkedItemType = 'opportunity' | 'session' | 'capture';

export interface GoalItemLink {
  id: string;
  goalId: string;
  itemType: GoalLinkedItemType;
  itemId: string;
  title?: string;
  linkedBy: 'user' | 'auto_matched' | 'suggestion_accepted';
  createdAt: string;
}

export interface ContentClassificationInput {
  title?: string | null;
  org?: string | null;
  category?: string | null;
  description?: string | null;
  url?: string | null;
  whyNote?: string | null;
  requirements?: string[] | null;
  awardValue?: string | null;
}

export interface ContentClassification {
  domain: GoalDomain;
  label: string;
  confidence: 'high' | 'medium' | 'low';
  reasons: string[];
  suggestedGoalTitle: string;
  suggestedGoalSubtitle: string;
  suggestedIcon: GoalIconKind;
  suggestedTone: GoalTone;
}

const EXPLICIT_GOALS_PREFIX = 'clnch_explicit_goals_v1_';
const GOAL_LINKS_PREFIX = 'clnch_goal_item_links_v1_';
const UNLINKED_ITEMS_PREFIX = 'clnch_goal_unlinked_items_v1_';
const DISMISSED_RECS_PREFIX = 'clnch_dismissed_goal_recs_v1_';
const GOALS_SEED_SIGNATURE_PREFIX = 'clnch_goals_seed_sig_v1_';

export const GOALS_UPDATED_EVENT = 'clnch-explicit-goals-updated';
export const GOAL_LINKS_UPDATED_EVENT = 'clnch-goal-links-updated';

function scopeKey(userId?: string | null): string {
  return userId && userId.trim() ? userId.trim() : 'guest';
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson<T>(key: string, value: T, eventName?: string): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
    if (eventName) {
      window.dispatchEvent(new CustomEvent(eventName));
    }
  } catch {
    /* ignore storage quota errors */
  }
}

export function inferGoalDomain(title: string, subtitle = ''): GoalDomain {
  const text = `${title} ${subtitle}`.toLowerCase();
  if (
    /\b(academic|education|educational|school|university|graduate|grad|masters?|msc|mba|phd|doctorate|scholarship|scholarships|erasmus|admissions?|study|studies|coursework|tuition)\b/.test(
      text
    )
  ) {
    return 'academic';
  }
  if (
    /\b(grant|grants|funding|fund|seed|microgrant|bursary|stipend|sponsor|venture|accelerator|fellowship|fellowships)\b/.test(
      text
    ) &&
    !/\b(career|job|jobs|hiring|work|intern|internship|employment)\b/.test(text)
  ) {
    return 'funding';
  }
  if (
    /\b(career|job|jobs|work|role|roles|hiring|intern|internship|internships|employment|freelance|contract|resume|cv|interview)\b/.test(
      text
    )
  ) {
    return 'career';
  }
  if (/\b(research|paper|papers|lab|thesis|publication|journal)\b/.test(text)) {
    return 'research';
  }
  if (/\b(event|events|conference|conferences|summit|meetup|speaking|workshop|hackathon)\b/.test(text)) {
    return 'events';
  }
  return 'other';
}

export function inferGoalIconForDomain(domain: GoalDomain, title = ''): GoalIconKind {
  const lower = title.toLowerCase();
  if (domain === 'academic') return 'grad';
  if (domain === 'career') return 'briefcase';
  if (domain === 'funding' || domain === 'research') return 'layers';
  if (domain === 'events') return 'compass';
  if (/(follow|email|reply|reach|contact|mentor)/.test(lower)) return 'mail';
  if (/(read|book|literature)/.test(lower)) return 'book';
  if (/(write|draft|essay|statement)/.test(lower)) return 'pen';
  return 'target';
}

export function inferGoalToneForDomain(domain: GoalDomain, title = ''): GoalTone {
  switch (domain) {
    case 'academic':
      return 'green';
    case 'career':
      return 'orange';
    case 'funding':
      return 'teal';
    case 'events':
      return 'blue';
    case 'research':
      return 'purple';
    default: {
      const lower = title.toLowerCase();
      if (/(follow|mentor|reply|email)/.test(lower)) return 'purple';
      return 'orange';
    }
  }
}

export function getDomainDefaults(domain: GoalDomain): {
  label: string;
  suggestedGoalTitle: string;
  suggestedGoalSubtitle: string;
  suggestedIcon: GoalIconKind;
  suggestedTone: GoalTone;
} {
  switch (domain) {
    case 'academic':
      return {
        label: 'Academic & Education',
        suggestedGoalTitle: 'Academic & Graduate Studies',
        suggestedGoalSubtitle: 'Master programmes, scholarships & admissions',
        suggestedIcon: 'grad',
        suggestedTone: 'green',
      };
    case 'funding':
      return {
        label: 'Funding & Grants',
        suggestedGoalTitle: 'Funding & Grants',
        suggestedGoalSubtitle: 'Grants, bursaries & non-dilutive support',
        suggestedIcon: 'layers',
        suggestedTone: 'teal',
      };
    case 'career':
      return {
        label: 'Career Search',
        suggestedGoalTitle: 'Career Search',
        suggestedGoalSubtitle: 'Roles, internships & career opportunities',
        suggestedIcon: 'briefcase',
        suggestedTone: 'orange',
      };
    case 'research':
      return {
        label: 'Research & Projects',
        suggestedGoalTitle: 'Project Research',
        suggestedGoalSubtitle: 'Papers, labs & research directions',
        suggestedIcon: 'layers',
        suggestedTone: 'purple',
      };
    case 'events':
      return {
        label: 'Events & Conferences',
        suggestedGoalTitle: 'Events & Speaking',
        suggestedGoalSubtitle: 'Conferences, summits & peer gatherings',
        suggestedIcon: 'compass',
        suggestedTone: 'blue',
      };
    default:
      return {
        label: 'General Focus',
        suggestedGoalTitle: 'Focused Exploration',
        suggestedGoalSubtitle: 'Curated links, notes & next steps',
        suggestedIcon: 'target',
        suggestedTone: 'orange',
      };
  }
}

/**
 * Classifies an opportunity, URL, or capture into a concrete domain without loose traps
 * like matching the word "apply" or "programme" as Career Search.
 */
export function classifyContentDomain(input: ContentClassificationInput): ContentClassification {
  const title = (input.title || '').trim();
  const org = (input.org || '').trim();
  const category = (input.category || '').trim().toLowerCase();
  const description = (input.description || '').trim();
  const url = (input.url || '').trim();
  const whyNote = (input.whyNote || '').trim();
  const reqText = Array.isArray(input.requirements) ? input.requirements.join(' ') : '';

  const text = `${title} ${org} ${description} ${url} ${whyNote} ${reqText}`.toLowerCase();

  const scores: Record<Exclude<GoalDomain, 'other'>, number> = {
    academic: 0,
    funding: 0,
    career: 0,
    research: 0,
    events: 0,
  };
  const reasons: Record<Exclude<GoalDomain, 'other'>, string[]> = {
    academic: [],
    funding: [],
    career: [],
    research: [],
    events: [],
  };

  const add = (domain: Exclude<GoalDomain, 'other'>, pts: number, reason: string) => {
    scores[domain] += pts;
    if (!reasons[domain].includes(reason)) reasons[domain].push(reason);
  };

  // Explicit category hints from extraction
  if (category === 'scholarship' || category === 'university_programme') {
    add('academic', 5, `Categorized as ${category.replace('_', ' ')}`);
  } else if (category === 'grant' || category === 'award') {
    add('funding', 5, `Categorized as ${category}`);
  } else if (category === 'job' || category === 'internship') {
    add('career', 5, `Categorized as ${category}`);
  } else if (category === 'conference' || category === 'event' || category === 'events') {
    add('events', 5, `Categorized as ${category}`);
  } else if (category === 'research_paper' || category === 'research_opportunity') {
    add('research', 4, `Categorized as ${category.replace('_', ' ')}`);
  }

  // Academic / Education signals (universities, Erasmus, EIT Master School, degrees, scholarships)
  const academicStrong: Array<[RegExp, string]> = [
    [/\b(erasmus|erasmus mundus|codas|eit urban mobility|eit digital|eit climate|masterschool)\b/, 'Academic consortium or master school'],
    [/\b(university|universities|faculty|admissions?|tuition|campus|semester|coursework|syllabus|enrol+ment)\b/, 'University & admissions context'],
    [/\b(master'?s|msc|m\.sc\.|mba|phd|doctorate|doctoral|bachelor|undergraduate|postgraduate|graduate school|double degree|joint degree)\b/, 'Degree programme'],
    [/\b(scholarships?|study abroad|chevening|fulbright|daad|commonwealth scholarship|academic fellowship)\b/, 'Academic scholarship'],
    [/(\.edu\b|\.ac\.[a-z]{2}\b|masterschool\.|studyportals|bachelorsportal|mastersportal)/, 'Academic institution domain'],
  ];
  for (const [re, reason] of academicStrong) {
    if (re.test(text)) add('academic', 4, reason);
  }
  if (/\b(consortium|academic|degree|graduate|student|curriculum|thesis)\b/.test(text)) {
    add('academic', 2, 'Academic terminology');
  }

  // Funding / Grants signals (standalone grants, bursaries, microgrants, seed funds, Ben Abrahams)
  const fundingStrong: Array<[RegExp, string]> = [
    [/\b(ben abrahams|emergent ventures|thiel fellowship|1517 fund|awesome foundation|mercatus)\b/, 'Grant or funding initiative'],
    [/\b(micro-?grants?|seed fund|research grant|travel grant|innovation grant|catalyst fund|non-dilutive|bursary|stipend)\b/, 'Grant or stipend funding'],
    [/\b(grants?|funding call|grantmaking|philanthrop|funder|endowment|prize money)\b/, 'Grant & funding focus'],
  ];
  for (const [re, reason] of fundingStrong) {
    if (re.test(text)) add('funding', 4, reason);
  }
  if (input.awardValue && input.awardValue.trim()) {
    add('funding', 2, 'Includes financial award or grant value');
  }
  if (category === 'fellowship' && scores.academic === 0 && scores.career === 0) {
    add('funding', 2, 'Fellowship support');
  }

  // Career / Employment signals (strictly job/hiring/internship terms, never generic "apply")
  const careerStrong: Array<[RegExp, string]> = [
    [/\b(job opening|job description|careers? page|we are hiring|now hiring|join our team|full[- ]time|part[- ]time|vacancy|vacancies)\b/, 'Active job opening'],
    [/\b(internships?|traineeships?|apprenticeships?|graduate role|entry[- ]level role|mid[- ]level|senior role)\b/, 'Career placement or role'],
    [/\b(salary|compensation|benefits package|equity|workplace|remote role|hybrid role|cover letter|resume|cv required)\b/, 'Employment terms'],
    [/(greenhouse\.io|lever\.co|workable\.com|ashbyhq\.com|linkedin\.com\/jobs|indeed\.com|glassdoor\.com|wellfound\.com)/, 'Job board or ATS URL'],
  ];
  for (const [re, reason] of careerStrong) {
    if (re.test(text)) add('career', 4, reason);
  }
  if (/\b(engineer|developer|designer|product manager|analyst|coordinator|specialist|recruiter|consultant|manager)\b/.test(`${title} ${whyNote}`.toLowerCase())) {
    add('career', 2, 'Professional role title');
  }

  // Research signals
  if (/\b(arxiv|preprint|call for papers|peer[- ]reviewed|research lab|principal investigator|postdoc|postdoctoral|research assistant)\b/.test(text)) {
    add('research', 4, 'Research & publication context');
  }

  // Events signals
  if (/\b(conference|symposium|summit|hackathon|meetup|workshop|webinar|speaker call|cfp|register to attend)\b/.test(text)) {
    add('events', 4, 'Event or conference');
  }

  // Resolve winner cleanly: if academic & funding both match (e.g., Erasmus scholarship with tuition stipend),
  // academic takes precedence when university/degree/consortium signals are present.
  let bestDomain: GoalDomain = 'other';
  let bestScore = 0;
  const ordered: Array<Exclude<GoalDomain, 'other'>> = [
    'academic',
    'career',
    'funding',
    'research',
    'events',
  ];

  for (const dom of ordered) {
    if (scores[dom] > bestScore) {
      bestScore = scores[dom];
      bestDomain = dom;
    }
  }

  // Tie-breaker: academic beats funding when degree/university/erasmus/consortium is present
  if (scores.academic > 0 && scores.academic === scores.funding) {
    bestDomain = 'academic';
  }

  const defaults = getDomainDefaults(bestDomain);
  const confidence: ContentClassification['confidence'] =
    bestScore >= 5 ? 'high' : bestScore >= 2 ? 'medium' : 'low';

  return {
    domain: bestDomain,
    label: defaults.label,
    confidence,
    reasons: bestDomain === 'other' ? [] : reasons[bestDomain],
    suggestedGoalTitle: defaults.suggestedGoalTitle,
    suggestedGoalSubtitle: defaults.suggestedGoalSubtitle,
    suggestedIcon: defaults.suggestedIcon,
    suggestedTone: defaults.suggestedTone,
  };
}

function mapTrackTokenToGoalSeed(token: string): Omit<StoredGoal, 'createdAt' | 'source'> | null {
  const clean = token.trim();
  if (!clean) return null;
  const lower = clean.toLowerCase();

  if (lower === 'career' || lower === 'career & work' || lower === 'career search') {
    return {
      id: 'goal-track-career',
      title: 'Career Search',
      domain: 'career',
      subtitle: 'Roles, internships & career opportunities',
      iconKind: 'briefcase',
      tone: 'orange',
    };
  }
  if (
    lower === 'school' ||
    lower === 'school & academic' ||
    lower === 'academic' ||
    lower === 'education' ||
    lower === 'graduate studies'
  ) {
    return {
      id: 'goal-track-academic',
      title: 'Academic & Graduate Studies',
      domain: 'academic',
      subtitle: 'Master programmes, scholarships & admissions',
      iconKind: 'grad',
      tone: 'green',
    };
  }
  if (
    lower === 'ventures' ||
    lower === 'ventures & funding' ||
    lower === 'funding' ||
    lower === 'grants' ||
    lower === 'funding & grants'
  ) {
    return {
      id: 'goal-track-funding',
      title: 'Funding & Grants',
      domain: 'funding',
      subtitle: 'Grants, accelerators & funding leads',
      iconKind: 'layers',
      tone: 'teal',
    };
  }
  if (lower === 'events' || lower === 'events & speaking' || lower === 'conferences') {
    return {
      id: 'goal-track-events',
      title: 'Events & Speaking',
      domain: 'events',
      subtitle: 'Conferences, summits & peer gatherings',
      iconKind: 'compass',
      tone: 'blue',
    };
  }
  if (lower === 'other' || lower === 'other goals') {
    return null;
  }

  const domain = inferGoalDomain(clean);
  const slug = clean
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32);

  return {
    id: `goal-custom-${slug || 'item'}`,
    title: clean,
    domain,
    subtitle: getDomainDefaults(domain).suggestedGoalSubtitle,
    iconKind: inferGoalIconForDomain(domain, clean),
    tone: inferGoalToneForDomain(domain, clean),
  };
}

function parseProfileGoalSeeds(
  profile?: Partial<OnboardingProfile> | null
): Array<Omit<StoredGoal, 'createdAt' | 'source'>> {
  if (!profile) return [];

  const seeds: Array<Omit<StoredGoal, 'createdAt' | 'source'>> = [];
  const seenIds = new Set<string>();
  const addSeed = (seed: Omit<StoredGoal, 'createdAt' | 'source'> | null) => {
    if (!seed) return;
    if (seenIds.has(seed.id)) return;
    seenIds.add(seed.id);
    seeds.push(seed);
  };

  // 1. Explicit goalCategories from onboarding/profile take precedence as distinct goals
  if (Array.isArray(profile.goalCategories) && profile.goalCategories.length > 0) {
    for (const cat of profile.goalCategories) {
      addSeed(mapTrackTokenToGoalSeed(cat));
    }
  }

  // 2. Parse profile.goals cleanly (handling both synthesized "Focus: A, B · Opportunities: C" and newline lists)
  const rawGoals = (profile.goals || '').trim();
  if (rawGoals) {
    const hasSynthesizedFormat = /^focus:\s*/i.test(rawGoals) || rawGoals.includes('Opportunities:');
    if (hasSynthesizedFormat) {
      const focusMatch = rawGoals.match(/Focus:\s*([^·\n]+)/i);
      if (focusMatch?.[1]) {
        const focusItems = focusMatch[1]
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        for (const item of focusItems) {
          addSeed(mapTrackTokenToGoalSeed(item));
        }
      }
      // Preserve trailing custom note if user had 'other' or a custom note beyond Focus / Opportunities
      const segments = rawGoals.split('·').map((s) => s.trim());
      for (const seg of segments) {
        if (!seg || /^focus:/i.test(seg) || /^opportunities:/i.test(seg)) continue;
        addSeed(mapTrackTokenToGoalSeed(seg));
      }
    } else {
      const lines = rawGoals
        .split(/\r?\n|;/)
        .map((line) => line.replace(/^[-•*\d.)\s]+/, '').trim())
        .filter(Boolean)
        .slice(0, 8);
      lines.forEach((line, idx) => {
        const mapped = mapTrackTokenToGoalSeed(line);
        if (mapped) {
          // Check if user previously had customization stored under legacy `goal-${idx}`
          addSeed({
            ...mapped,
            id: mapped.id || `goal-${idx}`,
          });
        }
      });
    }
  }

  return seeds;
}

export function getStoredGoals(userId?: string | null): StoredGoal[] {
  const key = `${EXPLICIT_GOALS_PREFIX}${scopeKey(userId)}`;
  const raw = readJson<StoredGoal[]>(key, []);
  return Array.isArray(raw) ? raw : [];
}

function saveStoredGoals(userId: string | null | undefined, goals: StoredGoal[]): void {
  const key = `${EXPLICIT_GOALS_PREFIX}${scopeKey(userId)}`;
  writeJson(key, goals, GOALS_UPDATED_EVENT);
  if (userId) {
    void import('./workspacePersistence').then(({ persistGoals }) => persistGoals(userId, goals));
  }
}

/**
 * Ensures explicit stored goals reflect user-declared onboarding/profile goals without ever
 * creating phantom goals from opportunity categories or re-creating archived goals.
 */
export function syncStoredGoalsWithProfile(
  userId?: string | null,
  profile?: Partial<OnboardingProfile> | null
): StoredGoal[] {
  const existing = getStoredGoals(userId);
  const sigKey = `${GOALS_SEED_SIGNATURE_PREFIX}${scopeKey(userId)}`;
  const profileSig = JSON.stringify({
    goals: (profile?.goals || '').trim(),
    cats: Array.isArray(profile?.goalCategories) ? [...profile.goalCategories].sort() : [],
  });
  const lastSig = (() => {
    try {
      return window.localStorage.getItem(sigKey) || '';
    } catch {
      return '';
    }
  })();

  if (existing.length > 0 && lastSig === profileSig) {
    return existing;
  }

  const seeds = parseProfileGoalSeeds(profile);
  const archived = getArchivedGoals(userId);
  const archivedIds = new Set(archived.map((g) => g.id));
  const archivedTitles = new Set(archived.map((g) => g.title.toLowerCase()));
  const customs = getGoalCustomizations(userId);

  if (seeds.length === 0) {
    try {
      window.localStorage.setItem(sigKey, profileSig);
    } catch {
      /* ignore */
    }
    return existing;
  }

  const now = new Date().toISOString();
  const merged = [...existing];

  seeds.forEach((seed, idx) => {
    // Check legacy `goal-${idx}` customization migration
    const legacyCustom: GoalCustomization | undefined = customs[`goal-${idx}`];
    const seedTitle = legacyCustom?.title || seed.title;
    const isArchived =
      archivedIds.has(seed.id) ||
      archivedIds.has(`goal-${idx}`) ||
      archivedTitles.has(seedTitle.toLowerCase());
    if (isArchived) return;

    const alreadyPresent = merged.some(
      (g) => g.id === seed.id || g.title.toLowerCase() === seedTitle.toLowerCase()
    );
    if (!alreadyPresent) {
      const nextDomain = inferGoalDomain(seedTitle, legacyCustom?.subtitle || seed.subtitle);
      merged.push({
        id: seed.id,
        title: seedTitle,
        domain: nextDomain !== 'other' ? nextDomain : seed.domain,
        subtitle: legacyCustom?.subtitle || seed.subtitle,
        iconKind: legacyCustom?.iconKind || seed.iconKind,
        tone: legacyCustom?.tone || seed.tone,
        createdAt: now,
        source: 'onboarding',
      });
    }
  });

  if (merged.length !== existing.length) {
    saveStoredGoals(userId, merged);
  }
  try {
    window.localStorage.setItem(sigKey, profileSig);
  } catch {
    /* ignore */
  }
  return merged;
}

export function getActiveStoredGoals(
  userId?: string | null,
  profile?: Partial<OnboardingProfile> | null
): StoredGoal[] {
  const synced = profile ? syncStoredGoalsWithProfile(userId, profile) : getStoredGoals(userId);
  const customs = getGoalCustomizations(userId);
  const archived = getArchivedGoals(userId);
  const archivedIds = new Set(archived.map((g) => g.id));
  const archivedTitles = new Set(archived.map((g) => g.title.toLowerCase()));

  return synced
    .map((g) => {
      const c = customs[g.id];
      const nextTitle = c?.title || g.title;
      const nextSubtitle = c?.subtitle || g.subtitle;
      const inferred = inferGoalDomain(nextTitle, nextSubtitle);
      return {
        ...g,
        title: nextTitle,
        subtitle: nextSubtitle,
        iconKind: c?.iconKind || g.iconKind,
        tone: c?.tone || g.tone,
        domain: g.domain !== 'other' ? g.domain : inferred,
      };
    })
    .filter((g) => !archivedIds.has(g.id) && !archivedTitles.has(g.title.toLowerCase()));
}

export function createStoredGoal(
  userId: string | null | undefined,
  input: {
    title: string;
    subtitle?: string;
    domain?: GoalDomain;
    iconKind?: GoalIconKind;
    tone?: GoalTone;
    source?: StoredGoal['source'];
  }
): StoredGoal {
  const cleanTitle = input.title.trim();
  const existing = getStoredGoals(userId);

  // If a goal with this exact title already exists (even if archived), restore and reuse it cleanly
  const match = existing.find((g) => g.title.toLowerCase() === cleanTitle.toLowerCase());
  if (match) {
    const archived = getArchivedGoals(userId);
    if (archived.some((a) => a.id === match.id || a.title.toLowerCase() === cleanTitle.toLowerCase())) {
      restoreArchivedGoal(userId || undefined, match.id);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(GOALS_UPDATED_EVENT));
    }
    return match;
  }

  const domain = input.domain || inferGoalDomain(cleanTitle, input.subtitle || '');
  const defaults = getDomainDefaults(domain);
  const slug = cleanTitle
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28);
  const id = `goal-${slug || 'focus'}-${Date.now().toString(36)}`;

  const created: StoredGoal = {
    id,
    title: cleanTitle,
    domain,
    subtitle: input.subtitle?.trim() || defaults.suggestedGoalSubtitle,
    iconKind: input.iconKind || inferGoalIconForDomain(domain, cleanTitle),
    tone: input.tone || inferGoalToneForDomain(domain, cleanTitle),
    createdAt: new Date().toISOString(),
    source: input.source || 'user',
  };

  saveStoredGoals(userId, [...existing, created]);
  return created;
}

export function updateStoredGoal(
  userId: string | null | undefined,
  goalId: string,
  patch: Partial<Pick<StoredGoal, 'title' | 'subtitle' | 'iconKind' | 'tone' | 'domain'>>
): StoredGoal[] {
  const existing = getStoredGoals(userId);
  const updated = existing.map((g) => {
    if (g.id !== goalId) return g;
    const nextTitle = patch.title?.trim() || g.title;
    const nextSubtitle = patch.subtitle?.trim() || g.subtitle;
    const nextDomain = patch.domain || inferGoalDomain(nextTitle, nextSubtitle) || g.domain;
    return {
      ...g,
      ...patch,
      title: nextTitle,
      subtitle: nextSubtitle,
      domain: nextDomain,
    };
  });
  saveStoredGoals(userId, updated);
  saveGoalCustomization(userId, goalId, {
    title: patch.title,
    subtitle: patch.subtitle,
    iconKind: patch.iconKind,
    tone: patch.tone,
  });
  return updated;
}

export function archiveStoredGoal(
  userId: string | null | undefined,
  goal: Pick<StoredGoal, 'id' | 'title' | 'subtitle'>
) {
  return archiveGoalEntry(userId || undefined, {
    id: goal.id,
    title: goal.title,
    subtitle: goal.subtitle,
  });
}

// ── Explicit Goal <-> Item Links ─────────────────────────────────────────

export function makeItemLinkKey(itemType: GoalLinkedItemType, itemId: string): string {
  return `${itemType}:${itemId}`;
}

export function getGoalItemLinks(userId?: string | null): GoalItemLink[] {
  const key = `${GOAL_LINKS_PREFIX}${scopeKey(userId)}`;
  const raw = readJson<GoalItemLink[]>(key, []);
  return Array.isArray(raw) ? raw : [];
}

function getExplicitlyUnlinkedSet(userId?: string | null): Set<string> {
  const key = `${UNLINKED_ITEMS_PREFIX}${scopeKey(userId)}`;
  const raw = readJson<string[]>(key, []);
  return new Set(Array.isArray(raw) ? raw : []);
}

export function isItemExplicitlyUnlinked(
  userId: string | null | undefined,
  itemType: GoalLinkedItemType,
  itemId: string
): boolean {
  return getExplicitlyUnlinkedSet(userId).has(makeItemLinkKey(itemType, itemId));
}

export function linkItemToGoal(
  userId: string | null | undefined,
  params: {
    goalId: string;
    itemType: GoalLinkedItemType;
    itemId: string;
    title?: string;
    linkedBy?: GoalItemLink['linkedBy'];
  }
): GoalItemLink[] {
  const linkId = makeItemLinkKey(params.itemType, params.itemId);
  const links = getGoalItemLinks(userId);
  // Each opportunity/session/capture belongs cleanly to at most one primary goal (move/reassign safely)
  const filtered = links.filter((l) => l.id !== linkId);
  const next: GoalItemLink[] = [
    {
      id: linkId,
      goalId: params.goalId,
      itemType: params.itemType,
      itemId: params.itemId,
      title: params.title,
      linkedBy: params.linkedBy || 'user',
      createdAt: new Date().toISOString(),
    },
    ...filtered,
  ];
  writeJson(`${GOAL_LINKS_PREFIX}${scopeKey(userId)}`, next, GOAL_LINKS_UPDATED_EVENT);
  if (userId) {
    void import('./workspacePersistence').then(({ persistGoalLinks }) => persistGoalLinks(userId, next));
  }

  // Clear from explicitly unlinked if user just linked it
  const unlinked = getExplicitlyUnlinkedSet(userId);
  if (unlinked.has(linkId)) {
    unlinked.delete(linkId);
    writeJson(`${UNLINKED_ITEMS_PREFIX}${scopeKey(userId)}`, Array.from(unlinked));
  }

  return next;
}

export function unlinkItemFromGoal(
  userId: string | null | undefined,
  itemType: GoalLinkedItemType,
  itemId: string,
  goalId?: string
): GoalItemLink[] {
  const linkId = makeItemLinkKey(itemType, itemId);
  const links = getGoalItemLinks(userId);
  const next = links.filter((l) => {
    if (l.id !== linkId) return true;
    if (goalId && l.goalId !== goalId) return true;
    return false;
  });
  writeJson(`${GOAL_LINKS_PREFIX}${scopeKey(userId)}`, next, GOAL_LINKS_UPDATED_EVENT);
  if (userId) {
    void import('./workspacePersistence').then(({ persistGoalLinks }) => persistGoalLinks(userId, next));
  }

  const unlinked = getExplicitlyUnlinkedSet(userId);
  unlinked.add(linkId);
  writeJson(`${UNLINKED_ITEMS_PREFIX}${scopeKey(userId)}`, Array.from(unlinked));

  return next;
}

/**
 * Resolves the linked goal for a session / opportunity / capture, checking explicit links first.
 */
export function resolveLinkedGoalForItem(
  userId: string | null | undefined,
  goals: StoredGoal[],
  ids: { opportunityId?: string | null; sessionId?: string | null; captureId?: string | null }
): StoredGoal | null {
  const links = getGoalItemLinks(userId);
  const activeGoalById = new Map(goals.map((g) => [g.id, g]));

  const candidates: Array<[GoalLinkedItemType, string]> = [];
  if (ids.opportunityId) candidates.push(['opportunity', ids.opportunityId]);
  if (ids.sessionId) candidates.push(['session', ids.sessionId]);
  if (ids.captureId) candidates.push(['capture', ids.captureId]);

  for (const [itemType, itemId] of candidates) {
    const key = makeItemLinkKey(itemType, itemId);
    const link = links.find((l) => l.id === key);
    if (link) {
      const found = activeGoalById.get(link.goalId);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Matches a classified capture/opportunity against existing user goals.
 * Strictly requires domain alignment — never forces Academic or Funding into Career Search.
 */
export function matchClassificationToGoal(
  goals: StoredGoal[],
  classification: ContentClassification
): StoredGoal | null {
  if (goals.length === 0) return null;
  if (classification.domain === 'other' || classification.confidence === 'low') {
    return null;
  }

  const exactDomainMatches = goals.filter((g) => g.domain === classification.domain);
  if (exactDomainMatches.length > 0) {
    return exactDomainMatches[0];
  }
  return null;
}

/**
 * For Home (AMAPage): determines which opportunities & sessions connect to each GoalCard.
 * Explicit GoalItemLinks always win; pre-existing unlinked items only connect when their
 * classified domain strictly equals the goal's domain (and they are not explicitly unlinked
 * or linked to another goal).
 */
export function resolveConnectedItemsForGoal(params: {
  userId?: string | null;
  goal: StoredGoal;
  allGoals: StoredGoal[];
  opportunities: Opportunity[];
  sessions: ApplicationSession[];
}): {
  matchedOpportunities: Opportunity[];
  matchedSessions: ApplicationSession[];
} {
  const { userId, goal, allGoals, opportunities, sessions } = params;
  const links = getGoalItemLinks(userId);
  const unlinked = getExplicitlyUnlinkedSet(userId);
  const activeGoalIds = new Set(allGoals.map((g) => g.id));

  const linkByKey = new Map<string, GoalItemLink>();
  for (const link of links) {
    if (activeGoalIds.has(link.goalId)) {
      linkByKey.set(link.id, link);
    }
  }

  const matchedOpportunities: Opportunity[] = [];
  const matchedOppIds = new Set<string>();
  const linkedOppSessionMap = new Map<string, string>(); // oppId -> goalId

  for (const s of sessions) {
    if (!s.opportunity_id) continue;
    const sLink = linkByKey.get(makeItemLinkKey('session', s.id));
    if (sLink) linkedOppSessionMap.set(s.opportunity_id, sLink.goalId);
  }

  for (const opp of opportunities) {
    const oppKey = makeItemLinkKey('opportunity', opp.id);
    const explicitLink = linkByKey.get(oppKey);
    const sessionLinkGoalId = linkedOppSessionMap.get(opp.id);

    if (explicitLink) {
      if (explicitLink.goalId === goal.id) {
        matchedOpportunities.push(opp);
        matchedOppIds.add(opp.id);
      }
      continue;
    }

    if (sessionLinkGoalId) {
      if (sessionLinkGoalId === goal.id) {
        matchedOpportunities.push(opp);
        matchedOppIds.add(opp.id);
      }
      continue;
    }

    if (unlinked.has(oppKey)) continue;

    // Only auto-associate pre-existing unlinked items if domain strictly matches
    if (goal.domain === 'other') continue;
    const cls = classifyContentDomain({
      title: opp.title,
      org: opp.org,
      category: opp.category,
      description: opp.description,
      url: opp.link,
      requirements: opp.requirements,
      awardValue: opp.award_value,
    });
    if (cls.domain === goal.domain && cls.confidence !== 'low') {
      matchedOpportunities.push(opp);
      matchedOppIds.add(opp.id);
    }
  }

  const matchedSessions: ApplicationSession[] = [];
  for (const sess of sessions) {
    const sessKey = makeItemLinkKey('session', sess.id);
    const explicitLink = linkByKey.get(sessKey);
    const oppLink = sess.opportunity_id
      ? linkByKey.get(makeItemLinkKey('opportunity', sess.opportunity_id))
      : undefined;

    if (explicitLink) {
      if (explicitLink.goalId === goal.id) matchedSessions.push(sess);
      continue;
    }
    if (oppLink) {
      if (oppLink.goalId === goal.id) matchedSessions.push(sess);
      continue;
    }
    if (unlinked.has(sessKey)) continue;
    if (sess.opportunity_id && matchedOppIds.has(sess.opportunity_id)) {
      matchedSessions.push(sess);
      continue;
    }
    if (sess.opportunity_id && unlinked.has(makeItemLinkKey('opportunity', sess.opportunity_id))) {
      continue;
    }

    if (goal.domain === 'other') continue;
    const cls = classifyContentDomain({
      title: sess.opportunity_title,
      org: sess.opportunity_org,
      description: sess.last_message_preview || sess.inquiry_query,
      url: sess.opportunity_link,
    });
    if (cls.domain === goal.domain && cls.confidence !== 'low') {
      matchedSessions.push(sess);
    }
  }

  return { matchedOpportunities, matchedSessions };
}

// ── Goal Recommendation Dismissal ────────────────────────────────────────

export function isGoalRecommendationDismissed(
  userId: string | null | undefined,
  itemKey: string,
  domain: GoalDomain
): boolean {
  const key = `${DISMISSED_RECS_PREFIX}${scopeKey(userId)}`;
  const list = readJson<string[]>(key, []);
  return list.includes(`${itemKey}::${domain}`);
}

export function dismissGoalRecommendation(
  userId: string | null | undefined,
  itemKey: string,
  domain: GoalDomain
): void {
  const key = `${DISMISSED_RECS_PREFIX}${scopeKey(userId)}`;
  const list = readJson<string[]>(key, []);
  const recKey = `${itemKey}::${domain}`;
  if (!list.includes(recKey)) {
    writeJson(key, [...list, recKey]);
  }
}
