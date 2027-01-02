import { getSession } from './supabase';
import { loadSettings } from './storage';

export interface OpportunitySuggestion {
  organisation: string;
  programme: string;
  type: string;
  status: string;
  funding: string;
  date: string | null;
  deadlineText: string;
  deadlineVerified: boolean;
  url: string;
  suggestedFields: Record<string, unknown>;
  capturedText: string;
  capturedAt: string;
  sourceUrl: string | null;
}

export interface ExtractResponse {
  saved: boolean;
  alreadySaved?: boolean;
  existingId?: string | null;
  suggestion?: OpportunitySuggestion;
  error?: string;
  fetchError?: string | null;
  modelProvider?: string;
  modelName?: string;
}

export interface DimensionScore {
  score: number | null;
  confidence: number;
  evidence: string[];
  not_stated: boolean;
  notes: string;
}

export interface EvidenceClaim {
  claim: string;
  evidence: string[];
}

export interface OpportunityEvaluation {
  overall_score: number;
  label: string;
  dimensions: Record<string, DimensionScore>;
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

export interface EvaluateResponse {
  saved: boolean;
  evaluation: OpportunityEvaluation;
  sourceUrl: string | null;
  retrievedText: string;
  contentHash: string;
  fetchError: string | null;
  usedFetchedPage: boolean;
}

export async function apiBaseUrl(): Promise<string> {
  const settings = await loadSettings();
  const fromSettings = settings.apiBaseUrl.trim();
  const fromEnv = (process.env.EXPO_PUBLIC_CLNCH_API_URL || '').trim();
  return (fromSettings || fromEnv).replace(/\/$/, '');
}

async function authHeader(): Promise<string> {
  const session = await getSession();
  if (!session?.access_token) throw new Error('Sign in first.');
  return `Bearer ${session.access_token}`;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const base = await apiBaseUrl();
  if (!base) throw new Error('Set the CLNCH API URL in Settings or EXPO_PUBLIC_CLNCH_API_URL.');
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      Authorization: await authHeader(),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((payload as { error?: string }).error || `Request failed (${response.status})`);
  }
  return payload as T;
}

export function extractOpportunityDraft(content: string, sourceUrl?: string | null) {
  return postJson<ExtractResponse>('/api/opportunities/extract', { content, sourceUrl });
}

export function confirmOpportunityDraft(reason: string, suggestion: OpportunitySuggestion) {
  return postJson<{ saved: boolean; alreadySaved?: boolean; opportunity?: { id: string } }>(
    '/api/opportunities/extract/confirm',
    { confirm: true, reason, suggestion },
  );
}

export function evaluateOpportunity(input: { reason: string; content: string; sourceUrl?: string | null }) {
  return postJson<EvaluateResponse>('/api/opportunities/evaluate', input);
}

export function saveAcceptedEvaluation(input: {
  reason: string;
  content: string;
  source: string;
  tags: string[];
  sourceUrl?: string | null;
  contentHash?: string;
  evaluation: OpportunityEvaluation;
}) {
  return postJson<{ saved: boolean }>('/api/opportunities/evaluations', { ...input, accept: true });
}

export function checkDeadline(url: string) {
  return postJson<{ written: boolean; url: string; excerpt: string | null; retrievedAt: string }>(
    '/api/opportunities/check-deadline',
    { url },
  );
}
