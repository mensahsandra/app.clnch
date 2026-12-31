import type { DockEdge, SavedItem } from "./types";

const PREFS_KEY = "clnch.desktop.prefs.v1";
const ITEMS_KEY = "clnch.desktop.localItems.v1";

export interface DesktopPrefs {
  edge: DockEdge;
  expanded: boolean;
  pinned: boolean;
}

const DEFAULT_PREFS: DesktopPrefs = {
  edge: "right",
  expanded: false,
  pinned: false,
};

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

async function storeGet<T>(key: string): Promise<T | null> {
  if (!isTauri()) return null;
  try {
    const { load } = await import("@tauri-apps/plugin-store");
    const store = await load("clnch-desktop.json", { autoSave: true, defaults: {} });
    const value = await store.get<T>(key);
    return value ?? null;
  } catch {
    return null;
  }
}

async function storeSet(key: string, value: unknown): Promise<void> {
  if (!isTauri()) return;
  try {
    const { load } = await import("@tauri-apps/plugin-store");
    const store = await load("clnch-desktop.json", { autoSave: true, defaults: {} });
    await store.set(key, value);
    await store.save();
  } catch {
    /* localStorage remains the fallback */
  }
}

export async function loadPrefs(): Promise<DesktopPrefs> {
  const fromStore = await storeGet<DesktopPrefs>("prefs");
  if (fromStore?.edge) return { ...DEFAULT_PREFS, ...fromStore };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as DesktopPrefs) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export async function savePrefs(prefs: DesktopPrefs): Promise<void> {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  await storeSet("prefs", prefs);
}

export function loadLocalItems(): SavedItem[] {
  try {
    const raw = localStorage.getItem(ITEMS_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as SavedItem[];
  } catch {
    return [];
  }
}

export function saveLocalItems(items: SavedItem[]): void {
  localStorage.setItem(ITEMS_KEY, JSON.stringify(items.slice(0, 100)));
}
