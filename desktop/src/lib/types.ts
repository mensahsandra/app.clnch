export type DockEdge = "left" | "right" | "top" | "bottom";

export type ClipboardKind = "text" | "image";

export interface ClipboardPayload {
  kind: ClipboardKind;
  text: string | null;
  hasImage: boolean;
  charCount: number;
  capturedAtMs: number;
}

export interface SavedItem {
  id: string;
  content: string;
  reason: string;
  source: string;
  created_at: string;
  user_id: string | null;
  tags: string[];
  synced: boolean;
}

export interface RuleClassification {
  matched: boolean;
  kind:
    | "url"
    | "opportunity"
    | "deadline"
    | "task"
    | "email"
    | "code"
    | "image"
    | "secret"
    | "none";
  suggestedReason: string;
  tags: string[];
  isSecret: boolean;
  secretLabels: string[];
}

export interface PendingCapture {
  content: string;
  source: "clipboard" | "manual" | "screen";
  classification: RuleClassification;
  sensitiveOverride: boolean;
  thumbnailDataUrl?: string | null;
  windowTitle?: string;
  appName?: string;
  sourceUrl?: string | null;
  capturedAt?: string;
  persistUntilDecision?: boolean;
}
