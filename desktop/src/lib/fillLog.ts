import type { FillLogEntry } from "./fillGate";

const KEY = "clnch.desktop.fillLog.v1";

export function loadFillLog(): FillLogEntry[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return [];
    return JSON.parse(raw) as FillLogEntry[];
  } catch {
    return [];
  }
}

export function appendFillLog(entries: FillLogEntry[]): FillLogEntry[] {
  const next = [...entries, ...loadFillLog()].slice(0, 100);
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}
