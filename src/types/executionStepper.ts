export type AgentStepStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'needs_review'
  | 'failed'
  | 'skipped';

export interface AgentStepEvidenceSource {
  label: string;
  url?: string;
  note?: string;
}

export interface AgentStepExtractedField {
  label: string;
  value: string;
}

export interface AgentStepLogDetails {
  /** Model or tool identifier used for this step */
  toolOrModel: string;
  /** ISO timestamp or formatted local time when step started/updated */
  timestamp: string;
  /** 1-2 sentence plain-English outcome summary */
  summary: string;
  /** Grounded links, pages, or profile records referenced */
  sources?: AgentStepEvidenceSource[];
  /** Key structured fields extracted or verified */
  extractedFields?: AgentStepExtractedField[];
  /** Contradictions, requirement conflicts, or missing profile/opportunity details */
  conflictsOrMissing?: string[];
  /** Match / confidence assessment notes */
  confidenceNote?: string;
  /** Skill, experience, or requirement gaps to watch */
  gapsToWatch?: string[];
  /** Optional raw trace payload (hidden behind a nested toggle) */
  rawTrace?: string | Record<string, unknown>;
}

export interface ExecutionStep {
  id: string;
  /** Concise, plain-English verb-first action label */
  label: string;
  status: AgentStepStatus;
  /** Elapsed time in milliseconds (ticks live while running) */
  durationMs: number;
  /** Timestamp (ms epoch) when active execution began; optional helper for live timers */
  startedAtMs?: number;
  /** Nested child steps connected via vertical timeline track */
  children?: ExecutionStep[];
  /** Rich log details revealed only when row is expanded */
  details?: AgentStepLogDetails;
}

export type ChatStreamingState = 'idle' | 'streaming' | 'settled' | 'error';

export interface AssistantAvatarState {
  isStreaming: boolean;
  streamingState?: ChatStreamingState;
}

export interface ExecutionScenario {
  id: string;
  title: string;
  subtitle: string;
  steps: ExecutionStep[];
}
