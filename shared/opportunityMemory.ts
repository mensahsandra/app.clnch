/**
 * Canonical CLNCH Opportunity Memory model & WhatsApp conversation helpers.
 * Shared across web app and backend webhook/agent code with zero Node/DOM coupling.
 */

export type OpportunityImageOrigin =
  | 'captured_image'
  | 'og_image'
  | 'twitter_image'
  | 'page_image'
  | 'fallback_category';

export type OpportunityVerificationStatus =
  | 'source_captured'
  | 'details_extracted'
  | 'independently_checked'
  | 'needs_checking'
  | 'not_established';

export type OpportunityMemoryState =
  | 'newly_captured'
  | 'saved'
  | 'researching'
  | 'verified'
  | 'needs_checking'
  | 'deadline_approaching'
  | 'expired'
  | 'applied'
  | 'archived';

export type CaptureChannel = 'web' | 'whatsapp' | 'extension' | 'manual';

export interface OpportunityEvidenceRef {
  label: string;
  excerpt?: string;
  url?: string;
  capturedAt?: string;
  status: 'confirmed' | 'uncertain' | 'missing';
}

export interface OpportunityUserCorrection {
  field: string;
  previousValue?: string | null;
  correctedValue: string;
  correctedAt: string;
  channel: CaptureChannel;
}

export type WhatsAppActionId =
  | 'looks_right'
  | 'not_that_one'
  | 'edit_note'
  | 'remind_me'
  | 'copy_summary';

export interface WhatsAppReplyButton {
  id: string;
  title: string; // Meta Cloud API limit: max 20 characters
}

export interface CanonicalOpportunityMemory {
  id: string;
  userId?: string;
  title: string;
  organization: string;
  category: string;
  status: string;
  memoryState?: OpportunityMemoryState;
  verificationStatus?: OpportunityVerificationStatus;
  sourceUrl?: string;
  sourceTitle?: string;
  sourceDomain?: string;
  sourceContent?: string;
  imageUrl?: string;
  imageOrigin?: OpportunityImageOrigin;
  imageStoragePath?: string;
  imageCapturedAt?: string;
  amount?: string;
  fundingType?: string;
  eligibility?: string;
  requirements?: string[];
  deadline?: string;
  deadlineText?: string;
  location?: string;
  eligibilityRegions?: string[];
  applicationUrl?: string;
  description?: string;
  evidenceRefs?: OpportunityEvidenceRef[];
  originalCaptureNote?: string;
  userNotes?: string;
  userCorrections?: OpportunityUserCorrection[];
  captureChannel?: CaptureChannel;
  capturedAt?: string;
  lastInvestigatedAt?: string;
  createdAt?: string;
  archived?: boolean;
}

export const VERIFICATION_STATUS_LABELS: Record<OpportunityVerificationStatus, string> = {
  source_captured: 'Source captured',
  details_extracted: 'Details extracted',
  independently_checked: 'Independently checked',
  needs_checking: 'Needs checking',
  not_established: 'Not established',
};

export const MEMORY_STATE_LABELS: Record<OpportunityMemoryState, string> = {
  newly_captured: 'Newly captured',
  saved: 'Saved',
  researching: 'Researching',
  verified: 'Verified',
  needs_checking: 'Needs checking',
  deadline_approaching: 'Deadline approaching',
  expired: 'Expired',
  applied: 'Applied',
  archived: 'Archived',
};

export const IMAGE_ORIGIN_LABELS: Record<OpportunityImageOrigin, string> = {
  captured_image: 'Original captured image',
  og_image: 'Source page preview',
  twitter_image: 'Source card preview',
  page_image: 'Image from source page',
  fallback_category: 'Category illustration',
};

export const CAPTURE_CHANNEL_LABELS: Record<CaptureChannel, string> = {
  web: 'Web',
  whatsapp: 'WhatsApp',
  extension: 'Extension',
  manual: 'Manual',
};

const FUNDED_CATEGORIES = new Set(['scholarship', 'fellowship', 'grant', 'competition', 'accelerator']);

export function shouldHighlightAwardAmount(category: string, amount?: string | null): boolean {
  if (!amount || !amount.trim()) return false;
  const cat = category.toLowerCase();
  // Never force a scholarship award slot onto a job card unless a compensation figure was explicitly captured.
  if (cat === 'job' || cat === 'internship') return /\$|€|£|ghs|usd|eur|gbp|\d/i.test(amount);
  return FUNDED_CATEGORIES.has(cat) || amount.trim().length > 0;
}

/**
 * Normalizes a URL for safe cross-channel deduplication while keeping scheme/host/path.
 */
export function normalizeOpportunityUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    parsed.hash = '';
    const dropParams = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'fbclid', 'gclid', 'ref'];
    for (const p of dropParams) {
      parsed.searchParams.delete(p);
    }
    const cleanPath = parsed.pathname.replace(/\/+$/, '') || '';
    const query = parsed.searchParams.toString();
    return `${parsed.protocol}//${parsed.hostname.toLowerCase().replace(/^www\./, '')}${cleanPath}${query ? `?${query}` : ''}`;
  } catch {
    return null;
  }
}

