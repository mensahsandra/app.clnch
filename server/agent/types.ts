import type {
  OpportunityContext,
  UserProfileContext,
  VoiceProfileContext,
  ConversationMessage,
  AssessmentResult,
} from '../context-builder';

export type { ConversationMessage };

export type CoreCapabilityName =
  | 'retrieve_web'
  | 'get_context'
  | 'get_profile'
  | 'assess_fit'
  | 'prepare_action'
  | 'request_approval';

export type InquiryLifecycleStage =
  | 'inquiry'
  | 'understand'
  | 'assess'
  | 'prepare'
  | 'monitor'
  | 'act'
  | 'complete';

export type ClnchTaskMode =
  | 'auto'
  | 'research'
  | 'find_opportunities'
  | 'find_people'
  | 'analyze'
  | 'create';

/**
 * Recognizable content categories.
 */
export type ContentCategory =
  | 'webpage'
  | 'portfolio'
  | 'company'
  | 'job'
  | 'scholarship'
  | 'fellowship'
  | 'grant'
  | 'accelerator'
  | 'university_programme'
  | 'research_opportunity'
  | 'research_paper'
  | 'article'
  | 'product'
  | 'contact_page'
  | 'application'
  | 'form'
  | 'document'
  | 'terms_policy'
  | 'image'
  | 'link'
  | 'unknown';

export interface ContentUnderstanding {
  category: ContentCategory;
  isOpportunity: boolean;
  title: string;
  summary: string;
  detectedIntent?: string;
  sourceUrl?: string;
  organization?: string;
  keyDetails?: Record<string, unknown>;
  confidence?: number;
}

export type ArtifactCategory = 'sources' | 'documents' | 'drafts' | 'research';

export interface Artifact {
  id: string;
  category: ArtifactCategory;
  title: string;
  type?: string;
  summary?: string;
  content?: string;
  url?: string;
  mimeType?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface ContextualSuggestedAction {
  id: string;
  label: string;
  query: string;
  type?: 'ask_query' | 'assess' | 'prepare' | 'open_url';
  variant?: 'primary' | 'secondary' | 'outline' | 'external';
  actionType?: 'status_change' | 'draft_answer' | 'application_step' | 'checklist_item';
  targetUrl?: string;
}

export interface ProgressEvent {
  stepNumber: number;
  statusText: string;
  timestamp: string;
}

/**
 * Small, explicit agent execution state machine.
 */
export type AgentExecutionStatus =
  | 'IDLE'
  | 'UNDERSTANDING'
  | 'PLANNING'
  | 'EXECUTING_TOOL'
  | 'WAITING_FOR_USER'
  | 'WAITING_FOR_APPROVAL'
  | 'COMPLETED'
  | 'FAILED';

export interface AgentInput {
  inquiry: string;
  sessionId?: string;
  userId?: string;
  accountId?: string;
  opportunityContext?: OpportunityContext;
  conversationHistory?: ConversationMessage[];
  userProfile?: UserProfileContext;
  voiceProfile?: VoiceProfileContext;
  currentStage?: InquiryLifecycleStage;
  taskMode?: ClnchTaskMode;
  parameters?: Record<string, unknown>;
  onProgress?: (event: ProgressEvent) => void;
  onToken?: (token: string) => void;
}

export interface AgentContext {
  sessionId: string;
  userId?: string;
  accountId?: string;
  opportunity?: OpportunityContext;
  userProfile?: UserProfileContext;
  voiceProfile?: VoiceProfileContext;
  conversationHistory: ConversationMessage[];
  currentStage: InquiryLifecycleStage;
  taskMode?: ClnchTaskMode;
  activeTaskId?: string;
  metadata: Record<string, unknown>;
  contentUnderstanding?: ContentUnderstanding;
  artifacts?: Artifact[];
}

export interface ToolInputSchemaField {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  description: string;
  required?: boolean;
}

export interface ToolInputSchema {
  fields: Record<string, ToolInputSchemaField>;
}

export interface ToolSecurityPolicy {
  requiresAuth: boolean;
  isMutation: boolean;
  requiresApproval: boolean;
  consequence?: string;
}

export interface ToolDefinition<TInput = Record<string, unknown>, TOutput = unknown> {
  name: string;
  description: string;
  schema: ToolInputSchema;
  security: ToolSecurityPolicy;
  validate?: (input: TInput) => { valid: boolean; error?: string };
  execute: (input: TInput, context: AgentContext) => Promise<ToolResult<TOutput>>;
}

export interface ToolResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
  metadata?: Record<string, unknown>;
}

