export type FieldKind = "text" | "textarea" | "password" | "payment" | "id" | "select";

export interface DetectedField {
  id: string;
  label: string;
  kind: FieldKind;
  role?: string;
  currentValue?: string;
}

export interface ProvenanceSource {
  kind: "profile" | "memory" | "item" | "evaluation" | "thoughts" | "page" | "opportunity";
  id?: string;
  quote: string;
}

export type DraftDecision = "pending" | "accepted" | "rejected";

export interface FieldDraft {
  fieldId: string;
  label: string;
  value: string;
  sources: ProvenanceSource[];
  needsYourInput: boolean;
  refused: boolean;
  refuseReason?: string;
  decision: DraftDecision;
  edited: boolean;
}

export interface FillLogEntry {
  fieldLabel: string;
  valueHash: string;
  value?: string;
  sourcePage: string;
  filledAt: string;
  method: string;
}

export interface FillSession {
  fields: DetectedField[];
  drafts: FieldDraft[];
  filled: FillLogEntry[];
  submitted: false;
}

const REFUSED_RE =
  /\b(password|passwd|passcode|otp|one[-\s]?time|cvv|cvc|card number|credit card|debit card|iban|routing number|account number|ssn|social security|passport|national id|pin code|security code)\b/i;

const OPEN_ENDED_RE =
  /\b(why (this|the) (role|job|company|program)|cover letter|personal statement|tell us about|describe|salary|compensation|demographic|gender|race|ethnicity|disability|veteran|motivation)\b/i;

export function classifyField(label: string, kindHint?: string): Pick<DetectedField, "kind"> & {
  refused: boolean;
  openEnded: boolean;
} {
  const hay = `${label} ${kindHint ?? ""}`;
  if (kindHint === "password" || /\bpassword\b/i.test(hay)) {
    return { kind: "password", refused: true, openEnded: false };
  }
  if (/\b(card|cvv|cvc|iban|payment|routing)\b/i.test(hay)) {
    return { kind: "payment", refused: true, openEnded: false };
  }
  if (/\b(ssn|social security|passport|national id)\b/i.test(hay)) {
    return { kind: "id", refused: true, openEnded: false };
  }
  const refused = REFUSED_RE.test(hay);
  const openEnded = OPEN_ENDED_RE.test(hay) || kindHint === "textarea";
  return {
    kind: openEnded ? "textarea" : "text",
    refused,
    openEnded,
  };
}

export function fieldIsRefused(field: DetectedField): boolean {
  return classifyField(field.label, field.kind).refused || field.kind === "password" || field.kind === "payment" || field.kind === "id";
}

export function thoughtsRequired(field: DetectedField): boolean {
  const classified = classifyField(field.label, field.kind);
  return classified.openEnded || classified.refused;
}

export function createFillSession(fields: DetectedField[]): FillSession {
  return {
    fields,
    drafts: fields.map((field) => ({
      fieldId: field.id,
      label: field.label,
      value: "",
      sources: [],
      needsYourInput: true,
      refused: fieldIsRefused(field),
      refuseReason: fieldIsRefused(field) ? "CLNCH will not fill password, payment, or ID fields." : undefined,
      decision: "pending",
      edited: false,
    })),
    filled: [],
    submitted: false,
  };
}

export function applyServerDrafts(
  session: FillSession,
  drafts: Array<{
    fieldId: string;
    value: string;
    sources: ProvenanceSource[];
    needsYourInput: boolean;
    refused?: boolean;
    refuseReason?: string;
  }>,
): FillSession {
  const byId = new Map(drafts.map((draft) => [draft.fieldId, draft]));
  return {
    ...session,
    drafts: session.drafts.map((draft) => {
      const incoming = byId.get(draft.fieldId);
      if (!incoming) return draft;
      const refused = draft.refused || Boolean(incoming.refused);
      const sources = incoming.sources.filter((source) => source.quote.trim());
      const hasValue = Boolean(incoming.value.trim());
      const provenanceOk = !hasValue || sources.length > 0;
      return {
        ...draft,
        value: refused || !provenanceOk ? "" : incoming.value,
        sources: provenanceOk ? sources : [],
        needsYourInput: refused || incoming.needsYourInput || !provenanceOk || !hasValue,
        refused,
        refuseReason: refused
          ? incoming.refuseReason || draft.refuseReason || "CLNCH will not fill this field."
          : undefined,
        decision: "pending",
        edited: false,
      };
    }),
  };
}

export function editDraft(session: FillSession, fieldId: string, value: string): FillSession {
  return {
    ...session,
    drafts: session.drafts.map((draft) =>
      draft.fieldId === fieldId
        ? {
            ...draft,
            value,
            edited: true,
            needsYourInput: !value.trim(),
            sources: draft.sources.length
              ? draft.sources
              : [{ kind: "thoughts", quote: "Edited by you" }],
            decision: "pending",
          }
        : draft,
    ),
  };
}

export function rejectDraft(session: FillSession, fieldId: string): FillSession {
  return {
    ...session,
    drafts: session.drafts.map((draft) =>
      draft.fieldId === fieldId ? { ...draft, decision: "rejected" } : draft,
    ),
  };
}

export function canAcceptDraft(draft: FieldDraft): boolean {
  if (draft.refused) return false;
  if (draft.decision === "rejected") return false;
  if (!draft.value.trim()) return false;
  if (draft.needsYourInput && !draft.edited) return false;
  if (draft.sources.length === 0) return false;
  return true;
}

export function acceptDraft(session: FillSession, fieldId: string): FillSession {
  return {
    ...session,
    drafts: session.drafts.map((draft) => {
      if (draft.fieldId !== fieldId) return draft;
      if (!canAcceptDraft(draft)) return draft;
      return { ...draft, decision: "accepted" };
    }),
  };
}

export function acceptAllReviewed(session: FillSession): FillSession {
  return {
    ...session,
    drafts: session.drafts.map((draft) =>
      canAcceptDraft(draft) ? { ...draft, decision: "accepted" } : draft,
    ),
  };
}

export function hashValue(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

export interface FillAdapter {
  fill: (field: DetectedField, value: string) => Promise<{ method: string; instruction: string }>;
  submit?: () => Promise<void>;
}

/**
 * Fill only accepted drafts. Never submits. Refused fields stay empty.
 */
export async function fillAcceptedFields(
  session: FillSession,
  adapter: FillAdapter,
  options: { sourcePage: string; storePlaintext?: boolean },
): Promise<FillSession> {
  const filled = [...session.filled];
  for (const draft of session.drafts) {
    if (draft.decision !== "accepted") continue;
    const field = session.fields.find((item) => item.id === draft.fieldId);
    if (!field) continue;
    if (fieldIsRefused(field) || draft.refused) continue;
    const result = await adapter.fill(field, draft.value);
    filled.push({
      fieldLabel: field.label,
      valueHash: hashValue(draft.value),
      value: options.storePlaintext ? draft.value : undefined,
      sourcePage: options.sourcePage,
      filledAt: new Date().toISOString(),
      method: result.method,
    });
  }
  return { ...session, filled, submitted: false };
}

export function summarizeFilled(session: FillSession): string[] {
  return session.filled.map((entry) => `${entry.fieldLabel} · ${entry.method} · ${entry.filledAt}`);
}
