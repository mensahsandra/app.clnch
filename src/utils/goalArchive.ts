import type { CardToneValue } from './cardPalettes';

export type GoalTone = CardToneValue;
export type GoalIconKind =
  | 'grad'
  | 'briefcase'
  | 'layers'
  | 'mail'
  | 'target'
  | 'compass'
  | 'book'
  | 'pen';

export interface GoalCustomization {
  title?: string;
  subtitle?: string;
  tone?: GoalTone;
  iconKind?: GoalIconKind;
}

export interface ArchivedGoalEntry {
  id: string;
  title: string;
  subtitle?: string;
  archivedAt: string;
}

export interface ArchivedAttentionEntry {
  id: string;
  title: string;
  subtitle?: string;
  archivedAt: string;
}

const ARCHIVED_GOALS_PREFIX = 'clnch_archived_goals_';
const GOAL_CUSTOMIZATIONS_PREFIX = 'clnch_goal_customizations_';
const ARCHIVED_ATTENTION_PREFIX = 'clnch_archived_attention_';
const ATTENTION_COLORS_PREFIX = 'clnch_attention_colors_';

export const GOALS_ARCHIVE_EVENT = 'clnch-archived-goals-updated';
export const GOALS_CUSTOMIZE_EVENT = 'clnch-goal-customizations-updated';
export const ATTENTION_ARCHIVE_EVENT = 'clnch-archived-attention-updated';
export const ATTENTION_COLOR_EVENT = 'clnch-attention-colors-updated';

function getStorageKey(userId?: string): string {
  return `${ARCHIVED_GOALS_PREFIX}${userId || 'guest'}`;
}

function getCustomizationsKey(userId?: string): string {
  return `${GOAL_CUSTOMIZATIONS_PREFIX}${userId || 'guest'}`;
}

function getArchivedAttentionKey(userId?: string): string {
  return `${ARCHIVED_ATTENTION_PREFIX}${userId || 'guest'}`;
}

function getAttentionColorsKey(userId?: string): string {
  return `${ATTENTION_COLORS_PREFIX}${userId || 'guest'}`;
}

export function getArchivedGoals(userId?: string): ArchivedGoalEntry[] {
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function archiveGoalEntry(
  userId: string | undefined,
  entry: Omit<ArchivedGoalEntry, 'archivedAt'>
): ArchivedGoalEntry[] {
  const current = getArchivedGoals(userId);
  const exists = current.some(
    (g) => g.id === entry.id || g.title.toLowerCase() === entry.title.toLowerCase()
  );
  if (exists) return current;

  const updated: ArchivedGoalEntry[] = [
    { ...entry, archivedAt: new Date().toISOString() },
    ...current,
  ];
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent(GOALS_ARCHIVE_EVENT));
  } catch {
    /* ignore storage quota errors */
  }
  return updated;
}

export function restoreArchivedGoal(
  userId: string | undefined,
  goalIdOrTitle: string
): ArchivedGoalEntry[] {
  const current = getArchivedGoals(userId);
  const updated = current.filter(
    (g) => g.id !== goalIdOrTitle && g.title.toLowerCase() !== goalIdOrTitle.toLowerCase()
  );
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent(GOALS_ARCHIVE_EVENT));
  } catch {
    /* ignore */
  }
  return updated;
}

export function getGoalCustomizations(
  userId?: string
): Record<string, GoalCustomization> {
  try {
    const raw = localStorage.getItem(getCustomizationsKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function saveGoalCustomization(
  userId: string | undefined,
  goalId: string,
  patch: GoalCustomization
): Record<string, GoalCustomization> {
  const current = getGoalCustomizations(userId);
  const existing = current[goalId] || {};
  const nextEntry: GoalCustomization = {
    ...existing,
    ...patch,
  };
  if (typeof nextEntry.title === 'string') {
    const trimmed = nextEntry.title.trim();
    if (trimmed) nextEntry.title = trimmed;
    else delete nextEntry.title;
  }
  if (typeof nextEntry.subtitle === 'string') {
    const trimmedSub = nextEntry.subtitle.trim();
    if (trimmedSub) nextEntry.subtitle = trimmedSub;
    else delete nextEntry.subtitle;
  }

  const updated: Record<string, GoalCustomization> = {
    ...current,
    [goalId]: nextEntry,
  };

  try {
    localStorage.setItem(getCustomizationsKey(userId), JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent(GOALS_CUSTOMIZE_EVENT));
  } catch {
    /* ignore storage quota errors */
  }
  return updated;
}

export function getArchivedAttentionItems(userId?: string): ArchivedAttentionEntry[] {
  try {
    const raw = localStorage.getItem(getArchivedAttentionKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function archiveAttentionEntry(
  userId: string | undefined,
  entry: Omit<ArchivedAttentionEntry, 'archivedAt'>
): ArchivedAttentionEntry[] {
  const current = getArchivedAttentionItems(userId);
  const exists = current.some((item) => item.id === entry.id);
  if (exists) return current;

  const updated: ArchivedAttentionEntry[] = [
    { ...entry, archivedAt: new Date().toISOString() },
    ...current,
  ];
  try {
    localStorage.setItem(getArchivedAttentionKey(userId), JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent(ATTENTION_ARCHIVE_EVENT));
  } catch {
    /* ignore */
  }
  return updated;
}

export function restoreArchivedAttentionItem(
  userId: string | undefined,
  itemId: string
): ArchivedAttentionEntry[] {
  const current = getArchivedAttentionItems(userId);
  const updated = current.filter((item) => item.id !== itemId);
  try {
    localStorage.setItem(getArchivedAttentionKey(userId), JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent(ATTENTION_ARCHIVE_EVENT));
  } catch {
    /* ignore */
  }
  return updated;
}

export function getAttentionColors(userId?: string): Record<string, GoalTone> {
  try {
    const raw = localStorage.getItem(getAttentionColorsKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function saveAttentionColor(
  userId: string | undefined,
  itemId: string,
  tone: GoalTone
): Record<string, GoalTone> {
  const current = getAttentionColors(userId);
  const updated: Record<string, GoalTone> = {
    ...current,
    [itemId]: tone,
  };
  try {
    localStorage.setItem(getAttentionColorsKey(userId), JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent(ATTENTION_COLOR_EVENT));
  } catch {
    /* ignore */
  }
  return updated;
}
