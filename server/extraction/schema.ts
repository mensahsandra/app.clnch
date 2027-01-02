export const EXTRACTION_PROMPT_VERSION = 'opportunity-extract-v1';

export const OPPORTUNITY_TYPES = [
  'Job',
  'Internship',
  'Grant',
  'Fellowship',
  'Degree',
  'Scholarship',
  'Accelerator',
  'Competition',
  'Other',
] as const;

export type ExtractedOpportunityType = (typeof OPPORTUNITY_TYPES)[number];

export interface FieldEvidence {
  value: string | null;
  evidence: string[];
}

export interface OpportunityExtraction {
  title: string | null;
  organisation: string | null;
  programme: string | null;
  type: ExtractedOpportunityType | null;
  deadline: string | null;
  deadline_text: string | null;
  eligibility: string | null;
  funding: string | null;
  link: string | null;
  location: string | null;
  evidence: {
    title: string[];
    organisation: string[];
    programme: string[];
    type: string[];
    deadline: string[];
    eligibility: string[];
    funding: string[];
    link: string[];
    location: string[];
  };
}

export class ExtractionSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ExtractionSchemaError';
  }
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asNullableString(value: unknown, field: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') {
    throw new ExtractionSchemaError(`${field} must be a string or null`);
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function asEvidence(value: unknown, field: string): string[] {
  if (value === null || value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new ExtractionSchemaError(`${field} evidence must be an array`);
  }
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 4);
}

export function parseExplicitDate(value: string | null): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!ISO_DATE.test(trimmed)) return null;
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return null;
  if (parsed.toISOString().slice(0, 10) !== trimmed) return null;
  return trimmed;
}

function dateAppearsInSource(date: string, sourceText: string, deadlineText: string | null): boolean {
  const haystack = `${sourceText}\n${deadlineText || ''}`.toLowerCase();
  if (haystack.includes(date.toLowerCase())) return true;
  const [year, month, day] = date.split('-');
  const monthNames = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const monthName = monthNames[Number(month) - 1];
  const dayNum = String(Number(day));
  if (monthName && haystack.includes(monthName) && haystack.includes(dayNum) && haystack.includes(year)) {
    return true;
  }
  return false;
}

export function parseOpportunityExtraction(raw: unknown, sourceText: string): OpportunityExtraction {
  if (!isRecord(raw)) {
    throw new ExtractionSchemaError('Extraction must be a JSON object');
  }

  const evidenceRaw = isRecord(raw.evidence) ? raw.evidence : {};
  const deadlineText = asNullableString(raw.deadline_text ?? raw.deadlineText, 'deadline_text');
  let deadline = parseExplicitDate(asNullableString(raw.deadline, 'deadline'));
  if (deadline && !dateAppearsInSource(deadline, sourceText, deadlineText)) {
    deadline = null;
  }

  const typeRaw = asNullableString(raw.type, 'type');
  const type = typeRaw && OPPORTUNITY_TYPES.includes(typeRaw as ExtractedOpportunityType)
    ? (typeRaw as ExtractedOpportunityType)
    : typeRaw
      ? 'Other'
      : null;

  return {
    title: asNullableString(raw.title, 'title'),
    organisation: asNullableString(raw.organisation ?? raw.organization, 'organisation'),
    programme: asNullableString(raw.programme ?? raw.program ?? raw.role, 'programme'),
    type,
    deadline,
    deadline_text: deadlineText,
    eligibility: asNullableString(raw.eligibility, 'eligibility'),
    funding: asNullableString(raw.funding, 'funding'),
    link: asNullableString(raw.link, 'link'),
    location: asNullableString(raw.location, 'location'),
    evidence: {
      title: asEvidence(evidenceRaw.title, 'title'),
      organisation: asEvidence(evidenceRaw.organisation ?? evidenceRaw.organization, 'organisation'),
      programme: asEvidence(evidenceRaw.programme ?? evidenceRaw.program, 'programme'),
      type: asEvidence(evidenceRaw.type, 'type'),
      deadline: asEvidence(evidenceRaw.deadline, 'deadline'),
      eligibility: asEvidence(evidenceRaw.eligibility, 'eligibility'),
      funding: asEvidence(evidenceRaw.funding, 'funding'),
      link: asEvidence(evidenceRaw.link, 'link'),
      location: asEvidence(evidenceRaw.location, 'location'),
    },
  };
}

export const EXTRACTION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'title',
    'organisation',
    'programme',
    'type',
    'deadline',
    'deadline_text',
    'eligibility',
    'funding',
    'link',
    'location',
    'evidence',
  ],
  properties: {
    title: { type: ['string', 'null'] },
    organisation: { type: ['string', 'null'] },
    programme: { type: ['string', 'null'] },
    type: { type: ['string', 'null'] },
    deadline: { type: ['string', 'null'] },
    deadline_text: { type: ['string', 'null'] },
    eligibility: { type: ['string', 'null'] },
    funding: { type: ['string', 'null'] },
    link: { type: ['string', 'null'] },
    location: { type: ['string', 'null'] },
    evidence: { type: 'object' },
  },
} as const;
