import type { ApplicationSession, Opportunity } from '../types';

export type TrackingStage = 'considering' | 'preparing' | 'applied';

export interface TrackedOpportunityEntry {
  opportunityId: string;
  stage: TrackingStage;
  trackedAt: string;
  updatedAt: string;
  appliedConfirmedAt?: string;
  nextStep?: string;
  completedRequirements?: number[];
}

export interface ResolvedNextStep {
  label: string;
  detail?: string;
  to: string;
  kind: 'custom' | 'checklist' | 'session';
}

const TRACKING_STORAGE_PREFIX = 'clnch_tracking_v1_';
export const TRACKING_UPDATED_EVENT = 'clnch-tracking-updated';

function getStorageKey(userId?: string): string {
  return `${TRACKING_STORAGE_PREFIX}${userId || 'guest'}`;
}

export function getTrackedMap(userId?: string): Record<string, TrackedOpportunityEntry> {
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

function persistTrackedMap(userId: string | undefined, nextMap: Record<string, TrackedOpportunityEntry>) {
  try {
    localStorage.setItem(getStorageKey(userId), JSON.stringify(nextMap));
    window.dispatchEvent(new CustomEvent(TRACKING_UPDATED_EVENT));
  } catch {
    /* ignore storage quota errors */
  }
}

export function getTrackedEntry(
  userId: string | undefined,
  opportunityId: string
): TrackedOpportunityEntry | undefined {
  return getTrackedMap(userId)[opportunityId];
}

export function startTrackingOpportunity(
  userId: string | undefined,
  opportunityId: string,
  initial: Partial<Pick<TrackedOpportunityEntry, 'stage' | 'nextStep'>> = {}
): Record<string, TrackedOpportunityEntry> {
  const current = getTrackedMap(userId);
  const existing = current[opportunityId];
  const now = new Date().toISOString();

  const nextEntry: TrackedOpportunityEntry = existing
    ? {
        ...existing,
        stage: initial.stage ?? existing.stage,
        nextStep: initial.nextStep !== undefined ? initial.nextStep : existing.nextStep,
        updatedAt: now,
      }
    : {
        opportunityId,
        stage: initial.stage ?? 'considering',
        trackedAt: now,
        updatedAt: now,
        nextStep: initial.nextStep,
        completedRequirements: [],
      };

  const updated = {
    ...current,
    [opportunityId]: nextEntry,
  };
  persistTrackedMap(userId, updated);
  return updated;
}

export function updateTrackingStage(
  userId: string | undefined,
  opportunityId: string,
  stage: TrackingStage
): Record<string, TrackedOpportunityEntry> {
  const current = getTrackedMap(userId);
  const now = new Date().toISOString();
  const existing = current[opportunityId];

  const nextEntry: TrackedOpportunityEntry = {
    opportunityId,
    stage,
    trackedAt: existing?.trackedAt || now,
    updatedAt: now,
    appliedConfirmedAt:
      stage === 'applied' ? existing?.appliedConfirmedAt || now : existing?.appliedConfirmedAt,
    nextStep: existing?.nextStep,
    completedRequirements: existing?.completedRequirements || [],
  };

  const updated = {
    ...current,
    [opportunityId]: nextEntry,
  };
  persistTrackedMap(userId, updated);
  return updated;
}

export function updateTrackingNextStep(
  userId: string | undefined,
  opportunityId: string,
  nextStep: string
): Record<string, TrackedOpportunityEntry> {
  const current = getTrackedMap(userId);
  const existing = current[opportunityId];
  if (!existing) return current;

  const trimmed = nextStep.trim();
  const updated: Record<string, TrackedOpportunityEntry> = {
    ...current,
    [opportunityId]: {
      ...existing,
      nextStep: trimmed || undefined,
      updatedAt: new Date().toISOString(),
    },
  };
  persistTrackedMap(userId, updated);
  return updated;
}

export function toggleTrackedRequirement(
  userId: string | undefined,
  opportunityId: string,
  reqIndex: number
): Record<string, TrackedOpportunityEntry> {
  const current = getTrackedMap(userId);
  const existing = current[opportunityId];
  if (!existing) return current;

  const prevDone = existing.completedRequirements || [];
  const nextDone = prevDone.includes(reqIndex)
    ? prevDone.filter((i) => i !== reqIndex)
    : [...prevDone, reqIndex];

  const updated: Record<string, TrackedOpportunityEntry> = {
    ...current,
    [opportunityId]: {
      ...existing,
      completedRequirements: nextDone,
      updatedAt: new Date().toISOString(),
    },
  };
  persistTrackedMap(userId, updated);
  return updated;
}

export function stopTrackingOpportunity(
  userId: string | undefined,
  opportunityId: string
): Record<string, TrackedOpportunityEntry> {
  const current = getTrackedMap(userId);
  if (!current[opportunityId]) return current;
  const updated = { ...current };
  delete updated[opportunityId];
  persistTrackedMap(userId, updated);
  return updated;
}

export const TRACKING_STAGE_LABELS: Record<TrackingStage, string> = {
  considering: 'Considering',
  preparing: 'Preparing',
  applied: 'Applied',
};

export function getDeadlineDiffDays(deadline?: string): number | null {
  if (!deadline) return null;
  const parsed = Date.parse(deadline);
  if (Number.isNaN(parsed)) return null;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(parsed);
  const targetDay = new Date(target.getFullYear(), target.getMonth(), target.getDate());
  return Math.round((targetDay.getTime() - today.getTime()) / 86400000);
}

export function isApproachingDeadline(opp: Opportunity, withinDays = 14): boolean {
  const diff = getDeadlineDiffDays(opp.deadline);
  if (diff === null) return false;
  return diff >= -1 && diff <= withinDays;
}

export function resolveOpportunityNextStep(
  opp: Opportunity,
  trackedEntry?: TrackedOpportunityEntry,
  sessions: ApplicationSession[] = []
): ResolvedNextStep | null {
  const custom = trackedEntry?.nextStep?.trim();
  if (custom) {
    return {
      label: custom,
      to: `/found?q=${encodeURIComponent(opp.title)}`,
      kind: 'custom',
    };
  }

  if (opp.requirements && opp.requirements.length > 0) {
    const doneSet = new Set(trackedEntry?.completedRequirements || []);
    const nextIdx = opp.requirements.findIndex((_, idx) => !doneSet.has(idx));
    if (nextIdx >= 0) {
      return {
        label: opp.requirements[nextIdx],
        detail: `Requirement ${nextIdx + 1} of ${opp.requirements.length}`,
        to: `/found?q=${encodeURIComponent(opp.title)}`,
        kind: 'checklist',
      };
    }
  }

  const linkedSession = sessions.find(
    (s) =>
      s.opportunity_id === opp.id ||
      s.opportunity_title.trim().toLowerCase() === opp.title.trim().toLowerCase()
  );
  if (linkedSession) {
    return {
      label: `Continue thread: ${linkedSession.opportunity_title}`,
      to: `/chat/${linkedSession.id}`,
      kind: 'session',
    };
  }

  return null;
}
