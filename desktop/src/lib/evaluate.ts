import { getSession } from "./supabase";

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

function apiBase(): string {
  return (import.meta.env.CLNCH_API_URL || import.meta.env.VITE_CLNCH_API_URL || "").replace(/\/$/, "");
}

export function isEvaluateApiConfigured(): boolean {
  return Boolean(apiBase());
}

async function authHeader(): Promise<string> {
  const session = await getSession();
  if (!session?.access_token) {
    throw new Error("Sign in before evaluating fit.");
  }
  return `Bearer ${session.access_token}`;
}

export async function evaluateOpportunity(input: {
  reason: string;
  content: string;
  sourceUrl?: string;
}): Promise<EvaluateResponse> {
  const base = apiBase();
  if (!base) {
    throw new Error("Set CLNCH_API_URL in desktop/.env to the CLNCH server.");
  }
  const response = await fetch(`${base}/api/opportunities/evaluate`, {
    method: "POST",
    headers: {
      Authorization: await authHeader(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Evaluation failed (${response.status})`);
  }
  return payload as EvaluateResponse;
}

export async function saveAcceptedEvaluation(input: {
  reason: string;
  content: string;
  source: string;
  tags: string[];
  sourceUrl?: string | null;
  contentHash?: string;
  evaluation: OpportunityEvaluation;
  userEdits?: Record<string, unknown>;
}): Promise<void> {
  const base = apiBase();
  if (!base) {
    throw new Error("Set CLNCH_API_URL in desktop/.env to the CLNCH server.");
  }
  const response = await fetch(`${base}/api/opportunities/evaluations`, {
    method: "POST",
    headers: {
      Authorization: await authHeader(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ...input, accept: true }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Save failed (${response.status})`);
  }
}
