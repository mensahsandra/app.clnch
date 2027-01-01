export const FORM_DRAFT_PROMPT_VERSION = 'form-draft-v1';

export type ProvenanceKind = 'profile' | 'memory' | 'item' | 'evaluation' | 'thoughts' | 'page' | 'opportunity';

export interface ProvenanceSource {
  kind: ProvenanceKind;
  id?: string;
  quote: string;
}

export interface FormFieldInput {
  id: string;
  label: string;
  kind?: string;
}

export interface FormDraft {
  fieldId: string;
  label: string;
  value: string;
  sources: ProvenanceSource[];
  needsYourInput: boolean;
  refused: boolean;
  refuseReason?: string;
}

export class FormDraftSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FormDraftSchemaError';
  }
}

const REFUSED_RE =
  /\b(password|passwd|passcode|otp|one[-\s]?time|cvv|cvc|card number|credit card|debit card|iban|routing number|account number|ssn|social security|passport|national id|pin code|security code)\b/i;

const OPEN_ENDED_RE =
  /\b(why (this|the) (role|job|company|program)|cover letter|personal statement|tell us about|describe|salary|compensation|demographic|gender|race|ethnicity|disability|veteran|motivation)\b/i;

const KINDS: ProvenanceKind[] = ['profile', 'memory', 'item', 'evaluation', 'thoughts', 'page', 'opportunity'];

export function fieldIsRefused(label: string, kind?: string): boolean {
  if ((kind || '').toLowerCase() === 'password') return true;
  return REFUSED_RE.test(`${label} ${kind || ''}`);
}

export function fieldNeedsThoughts(label: string, kind?: string): boolean {
  if ((kind || '').toLowerCase() === 'textarea') return true;
  return OPEN_ENDED_RE.test(label);
}

export const FORM_DRAFT_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['drafts'],
  properties: {
    drafts: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['fieldId', 'value', 'sources', 'needsYourInput'],
        properties: {
          fieldId: { type: 'string' },
          value: { type: 'string' },
          needsYourInput: { type: 'boolean' },
          sources: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              required: ['kind', 'quote'],
              properties: {
                kind: { type: 'string' },
                id: { type: 'string' },
                quote: { type: 'string' },
              },
            },
          },
        },
      },
    },
  },
} as const;

function asSources(raw: unknown): ProvenanceSource[] {
  if (!Array.isArray(raw)) return [];
  const sources: ProvenanceSource[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    const kind = typeof row.kind === 'string' ? row.kind : '';
    const quote = typeof row.quote === 'string' ? row.quote.trim() : '';
    if (!KINDS.includes(kind as ProvenanceKind) || !quote) continue;
    sources.push({
      kind: kind as ProvenanceKind,
      id: typeof row.id === 'string' ? row.id : undefined,
      quote,
    });
  }
  return sources;
}

export function parseFormDrafts(raw: unknown, fields: FormFieldInput[], rawThoughts: string): FormDraft[] {
  if (!raw || typeof raw !== 'object') {
    throw new FormDraftSchemaError('Draft response was not an object.');
  }
  const draftsRaw = (raw as { drafts?: unknown }).drafts;
  if (!Array.isArray(draftsRaw)) {
    throw new FormDraftSchemaError('Draft response must include a drafts array.');
  }
  const byId = new Map<string, Record<string, unknown>>();
  for (const item of draftsRaw) {
    if (!item || typeof item !== 'object') continue;
    const row = item as Record<string, unknown>;
    if (typeof row.fieldId === 'string') byId.set(row.fieldId, row);
  }

  return fields.map((field) => {
    if (fieldIsRefused(field.label, field.kind)) {
      return {
        fieldId: field.id,
        label: field.label,
        value: '',
        sources: [],
        needsYourInput: true,
        refused: true,
        refuseReason: 'CLNCH will not fill password, payment, or ID fields.',
      };
    }

    const row = byId.get(field.id);
    const value = typeof row?.value === 'string' ? row.value.trim() : '';
    const sources = asSources(row?.sources);
    const thoughtsMissing = fieldNeedsThoughts(field.label, field.kind) && !rawThoughts.trim();
    const provenanceMissing = Boolean(value) && sources.length === 0;

    if (thoughtsMissing || provenanceMissing || !value) {
      return {
        fieldId: field.id,
        label: field.label,
        value: '',
        sources: [],
        needsYourInput: true,
        refused: false,
      };
    }

    return {
      fieldId: field.id,
      label: field.label,
      value,
      sources,
      needsYourInput: Boolean(row?.needsYourInput),
      refused: false,
    };
  });
}
