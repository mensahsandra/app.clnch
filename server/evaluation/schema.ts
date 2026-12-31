export const PROMPT_VERSION = 'opportunity-eval-v1';

export const DIMENSION_KEYS = [
  'skills',
  'experience',
  'eligibility',
  'mission',
  'goal_alignment',
  'compensation',
] as const;

export type DimensionKey = (typeof DIMENSION_KEYS)[number];

export const DIMENSION_WEIGHTS: Record<DimensionKey, number> = {
  skills: 0.25,
  experience: 0.2,
  eligibility: 0.2,
  mission: 0.1,
  goal_alignment: 0.2,
  compensation: 0.05,
};

export type FitLabel = 'Strong fit' | 'Good fit' | 'Moderate fit' | 'Weak fit' | 'Poor fit';

export interface EvidenceClaim {
  claim: string;
  evidence: string[];
}

export interface DimensionScore {
  score: number | null;
  confidence: number;
  evidence: string[];
  not_stated: boolean;
  notes: string;
}

export interface OpportunityEvaluation {
  overall_score: number;
  label: FitLabel;
  dimensions: Record<DimensionKey, DimensionScore>;
  strengths: EvidenceClaim[];
  gaps: EvidenceClaim[];
  unknowns: string[];
  red_flags: EvidenceClaim[];
  next_steps: string[];
  summary: string;
  metadata: {
    prompt_version: string;
    model_provider: string;
    model_name: string;
    evaluated_at: string;
  };
}

export class EvaluationSchemaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EvaluationSchemaError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function asString(value: unknown, field: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new EvaluationSchemaError(`${field} must be a non-empty string`);
  }
  return value.trim();
}

function asStringArray(value: unknown, field: string): string[] {
  if (!Array.isArray(value)) {
    throw new EvaluationSchemaError(`${field} must be an array of strings`);
  }
  return value.map((item, index) => {
    if (typeof item !== 'string') {
      throw new EvaluationSchemaError(`${field}[${index}] must be a string`);
    }
    return item.trim();
  }).filter(Boolean);
}

function asScore(value: unknown, field: string, allowNull: boolean): number | null {
  if (value === null && allowNull) return null;
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new EvaluationSchemaError(`${field} must be a number${allowNull ? ' or null' : ''}`);
  }
  if (value < 0 || value > 100) {
    throw new EvaluationSchemaError(`${field} must be between 0 and 100`);
  }
  return Math.round(value);
}

function asConfidence(value: unknown, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new EvaluationSchemaError(`${field} must be a number between 0 and 1`);
  }
  return Math.round(value * 100) / 100;
}

function parseClaims(value: unknown, field: string): EvidenceClaim[] {
  if (!Array.isArray(value)) {
    throw new EvaluationSchemaError(`${field} must be an array`);
  }
  return value.map((item, index) => {
    if (!isRecord(item)) {
      throw new EvaluationSchemaError(`${field}[${index}] must be an object`);
    }
    const evidence = asStringArray(item.evidence, `${field}[${index}].evidence`);
    if (evidence.length === 0) {
      throw new EvaluationSchemaError(`${field}[${index}] must cite evidence from the posting or profile`);
    }
    return {
      claim: asString(item.claim, `${field}[${index}].claim`),
      evidence,
    };
  });
}

function parseDimension(value: unknown, key: DimensionKey): DimensionScore {
  if (!isRecord(value)) {
    throw new EvaluationSchemaError(`dimensions.${key} must be an object`);
  }
  const notStated = Boolean(value.not_stated);
  const score = asScore(value.score, `dimensions.${key}.score`, true);
  if (score === null && !notStated) {
    throw new EvaluationSchemaError(`dimensions.${key}.score is null only when not_stated is true`);
  }
  const evidence = asStringArray(value.evidence ?? [], `dimensions.${key}.evidence`);
  if (score !== null && evidence.length === 0) {
    throw new EvaluationSchemaError(`dimensions.${key} must cite evidence when scored`);
  }
  return {
    score,
    confidence: asConfidence(value.confidence, `dimensions.${key}.confidence`),
    evidence,
    not_stated: notStated || score === null,
    notes: typeof value.notes === 'string' ? value.notes.trim() : '',
  };
}

export function labelForScore(score: number): FitLabel {
  if (score >= 75) return 'Strong fit';
  if (score >= 60) return 'Good fit';
  if (score >= 45) return 'Moderate fit';
  if (score >= 30) return 'Weak fit';
  return 'Poor fit';
}

export function computeOverallScore(dimensions: Record<DimensionKey, DimensionScore>): number {
  let weighted = 0;
  let totalWeight = 0;
  for (const key of DIMENSION_KEYS) {
    const dim = dimensions[key];
    if (dim.score === null) continue;
    weighted += dim.score * DIMENSION_WEIGHTS[key];
    totalWeight += DIMENSION_WEIGHTS[key];
  }
  if (totalWeight === 0) return 0;
  return Math.round(weighted / totalWeight);
}

export function parseOpportunityEvaluation(
  raw: unknown,
  metadata: OpportunityEvaluation['metadata'],
): OpportunityEvaluation {
  if (!isRecord(raw)) {
    throw new EvaluationSchemaError('Evaluation must be a JSON object');
  }
  if (!isRecord(raw.dimensions)) {
    throw new EvaluationSchemaError('dimensions object is required');
  }

  const dimensions = {} as Record<DimensionKey, DimensionScore>;
  for (const key of DIMENSION_KEYS) {
    dimensions[key] = parseDimension(raw.dimensions[key], key);
  }

  const overall = computeOverallScore(dimensions);
  return {
    overall_score: overall,
    label: labelForScore(overall),
    dimensions,
    strengths: parseClaims(raw.strengths ?? [], 'strengths'),
    gaps: parseClaims(raw.gaps ?? [], 'gaps'),
    unknowns: asStringArray(raw.unknowns ?? [], 'unknowns'),
    red_flags: parseClaims(raw.red_flags ?? [], 'red_flags'),
    next_steps: asStringArray(raw.next_steps ?? [], 'next_steps'),
    summary: asString(raw.summary, 'summary'),
    metadata,
  };
}

export const EVALUATION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'summary',
    'dimensions',
    'strengths',
    'gaps',
    'unknowns',
    'red_flags',
    'next_steps',
  ],
  properties: {
    summary: { type: 'string' },
    dimensions: {
      type: 'object',
      additionalProperties: false,
      required: [...DIMENSION_KEYS],
      properties: Object.fromEntries(
        DIMENSION_KEYS.map((key) => [
          key,
          {
            type: 'object',
            additionalProperties: false,
            required: ['score', 'confidence', 'evidence', 'not_stated', 'notes'],
            properties: {
              score: { type: ['number', 'null'] },
              confidence: { type: 'number' },
              evidence: { type: 'array', items: { type: 'string' } },
              not_stated: { type: 'boolean' },
              notes: { type: 'string' },
            },
          },
        ]),
      ),
    },
    strengths: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['claim', 'evidence'],
        properties: {
          claim: { type: 'string' },
          evidence: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    gaps: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['claim', 'evidence'],
        properties: {
          claim: { type: 'string' },
          evidence: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    unknowns: { type: 'array', items: { type: 'string' } },
    red_flags: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['claim', 'evidence'],
        properties: {
          claim: { type: 'string' },
          evidence: { type: 'array', items: { type: 'string' } },
        },
      },
    },
    next_steps: { type: 'array', items: { type: 'string' } },
  },
} as const;
