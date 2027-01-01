import type { RuleClassification } from "./types";

const URL_RE = /\bhttps?:\/\/[^\s<>"']+/i;
const EMAIL_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i;
const DEADLINE_RE =
  /\b(deadline|due(?:\s+date)?|closes?(?:\s+on)?|submit(?:\s+by)?|expires?(?:\s+on)?|by\s+\d{1,2}[\/\-]\d{1,2}|\b(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2})\b/i;
const TASK_RE = /\b(todo|to-do|remind(?:er)?|follow[\s-]?up|action item|don't forget|do not forget)\b/i;
const OPPORTUNITY_RE =
  /\b(scholarship|grant|fellowship|internship|job opening|job posting|apply now|application|opportunity|hiring|vacancy|call for (?:papers|proposals)|rfp)\b/i;
const JOB_URL_RE =
  /\bhttps?:\/\/[^\s<>"']*(?:job|jobs|career|careers|greenhouse\.io|lever\.co|workday|scholarship|fellowship|intern)[^\s<>"']*/i;
const CODE_RE =
  /(```[\s\S]+```|^\s*(?:function|const|let|var|import|export|class|def|fn|pub\s+fn|SELECT|INSERT)\b|[{;}]\s*$)/m;

const SECRET_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: "private key", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { label: "jwt", re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
  { label: "github token", re: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/ },
  { label: "github pat", re: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { label: "openai-style key", re: /\bsk-[A-Za-z0-9]{20,}\b/ },
  { label: "aws access key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: "slack token", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { label: "password assignment", re: /\b(password|passwd|pwd|secret|api[_-]?key|token)\s*[:=]\s*\S+/i },
];

function shannonEntropy(value: string): number {
  if (!value) return 0;
  const counts = new Map<string, number>();
  for (const ch of value) {
    counts.set(ch, (counts.get(ch) ?? 0) + 1);
  }
  let entropy = 0;
  for (const count of counts.values()) {
    const p = count / value.length;
    entropy -= p * Math.log2(p);
  }
  return entropy;
}

function looksLikeHighEntropySecret(text: string): boolean {
  const compact = text.trim();
  if (compact.length < 32 || compact.length > 512) return false;
  if (/\s/.test(compact)) return false;
  if (URL_RE.test(compact) || EMAIL_RE.test(compact)) return false;
  const hasLower = /[a-z]/.test(compact);
  const hasUpper = /[A-Z]/.test(compact);
  const hasDigit = /\d/.test(compact);
  const hasSymbol = /[^A-Za-z0-9]/.test(compact);
  const classes = [hasLower, hasUpper, hasDigit, hasSymbol].filter(Boolean).length;
  if (classes < 3) return false;
  return shannonEntropy(compact) >= 4.0;
}

function looksLikeOtp(text: string): boolean {
  const compact = text.trim();
  // Standalone 4–8 digit codes are treated as OTP-like. Longer prose that
  // merely contains a year or a date is not.
  return /^\d{4,8}$/.test(compact);
}

export function detectSecrets(text: string): string[] {
  const labels: string[] = [];
  for (const pattern of SECRET_PATTERNS) {
    if (pattern.re.test(text)) labels.push(pattern.label);
  }
  if (looksLikeOtp(text)) labels.push("otp-like code");
  if (looksLikeHighEntropySecret(text)) labels.push("high-entropy secret");
  return labels;
}

function unique(tags: string[]): string[] {
  return [...new Set(tags)];
}

/**
 * Classify clipboard text with local keyword/regex rules.
 * Suggested reasons are templates the user can edit — they never invent facts
 * about the content beyond the matched category.
 */
export function classifyClipboard(text: string): RuleClassification {
  const content = text.trim();
  if (!content) {
    return {
      matched: false,
      kind: "none",
      suggestedReason: "",
      tags: [],
      isSecret: false,
      secretLabels: [],
    };
  }

  const secretLabels = detectSecrets(content);
  if (secretLabels.length > 0) {
    return {
      matched: true,
      kind: "secret",
      suggestedReason: "Saved after I confirmed this was not a secret",
      tags: ["sensitive"],
      isSecret: true,
      secretLabels,
    };
  }

  const tags: string[] = [];
  let kind: RuleClassification["kind"] = "none";
  let suggestedReason = "";

  if (URL_RE.test(content)) {
    kind = "url";
    suggestedReason = "Saved this link to revisit later";
    tags.push("link");
  }
  if (OPPORTUNITY_RE.test(content) || JOB_URL_RE.test(content)) {
    kind = kind === "none" || kind === "url" ? "opportunity" : kind;
    suggestedReason = "Saved this opportunity to review later";
    tags.push("opportunity");
  }
  if (DEADLINE_RE.test(content)) {
    kind = kind === "none" ? "deadline" : kind;
    if (!suggestedReason) suggestedReason = "Saved this deadline so I do not lose the date";
    tags.push("deadline");
  }
  if (TASK_RE.test(content)) {
    kind = kind === "none" ? "task" : kind;
    if (!suggestedReason) suggestedReason = "Saved this as a task to follow up on";
    tags.push("task");
  }
  if (EMAIL_RE.test(content)) {
    kind = kind === "none" ? "email" : kind;
    if (!suggestedReason) suggestedReason = "Saved this email address for later";
    tags.push("email");
  }
  if (CODE_RE.test(content)) {
    kind = kind === "none" ? "code" : kind;
    if (!suggestedReason) suggestedReason = "Saved this code snippet for later";
    tags.push("code");
  }

  const matched = kind !== "none";
  return {
    matched,
    kind,
    suggestedReason,
    tags: unique(tags),
    isSecret: false,
    secretLabels: [],
  };
}

/** Screen pages often contain a Password label. That is not a copied secret. */
export function classifyScreenCapture(text: string): RuleClassification {
  const base = classifyClipboard(text);
  if (!base.isSecret) {
    return {
      ...base,
      matched: true,
      tags: unique([...base.tags, "screen"]),
    };
  }
  const remaining = base.secretLabels.filter((label) => label !== "password assignment");
  if (remaining.length === 0) {
    const withoutPasswordLabel = classifyClipboard(text.replace(/\b(password|passwd|pwd)\b/gi, "credential-label"));
    return {
      ...withoutPasswordLabel,
      matched: true,
      isSecret: false,
      secretLabels: [],
      tags: unique([...withoutPasswordLabel.tags, "screen"]),
    };
  }
  return {
    ...base,
    tags: unique([...base.tags, "screen"]),
    secretLabels: remaining,
  };
}

export function classifyImage(): RuleClassification {
  return {
    matched: true,
    kind: "image",
    suggestedReason: "Saved this screenshot to inspect later",
    tags: ["screenshot"],
    isSecret: false,
    secretLabels: [],
  };
}

export function isOpportunityCapture(classification: RuleClassification, content: string): boolean {
  return (
    classification.kind === "opportunity" ||
    classification.tags.includes("opportunity") ||
    JOB_URL_RE.test(content)
  );
}

export function previewText(content: string, max = 180): string {
  const collapsed = content.replace(/\s+/g, " ").trim();
  if (collapsed.length <= max) return collapsed;
  return `${collapsed.slice(0, max - 1)}…`;
}