export interface ToolExecutionRecord {
  id: string;
  toolName: string;
  input: Record<string, unknown>;
  result?: ToolResult;
  status: 'pending' | 'executing' | 'completed' | 'failed' | 'rejected';
  executedAt?: string;
  durationMs?: number;
}

export interface AgentStep {
  stepNumber: number;
  status: AgentExecutionStatus;
  description: string;
  toolToExecute?: string;
  toolInput?: Record<string, unknown>;
  observation?: string;
  timestamp: string;
}

export interface PendingHumanApprovalAction {
  id: string;
  toolName: string;
  title: string;
  description: string;
  consequence: string;
  targetPayload: Record<string, unknown>;
  createdAt: string;
}

export interface AgentAction {
  type: 'EXECUTE_TOOL' | 'REQUEST_INPUT' | 'REQUEST_APPROVAL' | 'COMPLETE' | 'FAIL';
  toolName?: string;
  toolInput?: Record<string, unknown>;
  userPrompt?: string;
  approvalAction?: PendingHumanApprovalAction;
  finalMessage?: string;
  errorMessage?: string;
}

export interface AgentResult {
  status: AgentExecutionStatus;
  sessionId: string;
  responseMessage: string;
  currentStage: InquiryLifecycleStage;
  taskMode?: ClnchTaskMode;
  needsUserInput: boolean;
  requiresHumanApproval: boolean;
  pendingApproval?: PendingHumanApprovalAction;
  toolExecutions: ToolExecutionRecord[];
  steps?: AgentStep[];
  error?: string;
  conversationTitle?: string;
  contentUnderstanding?: ContentUnderstanding;
  suggestedActions?: ContextualSuggestedAction[];
  artifacts?: Artifact[];
  progressEvents?: ProgressEvent[];
  updatedOpportunity?: OpportunityContext;
  assessment?: AssessmentResult;
  helper?: string;
  helperReason?: string;
  helperConfidence?: number;
  pendingHandoffs?: unknown[];
  confirmCard?: unknown;
  timings?: { totalMs: number; steps: Array<{ name: string; ms: number }> };
  jobId?: string;
  jobStatus?: string;
}

export interface AgentError {
  code: 'TOOL_NOT_FOUND' | 'INVALID_TOOL_INPUT' | 'PERMISSION_DENIED' | 'EXECUTION_FAILED' | 'APPROVAL_REJECTED' | 'INTERNAL_ERROR';
  message: string;
  toolName?: string;
  details?: unknown;
}

export type ContextualSuggestionCategory =
  | 'verify'
  | 'eligibility'
  | 'deadline'
  | 'financial'
  | 'discovery'
  | 'research'
  | 'compare'
  | 'prepare'
  | 'outreach';

export interface ContextualSuggestionCapabilityFlags {
  authenticated: boolean;
  registeredTools: string[];
  webDiscoveryReady: boolean;
  webExtractionReady: boolean;
  geminiReady: boolean;
  fitAssessmentReady: boolean;
  prepareActionReady: boolean;
  profileContextReady: boolean;
  composioConnectedApps: string[];
}

export interface ContextualSuggestionItem {
  id: string;
  label: string;
  description?: string;
  instruction: string;
  category: ContextualSuggestionCategory;
  taskMode: ClnchTaskMode;
  requiresApproval: boolean;
  requiredCapabilities: string[];
  usesProfile?: boolean;
  targetUrl?: string;
  priority: number;
}

export interface ContextualSuggestionsResponse {
  suggestions: ContextualSuggestionItem[];
  contextKind: string;
  availableCapabilities: ContextualSuggestionCapabilityFlags;
  filteredCompletedIds: string[];
  generatedAt: string;
}
