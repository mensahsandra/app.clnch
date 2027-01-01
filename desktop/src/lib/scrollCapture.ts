export const MAX_SCROLL_STEPS = 8;
export const MIN_NEW_CHARS = 12;

export type ScrollStopReason =
  | "user-stop"
  | "user-input"
  | "max-steps"
  | "no-new-text"
  | "max-chars"
  | "error";

export interface ScrollProgress {
  step: number;
  maxSteps: number;
  chars: number;
  stopped: boolean;
  reason?: ScrollStopReason;
}

export function normalizeLine(line: string): string {
  return line.trim().replace(/\s+/g, " ").toLowerCase();
}

function overlapLen(existing: string[], incoming: string[]): number {
  const max = Math.min(existing.length, incoming.length, 24);
  for (let size = max; size >= 1; size -= 1) {
    const tail = existing.slice(existing.length - size);
    const head = incoming.slice(0, size);
    if (tail.every((line, index) => normalizeLine(line) === normalizeLine(head[index] ?? ""))) {
      return size;
    }
  }
  return 0;
}

/** Stitch overlapping capture chunks and drop repeated lines from scrolling. */
export function stitchTextChunks(chunks: string[]): string {
  const lines: string[] = [];
  for (const chunk of chunks) {
    const incoming = chunk
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      lines.push(...incoming);
      continue;
    }
    const overlap = overlapLen(lines, incoming);
    lines.push(...incoming.slice(overlap));
  }
  return lines.join("\n");
}

export function newUniqueChars(previous: string, next: string): number {
  const prev = new Set(previous.split(/\r?\n/).map(normalizeLine).filter(Boolean));
  return next
    .split(/\r?\n/)
    .map(normalizeLine)
    .filter((line) => line && !prev.has(line))
    .reduce((sum, line) => sum + line.length, 0);
}

export function shouldStopScroll(input: {
  step: number;
  maxSteps?: number;
  userStopped?: boolean;
  userInput?: boolean;
  previousText: string;
  nextText: string;
  maxChars?: number;
}): { stop: boolean; reason?: ScrollStopReason } {
  if (input.userStopped) return { stop: true, reason: "user-stop" };
  if (input.userInput) return { stop: true, reason: "user-input" };
  const maxSteps = input.maxSteps ?? MAX_SCROLL_STEPS;
  if (input.step >= maxSteps) return { stop: true, reason: "max-steps" };
  const maxChars = input.maxChars ?? 24_000;
  if (input.nextText.length >= maxChars) return { stop: true, reason: "max-chars" };
  if (newUniqueChars(input.previousText, input.nextText) < MIN_NEW_CHARS) {
    return { stop: true, reason: "no-new-text" };
  }
  return { stop: false };
}
