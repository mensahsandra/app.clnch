import { getSession } from "./supabase";

export interface DesktopSuggestion {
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

export interface DesktopExtractResponse {
  saved: boolean;
  alreadySaved?: boolean;
  suggestion?: DesktopSuggestion;
  error?: string;
}

function apiBase(): string {
  return (import.meta.env.CLNCH_API_URL || import.meta.env.VITE_CLNCH_API_URL || "").replace(/\/$/, "");
}

async function authHeader(): Promise<string> {
  const session = await getSession();
  if (!session?.access_token) {
    throw new Error("Sign in before extracting an opportunity.");
  }
  return `Bearer ${session.access_token}`;
}

export async function extractOpportunityDraft(content: string, sourceUrl?: string): Promise<DesktopExtractResponse> {
  const base = apiBase();
  if (!base) {
    throw new Error("Set CLNCH_API_URL in desktop/.env to the CLNCH server.");
  }
  const response = await fetch(`${base}/api/opportunities/extract`, {
    method: "POST",
    headers: {
      Authorization: await authHeader(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ content, sourceUrl }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Extraction failed (${response.status})`);
  }
  return payload as DesktopExtractResponse;
}

export async function confirmOpportunityDraft(reason: string, suggestion: DesktopSuggestion): Promise<{ alreadySaved?: boolean }> {
  const base = apiBase();
  if (!base) {
    throw new Error("Set CLNCH_API_URL in desktop/.env to the CLNCH server.");
  }
  const response = await fetch(`${base}/api/opportunities/extract/confirm`, {
    method: "POST",
    headers: {
      Authorization: await authHeader(),
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ confirm: true, reason, suggestion }),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Could not save (${response.status})`);
  }
  return payload as { alreadySaved?: boolean };
}
