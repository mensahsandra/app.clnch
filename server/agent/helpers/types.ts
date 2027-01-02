export const HELPER_IDS = ['jobs', 'scholarships', 'funding', 'interview', 'direct'] as const;
export type HelperId = (typeof HELPER_IDS)[number];

export const HANDOFF_STATUSES = ['queued', 'working', 'waiting_on_user', 'done', 'canceled'] as const;
export type HandoffStatus = (typeof HANDOFF_STATUSES)[number];

export interface HelperRoute {
  helper: HelperId | 'ask_user';
  confidence: number;
  reason: string;
  modelProvider?: string;
  modelName?: string;
}

export interface HelperTurnInput {
  inquiry: string;
  userId: string;
  sessionId: string;
  userProfile?: Record<string, unknown>;
  conversationHistory?: Array<{ role: string; content: string }>;
}

export interface HelperConfirmCard {
  kind: 'save_opportunity' | 'save_story' | 'run_handoff';
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  requiresReason: true;
}

export interface HelperTurnResult {
  helper: HelperId | 'ask_user';
  reason: string;
  confidence: number;
  responseMessage: string;
  confirmCard?: HelperConfirmCard;
  handoffId?: string;
  sources: Array<{ label: string; url?: string; date?: string; why: string }>;
  needsUserInput: boolean;
}

export interface HandoffRecord {
  id: string;
  user_id: string;
  from_helper: string;
  to_helper: string;
  payload: Record<string, unknown>;
  context_refs: Record<string, unknown>;
  reason: string;
  status: HandoffStatus;
  result?: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface StoryRecord {
  id: string;
  user_id: string;
  title: string;
  situation: string | null;
  task: string | null;
  action: string | null;
  result: string | null;
  profile_fact_refs: unknown[];
  confirmed: boolean;
  user_reason: string | null;
}
