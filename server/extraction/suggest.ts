import type { OpportunityExtraction } from './schema.ts';
import { normalizeOpportunityUrl } from './urls.ts';

export interface SuggestedTrackerRecord {
  organisation: string;
  programme: string;
  type: string;
  status: 'Interested';
  statusDetail: string;
  funding: string;
  date: string | null;
  deadlineText: string;
  deadlineVerified: false;
  url: string;
  fit: 'Other';
  source: 'capture';
  suggestedFields: Record<string, unknown>;
  capturedText: string;
  capturedAt: string;
  sourceUrl: string | null;
}

export interface ExistingOpportunityRef {
  id: string;
  title?: string | null;
  programme?: string | null;
  organization?: string | null;
  link?: string | null;
  source_url_normalized?: string | null;
}

export function buildSuggestedTrackerRecord(input: {
  extraction: OpportunityExtraction;
  capturedText: string;
  sourceUrl?: string | null;
  capturedAt?: string;
}): SuggestedTrackerRecord {
  const organisation = input.extraction.organisation || 'not stated';
  const programme = input.extraction.programme || input.extraction.title || 'not stated';
  const url = input.extraction.link || input.sourceUrl || '';
  return {
    organisation,
    programme,
    type: input.extraction.type || 'Other',
    status: 'Interested',
    statusDetail: 'Suggested from an extracted post; not confirmed yet',
    funding: input.extraction.funding || '',
    date: input.extraction.deadline,
    deadlineText: input.extraction.deadline_text || (input.extraction.deadline ? input.extraction.deadline : ''),
    deadlineVerified: false,
    url,
    fit: 'Other',
    source: 'capture',
    suggestedFields: {
      title: input.extraction.title,
      organisation: input.extraction.organisation,
      programme: input.extraction.programme,
      type: input.extraction.type,
      deadline: input.extraction.deadline,
      deadline_text: input.extraction.deadline_text,
      eligibility: input.extraction.eligibility,
      funding: input.extraction.funding,
      link: input.extraction.link,
      location: input.extraction.location,
      evidence: input.extraction.evidence,
    },
    capturedText: input.capturedText,
    capturedAt: input.capturedAt || new Date().toISOString(),
    sourceUrl: input.sourceUrl || input.extraction.link,
  };
}

export function findDuplicateOpportunity(
  existing: ExistingOpportunityRef[],
  suggestion: Pick<SuggestedTrackerRecord, 'url' | 'programme' | 'organisation'>,
): ExistingOpportunityRef | null {
  const url = suggestion.url ? normalizeOpportunityUrl(suggestion.url) : '';
  const title = `${suggestion.organisation} ${suggestion.programme}`.trim().toLowerCase();
  for (const row of existing) {
    const rowUrl = normalizeOpportunityUrl(row.source_url_normalized || row.link || '');
    if (url && rowUrl && rowUrl === url) return row;
    const rowTitle = `${row.organization || ''} ${row.programme || row.title || ''}`.trim().toLowerCase();
    if (title && rowTitle && rowTitle === title) return row;
  }
  return null;
}

export function confirmSuggestedSave(input: {
  confirm?: boolean;
  reason?: string;
}): { ok: true; reason: string } | { ok: false; error: string } {
  if (input.confirm !== true) {
    return { ok: false, error: 'Suggested opportunities are saved only after the user confirms.' };
  }
  const reason = (input.reason || '').trim();
  if (!reason) {
    return { ok: false, error: 'An explicit reason is required before saving.' };
  }
  return { ok: true, reason };
}