export function extractSourceDomain(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  const candidate = /^https?:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : `https://${rawUrl.trim()}`;
  try {
    return new URL(candidate).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

/**
 * Restricts rendered image/link URLs strictly to http(s) so javascript:/data:/file: can never execute.
 */
export function sanitizeSafeHttpUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function formatHonestDeadline(
  deadline?: string | null,
  deadlineText?: string | null,
  options?: { uppercaseLabel?: boolean }
): { label: string; isMissing: boolean; isExpired: boolean; isApproaching: boolean; daysLeft: number | null } {
  const prefix = options?.uppercaseLabel ? 'CLOSES: ' : 'Closes ';
  if (deadline && typeof deadline === 'string' && deadline.trim()) {
    const parsed = Date.parse(deadline);
    if (!Number.isNaN(parsed)) {
      const daysLeft = Math.ceil((parsed - Date.now()) / 86_400_000);
      const formatted = new Date(parsed).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
      });
      if (daysLeft < 0) {
        return {
          label: options?.uppercaseLabel ? `CLOSED: ${formatted.toUpperCase()}` : `Closed ${formatted}`,
          isMissing: false,
          isExpired: true,
          isApproaching: false,
          daysLeft,
        };
      }
      return {
        label: options?.uppercaseLabel ? `${prefix}${formatted.toUpperCase()}` : `${prefix}${formatted}`,
        isMissing: false,
        isExpired: false,
        isApproaching: daysLeft <= 14,
        daysLeft,
      };
    }
  }
  const cleanText = deadlineText?.trim();
  if (cleanText && /check locally|agency|rolling|ongoing|tba|not stated/i.test(cleanText)) {
    return {
      label: options?.uppercaseLabel ? cleanText.toUpperCase() : cleanText,
      isMissing: true,
      isExpired: false,
      isApproaching: false,
      daysLeft: null,
    };
  }
  if (cleanText) {
    return {
      label: options?.uppercaseLabel ? `${prefix}${cleanText.toUpperCase()}` : `${prefix}${cleanText}`,
      isMissing: false,
      isExpired: false,
      isApproaching: false,
      daysLeft: null,
    };
  }
  return {
    label: options?.uppercaseLabel ? 'NOT STATED BY SOURCE' : 'Not stated by source',
    isMissing: true,
    isExpired: false,
    isApproaching: false,
    daysLeft: null,
  };
}

export function formatSavedRelative(iso?: string | null): string {
  if (!iso) return 'Saved recently';
  const parsed = Date.parse(iso);
  if (Number.isNaN(parsed)) return 'Saved recently';
  const diffDays = Math.floor((Date.now() - parsed) / 86_400_000);
  if (diffDays <= 0) return 'Saved today';
  if (diffDays === 1) return 'Saved yesterday';
  if (diffDays < 7) return `Saved ${diffDays} days ago`;
  return `Saved ${new Date(parsed).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`;
}

export function resolveOpportunityMemoryState(
  opp: Pick<CanonicalOpportunityMemory, 'status' | 'archived' | 'verificationStatus' | 'deadline' | 'deadlineText' | 'memoryState'>
): OpportunityMemoryState {
  if (opp.archived || opp.status === 'archived') return 'archived';
  if (opp.status === 'applied' || opp.status === 'submitted' || opp.status === 'filed') return 'applied';
  if (opp.memoryState && opp.memoryState !== 'saved') return opp.memoryState;
  const dl = formatHonestDeadline(opp.deadline, opp.deadlineText);
  if (dl.isExpired) return 'expired';
  if (dl.isApproaching) return 'deadline_approaching';
  if (opp.verificationStatus === 'independently_checked') return 'verified';
  if (opp.verificationStatus === 'needs_checking' || opp.verificationStatus === 'not_established') {
    return 'needs_checking';
  }
  return 'saved';
}

/**
 * Clean, zero-emoji summary suitable for Copy Summary on both Web and WhatsApp.
 * Never invents missing deadlines or notes.
 */
export function buildCleanOpportunitySummary(opp: CanonicalOpportunityMemory): string {
  const lines: string[] = [];
  lines.push(opp.title || opp.organization || 'Untitled Opportunity');

  const dl = formatHonestDeadline(opp.deadline, opp.deadlineText);
  if (dl.isMissing) {
    lines.push(`Deadline: ${dl.label}`);
  } else {
    lines.push(`Deadline: ${dl.label.replace(/^Closes\s+/i, '')}`);
  }

  if (opp.sourceUrl) {
    lines.push(`Link: ${opp.sourceUrl}`);
  }

  const activeNote = (opp.userNotes?.trim() || opp.originalCaptureNote?.trim() || '');
  if (activeNote) {
    lines.push(`My note: ${activeNote}`);
  }

  const savedLabel = formatSavedRelative(opp.capturedAt || opp.createdAt).replace(/^Saved\s+/i, '');
  lines.push(`Saved: ${savedLabel}.`);

  return lines.join('\n');
}

