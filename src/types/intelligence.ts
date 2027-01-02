import type { OpportunityCategory, OpportunityStatus } from './index';

export type ClnchInputType = 'url' | 'opportunity' | 'text' | 'document' | 'task';

export interface ClnchInput {
  type: ClnchInputType;
  content: string;
  metadata?: Record<string, unknown>;
}

export interface OpportunityContextData {
  title?: string;
  org?: string;
  category?: OpportunityCategory | string;
  deadline?: string;
  deadline_text?: string;
  requirements?: string[];
  description?: string;
  location?: string;
  link?: string;
  award_value?: string;
  eligibility_regions?: string[];
  application_url?: string;
  status?: OpportunityStatus;
}

export interface UserProfileContextData {
  fullName?: string;
  preferredName?: string;
  background?: string;
  roleType?: string;
  goals?: string;
  opportunityTypes?: string[];
}

export interface VoiceProfileContextData {
  toneSchema?: string;
}

export interface ConversationContextMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AssessmentResultData {
  fit_rating: 'strong' | 'moderate' | 'weak';
  summary: string;
  matching_criteria: string[];
  missing_criteria: string[];
  recommendations: string[];
}

export interface ClnchContext {
  sourceUrl?: string;
  pageContent?: string;
  opportunity?: OpportunityContextData;
  userProfile?: UserProfileContextData;
  voiceProfile?: VoiceProfileContextData;
  assessment?: AssessmentResultData;
  conversationHistory?: ConversationContextMessage[];
  activeTask?: {
    actionType: string;
    targetState?: string;
    notes?: string;
  };
}

export type ClnchIntentKind =
  | 'understand'
  | 'assess_fit'
  | 'chat'
  | 'prepare_action'
  | 'custom';

export interface ClnchIntent {
  kind: ClnchIntentKind;
  userGoal?: string;
  parameters?: Record<string, unknown>;
}

export type PreparedActionType =
  | 'status_change'
  | 'draft_answer'
  | 'application_step'
  | 'checklist_item';

export interface ClnchPreparedAction {
  id: string;
  actionType: PreparedActionType;
  title: string;
  description: string;
  targetPayload: Record<string, unknown>;
  consequence: string;
  status: 'pending_approval' | 'approved' | 'rejected';
  createdAt: string;
}

export interface ClnchResult {
  intent: ClnchIntent;
  text?: string;
  structuredData?: Record<string, unknown>;
  assessment?: AssessmentResultData;
  preparedAction?: ClnchPreparedAction;
  source: string;
}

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

export type ClnchTaskMode =
  | 'auto'
  | 'research'
  | 'find_opportunities'
  | 'find_people'
  | 'analyze'
  | 'create';

export type CaptureChecklistStatus = 'not_started' | 'in_progress' | 'complete';

export interface CaptureChecklistItem {
  id: string;
  label: string;
  required: boolean;
  completed: boolean;
  completedBy?: 'user' | 'evidence';
  evidenceNote?: string;
  completedAt?: string;
}

export interface AgentInquiryResult {
  status: 'IDLE' | 'UNDERSTANDING' | 'PLANNING' | 'EXECUTING_TOOL' | 'WAITING_FOR_USER' | 'WAITING_FOR_APPROVAL' | 'COMPLETED' | 'FAILED';
  sessionId: string;
  responseMessage: string;
  currentStage: string;
  taskMode?: ClnchTaskMode;
  needsUserInput: boolean;
  requiresHumanApproval: boolean;
  pendingApproval?: ClnchPreparedAction;
  conversationTitle?: string;
  contentUnderstanding?: ContentUnderstanding;
  suggestedActions?: ContextualSuggestedAction[];
  artifacts?: Artifact[];
  progressEvents?: ProgressEvent[];
  updatedOpportunity?: OpportunityContextData;
  assessment?: AssessmentResultData;
  error?: string;
  helper?: string;
  helperReason?: string;
  helperConfidence?: number;
  pendingHandoffs?: Array<{ id: string; to_helper?: string; status?: string; reason?: string }>;
  confirmCard?: { title?: string; summary?: string; kind?: string };
  timings?: { totalMs: number; steps: Array<{ name: string; ms: number }> };
  jobId?: string;
  jobStatus?: string;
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

export interface ContextualSuggestionsRequest {
  messages: ConversationContextMessage[];
  targetMessage?: { id?: string; content: string };
  opportunityContext?: OpportunityContextData & { id?: string; status?: string; sourceUrl?: string };
  contentUnderstanding?: ContentUnderstanding | null;
  assessment?: AssessmentResultData | null;
  artifacts?: Artifact[];
  checklistItems?: Array<{ id: string; label: string; completed: boolean; completedBy?: 'user' | 'evidence' }>;
  preparedAction?: { id: string; actionType?: string; status?: string } | null;
  includeProfileContext?: boolean;
  taskMode?: ClnchTaskMode;
  activeResearchTask?: boolean;
  outstandingQuestions?: string[];
}

export interface ContextualSuggestionsResponse {
  suggestions: ContextualSuggestionItem[];
  contextKind: string;
  availableCapabilities: ContextualSuggestionCapabilityFlags;
  filteredCompletedIds: string[];
  generatedAt: string;
}
