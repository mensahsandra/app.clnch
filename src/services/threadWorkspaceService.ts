import type { InquiryStage } from '../types';
import { getSessionMetadata, saveSessionMetadata } from './sessionService';

export type ThreadWorkStatus = 'exploring' | 'in_progress' | 'prepared' | 'submitted' | 'paused';

export interface ThreadDecisionItem {
  id: string;
  title: string;
  rationale?: string;
  outcome: 'decided' | 'open' | 'revisit';
  createdAt: string;
}

export interface ThreadNextStepItem {
  id: string;
  label: string;
  completed: boolean;
  dueLabel?: string;
  createdAt: string;
}

export interface ThreadNoteEntry {
  id: string;
  title: string;
  body: string;
  updatedAt: string;
}

export interface ThreadWorkspaceState {
  status: ThreadWorkStatus;
  completedSteps: number[];
  activeStep: number; // 1..4
  notes: ThreadNoteEntry[];
  decisions: ThreadDecisionItem[];
  nextSteps: ThreadNextStepItem[];
  customDescription?: string;
}

const THREAD_STATE_PREFIX = 'clnch_thread_workspace_v1:';

function scopeKey(userId?: string | null): string {
  return userId && userId.trim() ? userId.trim() : 'anon';
}

function readAllThreadStates(userId?: string | null): Record<string, ThreadWorkspaceState> {
  try {
    const raw = window.localStorage.getItem(`${THREAD_STATE_PREFIX}${scopeKey(userId)}`);
    return raw ? (JSON.parse(raw) as Record<string, ThreadWorkspaceState>) : {};
  } catch {
    return {};
  }
}

function writeAllThreadStates(
  userId: string | null | undefined,
  map: Record<string, ThreadWorkspaceState>
): void {
  try {
    window.localStorage.setItem(`${THREAD_STATE_PREFIX}${scopeKey(userId)}`, JSON.stringify(map));
  } catch {
    /* ignore quota errors */
  }
}

export function deriveStepFromStage(stage?: InquiryStage, oppStatus?: string): {
  activeStep: number;
  completedSteps: number[];
  status: ThreadWorkStatus;
} {
  if (oppStatus === 'applied' || oppStatus === 'shortlisted' || oppStatus === 'awarded') {
    return { activeStep: 4, completedSteps: [1, 2, 3], status: 'submitted' };
  }
  if (oppStatus === 'filed') {
    return { activeStep: 4, completedSteps: [1, 2, 3, 4], status: 'prepared' };
  }

  switch (stage) {
    case 'prepare':
      return { activeStep: 2, completedSteps: [1], status: 'in_progress' };
    case 'monitor':
    case 'act':
      return { activeStep: 3, completedSteps: [1, 2], status: 'in_progress' };
    case 'complete':
      return { activeStep: 4, completedSteps: [1, 2, 3], status: 'submitted' };
    case 'understand':
    case 'assess':
      return { activeStep: 2, completedSteps: [1], status: 'in_progress' };
    case 'inquiry':
    default:
      return { activeStep: 1, completedSteps: [], status: oppStatus === 'in_progress' ? 'in_progress' : 'exploring' };
  }
}

export function mapStepToInquiryStage(step: number): InquiryStage {
  if (step <= 1) return 'understand';
  if (step === 2) return 'prepare';
  if (step === 3) return 'act';
  return 'complete';
}

export function getThreadWorkspaceState(
  userId: string | null | undefined,
  threadId: string,
  defaults?: {
    sessionId?: string;
    stage?: InquiryStage;
    opportunityStatus?: string;
    requirements?: string[];
  }
): ThreadWorkspaceState {
  const all = readAllThreadStates(userId);
  const existing = all[threadId];
  if (existing) {
    return existing;
  }

  const sessionMeta = defaults?.sessionId ? getSessionMetadata(defaults.sessionId) : undefined;
  const derived = deriveStepFromStage(
    defaults?.stage || sessionMeta?.stage,
    defaults?.opportunityStatus
  );

  const initialNotes: ThreadNoteEntry[] = [];
  if (sessionMeta?.notes && sessionMeta.notes.trim()) {
    initialNotes.push({
      id: `note-init-${threadId}`,
      title: 'Workspace note',
      body: sessionMeta.notes.trim(),
      updatedAt: new Date().toISOString(),
    });
  }

  const initialNextSteps: ThreadNextStepItem[] = [];
  if (sessionMeta?.preparedActions && sessionMeta.preparedActions.length > 0) {
    sessionMeta.preparedActions.forEach((act, idx) => {
      initialNextSteps.push({
        id: `prep-${idx}-${act.id}`,
        label: act.title || act.description,
        completed: act.status === 'approved',
        createdAt: new Date().toISOString(),
      });
    });
  } else if (defaults?.requirements && defaults.requirements.length > 0) {
    defaults.requirements.slice(0, 6).forEach((req, idx) => {
      if (req && req.trim()) {
        initialNextSteps.push({
          id: `req-${idx}`,
          label: req.trim(),
          completed: false,
          createdAt: new Date().toISOString(),
        });
      }
    });
  }

  const initialDecisions: ThreadDecisionItem[] = [];
  if (sessionMeta?.assessment?.fit_rating) {
    initialDecisions.push({
      id: `assess-${threadId}`,
      title: `Fit assessment: ${sessionMeta.assessment.fit_rating}`,
      rationale: sessionMeta.assessment.summary,
      outcome: 'decided',
      createdAt: new Date().toISOString(),
    });
  }

  return {
    status: derived.status,
    completedSteps: derived.completedSteps,
    activeStep: derived.activeStep,
    notes: initialNotes,
    decisions: initialDecisions,
    nextSteps: initialNextSteps,
  };
}

export function saveThreadWorkspaceState(
  userId: string | null | undefined,
  threadId: string,
  nextState: ThreadWorkspaceState,
  sessionId?: string
): ThreadWorkspaceState {
  const all = readAllThreadStates(userId);
  all[threadId] = nextState;
  writeAllThreadStates(userId, all);

  if (sessionId) {
    const combinedNotes = nextState.notes
      .map((n) => (n.title ? `${n.title}: ${n.body}` : n.body))
      .join('\n\n');
    saveSessionMetadata(sessionId, {
      stage: mapStepToInquiryStage(nextState.activeStep),
      notes: combinedNotes || undefined,
    });
  }

  return nextState;
}