export interface FourBeatMemoryMessage {
  acknowledge: string;
  includePlaneSignature: boolean;
  body: string;
  buttons: WhatsAppReplyButton[];
}

/**
 * Formats CLNCH's signature 4-beat conversation response (zero flower emojis).
 */
export function formatFourBeatMemoryMessage(params: {
  acknowledge: string;
  includePlaneSignature?: boolean;
  opportunity?: CanonicalOpportunityMemory | null;
  confirmedLines?: string[];
  uncertainLines?: string[];
  missingLines?: string[];
  extraBody?: string;
  nextStep: string;
  buttons?: WhatsAppReplyButton[];
  useWhyLabel?: boolean;
}): FourBeatMemoryMessage {
  const sections: string[] = [];
  sections.push(params.acknowledge.trim());

  if (params.opportunity) {
    const opp = params.opportunity;
    const domain = opp.sourceDomain || extractSourceDomain(opp.sourceUrl) || 'source not provided';
    const saved = formatSavedRelative(opp.capturedAt || opp.createdAt);
    const memoryLines = [`*${opp.title || opp.organization}*`, `Source: ${domain} · ${saved}`];
    const note = opp.originalCaptureNote?.trim() || opp.userNotes?.trim();
    if (note) {
      memoryLines.push(`${params.useWhyLabel ? 'Your why' : 'Your note'}: "${note}"`);
    } else {
      memoryLines.push('Your note: None added yet.');
    }
    sections.push(memoryLines.join('\n'));
  }

  if (params.extraBody?.trim()) {
    sections.push(params.extraBody.trim());
  }

  const evidenceLines: string[] = [];
  for (const line of params.confirmedLines || []) {
    if (line.trim()) evidenceLines.push(`✓ ${line.trim()}`);
  }
  for (const line of params.uncertainLines || []) {
    if (line.trim()) evidenceLines.push(`? ${line.trim()}`);
  }
  for (const line of params.missingLines || []) {
    if (line.trim()) evidenceLines.push(`! ${line.trim()}`);
  }
  if (evidenceLines.length > 0) {
    sections.push(evidenceLines.join('\n'));
  }

  if (params.nextStep.trim()) {
    sections.push(params.nextStep.trim());
  }

  const buttons = (params.buttons || []).slice(0, 3).map((btn) => ({
    id: btn.id,
    title: btn.title.slice(0, 20),
  }));

  return {
    acknowledge: params.acknowledge.trim(),
    includePlaneSignature: Boolean(params.includePlaneSignature),
    body: sections.join('\n\n'),
    buttons,
  };
}

/**
 * Matches a user's natural-language retrieval query against their saved canonical
 * opportunity memory records without inventing matches or resurfacing rejected IDs.
 */
export function matchSavedOpportunities(
  query: string,
  opportunities: CanonicalOpportunityMemory[],
  excludedIds: string[] = []
): {
  status: 'exact_match' | 'ambiguous' | 'not_found';
  bestMatch?: CanonicalOpportunityMemory;
  candidates: CanonicalOpportunityMemory[];
} {
  const excluded = new Set(excludedIds);
  const stopWords = new Set([
    'that', 'this', 'with', 'from', 'have', 'find', 'saved', 'about', 'what', 'when',
    'where', 'which', 'show', 'give', 'tell', 'last', 'week', 'month', 'one', 'the',
    'for', 'and', 'you', 'your', 'did', 'can', 'get', 'still', 'there', 'any',
  ]);
  const tokens = query
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t));

  if (tokens.length === 0) {
    return { status: 'not_found', candidates: [] };
  }

  const scored = opportunities
    .filter((opp) => !excluded.has(opp.id) && !opp.archived)
    .map((opp) => {
      const haystack = [
        opp.title,
        opp.organization,
        opp.category,
        opp.description,
        opp.location,
        opp.fundingType,
        opp.amount,
        opp.eligibility,
        opp.sourceDomain,
        opp.originalCaptureNote,
        opp.userNotes,
        ...(opp.eligibilityRegions || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();

      let score = 0;
      for (const token of tokens) {
        if (haystack.includes(token)) {
          score += opp.title?.toLowerCase().includes(token) || opp.organization?.toLowerCase().includes(token) ? 3 : 1;
        }
      }
      return { opp, score };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) {
    return { status: 'not_found', candidates: [] };
  }

  const top = scored[0];
  const second = scored[1];
  if (second && second.score >= top.score - 1 && second.score >= 2) {
    return {
      status: 'ambiguous',
      candidates: scored.slice(0, 3).map((s) => s.opp),
    };
  }
  if (top.score >= 2 || (scored.length === 1 && top.score >= 1)) {
    return {
      status: 'exact_match',
      bestMatch: top.opp,
      candidates: scored.slice(0, 3).map((s) => s.opp),
    };
  }
  return {
    status: 'ambiguous',
    candidates: scored.slice(0, 3).map((s) => s.opp),
  };
}
