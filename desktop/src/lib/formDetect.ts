import { classifyField, type DetectedField, type FieldKind } from "./fillGate";

const QUESTION_RE = /^(.*\?)\s*$/;
const LABEL_RE = /^([A-Za-z][A-Za-z0-9 /()'’-]{1,60})\s*[:*]\s*(.*)$/;

function kindFrom(label: string, hint?: string): FieldKind {
  return classifyField(label, hint).kind;
}

export function detectFieldsFromText(pageText: string): DetectedField[] {
  const fields: DetectedField[] = [];
  const seen = new Set<string>();
  const lines = pageText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

  const push = (label: string, hint?: string, currentValue?: string) => {
    const clean = label.replace(/\s+/g, " ").trim();
    if (clean.length < 2) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    fields.push({
      id: `ocr-${fields.length + 1}`,
      label: clean,
      kind: kindFrom(clean, hint),
      currentValue,
    });
  };

  for (const line of lines) {
    if (QUESTION_RE.test(line) && line.length < 180) {
      push(line, line.length > 40 ? "textarea" : "text");
      continue;
    }
    const labeled = line.match(LABEL_RE);
    if (labeled) {
      push(labeled[1], undefined, labeled[2] || undefined);
    }
  }

  return fields.slice(0, 40);
}

export function mergeDetectedFields(
  accessibility: Array<{ id: string; label: string; kind: string; role?: string; value?: string }>,
  ocrFields: DetectedField[],
): DetectedField[] {
  if (accessibility.length > 0) {
    return accessibility.map((field, index) => ({
      id: field.id || `a11y-${index + 1}`,
      label: field.label,
      kind: kindFrom(field.label, field.kind),
      role: field.role,
      currentValue: field.value,
    }));
  }
  return ocrFields;
}

export function commandIntent(text: string): "capture" | "fill" | null {
  const normalized = text.trim().toLowerCase().replace(/[.!?]+$/, "");
  if (normalized === "capture this" || normalized === "capture") return "capture";
  if (
    normalized === "help me fill this" ||
    normalized === "help me fill this form" ||
    normalized === "fill this"
  ) {
    return "fill";
  }
  return null;
}
