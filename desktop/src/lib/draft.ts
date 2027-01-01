import { getSession } from "./supabase";
import type { DetectedField, ProvenanceSource } from "./fillGate";

export interface FormDraft {
  fieldId: string;
  label: string;
  value: string;
  sources: ProvenanceSource[];
  needsYourInput: boolean;
  refused: boolean;
  refuseReason?: string;
}

export interface DraftResponse {
  saved: false;
  drafts: FormDraft[];
  modelProvider?: string;
  modelName?: string;
}

function apiBase(): string {
  return (import.meta.env.CLNCH_API_URL || import.meta.env.VITE_CLNCH_API_URL || "").replace(/\/$/, "");
}

export async function draftFormAnswers(input: {
  fields: DetectedField[];
  rawThoughts: string;
  pageText: string;
  sourceUrl?: string | null;
}): Promise<DraftResponse> {
  const base = apiBase();
  if (!base) {
    throw new Error("Set CLNCH_API_URL in desktop/.env to draft answers.");
  }
  const session = await getSession();
  if (!session?.access_token) {
    throw new Error("Sign in before drafting form answers.");
  }
  const response = await fetch(`${base}/api/forms/draft`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(input),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Draft failed (${response.status})`);
  }
  return payload as DraftResponse;
}

/** Local fallback used when the API is unavailable. Never invents facts. */
export function draftLocally(input: {
  fields: DetectedField[];
  rawThoughts: string;
  profileName?: string | null;
  profileEmail?: string | null;
}): FormDraft[] {
  const thoughts = input.rawThoughts.trim();
  return input.fields.map((field) => {
    const label = field.label.toLowerCase();
    if (field.kind === "password" || field.kind === "payment" || field.kind === "id") {
      return {
        fieldId: field.id,
        label: field.label,
        value: "",
        sources: [],
        needsYourInput: true,
        refused: true,
        refuseReason: "CLNCH will not fill password, payment, or ID fields.",
      };
    }
    if (label.includes("email") && input.profileEmail) {
      return {
        fieldId: field.id,
        label: field.label,
        value: input.profileEmail,
        sources: [{ kind: "profile", quote: input.profileEmail }],
        needsYourInput: false,
        refused: false,
      };
    }
    if ((label.includes("name") || label.includes("full name")) && input.profileName) {
      return {
        fieldId: field.id,
        label: field.label,
        value: input.profileName,
        sources: [{ kind: "profile", quote: input.profileName }],
        needsYourInput: false,
        refused: false,
      };
    }
    const thoughtsFitField =
      label.includes("why") ||
      label.includes("tell us") ||
      label.includes("personal statement") ||
      label.includes("cover letter") ||
      (label.includes("salary") && /\b(salary|compensation|pay)\b/i.test(thoughts));
    if (thoughts && thoughtsFitField) {
      return {
        fieldId: field.id,
        label: field.label,
        value: thoughts,
        sources: [{ kind: "thoughts", quote: thoughts.slice(0, 180) }],
        needsYourInput: false,
        refused: false,
      };
    }
    return {
      fieldId: field.id,
      label: field.label,
      value: "",
      sources: [],
      needsYourInput: true,
      refused: false,
    };
  });
}
