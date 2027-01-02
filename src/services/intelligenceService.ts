import { getValidAccessToken } from './supabase';
import { analytics } from './analytics';
import type { Opportunity, OpportunityCategory } from '../types';
import type {
  ClnchInput,
  ClnchContext,
  ClnchIntent,
  ClnchPreparedAction,
  ClnchResult,
  AssessmentResultData,
} from '../types/intelligence';

export interface ExtractionResult {
  title: string;
  organization: string;
  category: string;
  requirements: string[];
  deadline?: string;
  deadline_text?: string;
  location?: string;
  description: string;
  award_value?: string;
  eligibility_regions?: string[];
  application_url?: string;
  link: string;
  page_content?: string;
  source: string;
}

export interface ChatReply {
  reply: string;
  source: string;
}

export type AssessmentResult = AssessmentResultData;

export interface AssessmentResponse {
  assessment: AssessmentResult;
  source: string;
}

export interface PrepareActionResponse {
  preparedAction: ClnchPreparedAction;
  source: string;
}

export interface CheckUrlPreview {
  title?: string;
  author?: string;
  siteName?: string;
  snippet?: string;
}

export interface CheckUrlResult {
  valid: boolean;
  normalizedUrl: string;
  hostname: string;
  reachable: boolean;
  httpStatus?: number;
  sourceType: 'x_post' | 'webpage';
  preview?: CheckUrlPreview;
  prefetchedMarkdown?: string;
  prefetchedMetadata?: {
    title?: string;
    description?: string;
    ogSiteName?: string;
  };
}

export interface RetrieveSourceResult {
  url: string;
  markdown: string;
  metadata: {
    title?: string;
    description?: string;
    ogSiteName?: string;
  };
  source: string;
  retrievalMetadata?: Record<string, unknown>;
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const token = await getValidAccessToken();
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  const distinctId = analytics.getDistinctId();
  if (distinctId) {
    headers['X-PostHog-Distinct-Id'] = distinctId;
  }
  return headers;
}

export async function checkCaptureUrl(url: string): Promise<CheckUrlResult> {
  const headers = await getAuthHeaders();
  const response = await fetch('/api/extract/check-url', {
    method: 'POST',
    headers,
    body: JSON.stringify({ url }),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `URL check failed (${response.status})`);
  }

  return response.json();
}

export async function retrieveCaptureSource(params: {
  url: string;
  prefetchedMarkdown?: string;
  prefetchedMetadata?: { title?: string; description?: string; ogSiteName?: string };
}): Promise<RetrieveSourceResult> {
  const headers = await getAuthHeaders();
  const response = await fetch('/api/extract/retrieve', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Source retrieval failed (${response.status})`);
  }

  return response.json();
}

export async function analyzeCaptureSource(params: {
  url: string;
  markdown: string;
  metadata?: { title?: string; description?: string; ogSiteName?: string };
  contextHints?: { description?: string; categoryHints?: string[] };
  retrievalMetadata?: Record<string, unknown>;
}): Promise<ExtractionResult> {
  const headers = await getAuthHeaders();
  const response = await fetch('/api/extract/analyze', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Source analysis failed (${response.status})`);
  }

  return response.json();
}

// 1. Web Extraction (URL -> Firecrawl -> Gemini structured opportunity)
export async function extractOpportunity(
  url: string,
  contextHints?: { description?: string; categoryHints?: string[] }
): Promise<ExtractionResult> {
  const headers = await getAuthHeaders();
  const response = await fetch('/api/extract', {
    method: 'POST',
    headers,
    body: JSON.stringify({ url, contextHints }),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Extraction failed (${response.status})`);
  }

  return response.json();
}

// 2. Chat with Opportunity Coach (with full opportunity + user profile + assessment context)
export async function chatWithAssistant(
  message: string,
  opportunity: {
    title?: string;
    org?: string;
    category?: string;
    deadline?: string;
    deadline_text?: string;
    requirements?: string[];
    description?: string;
    location?: string;
    link?: string;
    award_value?: string;
    eligibility_regions?: string[];
    application_url?: string;
  },
  conversationHistory?: { role: 'user' | 'assistant'; content: string }[],
  pageContent?: string,
  assessment?: AssessmentResult,
  threadContext?: {
    id: string;
    title: string;
    purpose: string;
    threadType?: string;
    status?: string;
    captures?: Array<{
      id: string;
      title: string;
      captureType: string;
      sourceLabel?: string;
      sourceUrl?: string;
      userReason?: string;
      aiInterpretation?: string;
      rawContent?: string;
    }>;
    notes?: Array<{ title: string; body: string }>;
    decisions?: Array<{ title: string; rationale?: string; outcome: string }>;
    nextSteps?: Array<{ label: string; completed: boolean }>;
    conversations?: Array<{ title: string; preview?: string }>;
  }
): Promise<ChatReply> {
  const headers = await getAuthHeaders();
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      message,
      opportunity,
      conversationHistory,
      pageContent,
      assessment,
      threadContext,
    }),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Chat failed (${response.status})`);
  }

  return response.json();
}

// 3. Assess Fit & Eligibility
export async function assessFit(opportunity: {
  title?: string;
  org?: string;
  category?: string;
  deadline?: string;
  deadline_text?: string;
  requirements?: string[];
  description?: string;
  location?: string;
  link?: string;
  award_value?: string;
  eligibility_regions?: string[];
  application_url?: string;
}): Promise<AssessmentResponse> {
  const headers = await getAuthHeaders();
  const response = await fetch('/api/assess', {
    method: 'POST',
    headers,
    body: JSON.stringify({ opportunity }),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Assessment failed (${response.status})`);
  }

  return response.json();
}

// 4. Action Preparation: "CLNCH CAN PREPARE. THE HUMAN DECIDES."
export async function prepareAction(
  opportunity: {
    title?: string;
    org?: string;
    category?: string;
    deadline?: string;
    requirements?: string[];
    description?: string;
    location?: string;
    link?: string;
  },
  actionType: 'status_change' | 'draft_answer' | 'application_step' | 'checklist_item',
  userGoal?: string,
  parameters?: Record<string, unknown>
): Promise<PrepareActionResponse> {
  const headers = await getAuthHeaders();
  const response = await fetch('/api/prepare-action', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      opportunity,
      actionType,
      userGoal,
      parameters,
    }),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Action preparation failed (${response.status})`);
  }

  return response.json();
}

// 5. Unified Core Intelligence Contract Entrypoint
// INPUT -> CONTEXT -> INTENT -> UNDERSTAND -> REASON -> RESULT -> HUMAN DECISION
export async function executeClnchIntelligence(
  input: ClnchInput,
  context: ClnchContext,
  intent: ClnchIntent
): Promise<ClnchResult> {
  const headers = await getAuthHeaders();
  const response = await fetch('/api/intelligence', {
    method: 'POST',
    headers,
    body: JSON.stringify({ input, context, intent }),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Intelligence request failed (${response.status})`);
  }

  return response.json();
}

// 6. Intelligent Agent Inquiry Endpoint (Phase 3B - Step 4)
// Coordinates input understanding, retrieval, artifacts, suggested actions, and human approval gates
export async function executeAgentInquiry(
  inquiry: string,
  sessionId?: string,
  context?: {
    opportunityContext?: Record<string, unknown>;
    conversationHistory?: { role: 'user' | 'assistant'; content: string }[];
    currentStage?: string;
    taskMode?: import('../types/intelligence').ClnchTaskMode;
    parameters?: Record<string, unknown>;
    signal?: AbortSignal;
    onProgress?: (statusText: string) => void;
    onToken?: (token: string) => void;
    onAck?: (message: string) => void;
  }
): Promise<import('../types/intelligence').AgentInquiryResult> {
  const headers = await getAuthHeaders();
  const resolvedTaskMode =
    context?.taskMode ||
    (typeof context?.parameters?.taskMode === 'string'
      ? (context.parameters.taskMode as import('../types/intelligence').ClnchTaskMode)
      : 'auto');

  const body = JSON.stringify({
    inquiry,
    sessionId,
    opportunityContext: context?.opportunityContext,
    conversationHistory: context?.conversationHistory,
    currentStage: context?.currentStage,
    taskMode: resolvedTaskMode,
    parameters: context?.parameters,
  });

  try {
    const streamResponse = await fetch('/api/agent/inquiry/stream', {
      method: 'POST',
      headers,
      signal: context?.signal,
      body,
    });

    if (streamResponse.ok && streamResponse.body) {
      const reader = streamResponse.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let result: import('../types/intelligence').AgentInquiryResult | null = null;
      let streamError: string | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const chunks = buffer.split('\n\n');
        buffer = chunks.pop() || '';
        for (const chunk of chunks) {
          const eventMatch = chunk.match(/^event:\s*(.+)$/m);
          const dataMatch = chunk.match(/^data:\s*(.+)$/m);
          if (!dataMatch) continue;
          const payload = JSON.parse(dataMatch[1]);
          if (eventMatch?.[1] === 'progress' && payload?.statusText) {
            context?.onProgress?.(String(payload.statusText));
          } else if (eventMatch?.[1] === 'ack') {
            context?.onAck?.(String(payload?.message || 'Working on it.'));
          } else if (eventMatch?.[1] === 'token' && payload?.token) {
            context?.onToken?.(String(payload.token));
          } else if (eventMatch?.[1] === 'result') {
            result = payload;
          } else if (eventMatch?.[1] === 'error') {
            streamError = payload?.error || 'Agent inquiry failed';
          }
        }
      }

      if (streamError) throw new Error(streamError);
      if (result?.jobId) {
        return pollHelperJob(result, headers, context?.signal, context?.onProgress);
      }
      if (result) return result;
    }
  } catch (err) {
    if (context?.signal?.aborted) throw err;
    // Fall through to the JSON endpoint if streaming is unavailable.
  }

  const response = await fetch('/api/agent/inquiry', {
    method: 'POST',
    headers,
    signal: context?.signal,
    body,
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Agent inquiry failed (${response.status})`);
  }

  const inquiryResult = await response.json();
  if (inquiryResult?.jobId) {
    return pollHelperJob(inquiryResult, headers, context?.signal, context?.onProgress);
  }
  return inquiryResult;
}

async function pollHelperJob(
  initial: import('../types/intelligence').AgentInquiryResult,
  headers: Record<string, string>,
  signal?: AbortSignal,
  onProgress?: (statusText: string) => void,
): Promise<import('../types/intelligence').AgentInquiryResult> {
  const jobId = initial.jobId;
  if (!jobId) return initial;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    onProgress?.(attempt === 0 ? 'Reading the link…' : 'Still reading the link…');
    const response = await fetch(`/api/agent/jobs/${encodeURIComponent(jobId)}`, { headers, signal });
    if (!response.ok) break;
    const data = await response.json();
    const job = data.job;
    if (!job) break;
    if (job.status === 'waiting_on_user' || job.status === 'done') {
      const extraction = job.result?.extraction;
      const title = job.result?.title || extraction?.title || 'Link draft';
      return {
        ...initial,
        status: 'WAITING_FOR_APPROVAL',
        jobStatus: job.status,
        responseMessage: [
          `${title}`,
          `Deadline: ${job.result?.deadline || 'not found'}.`,
          job.result?.note || 'Nothing was saved.',
        ].join('\n'),
        confirmCard: {
          kind: 'save_opportunity',
          title,
          summary: 'Suggested fields are unconfirmed. Add a reason to save.',
        },
        needsUserInput: true,
      };
    }
    if (job.status === 'failed') {
      return {
        ...initial,
        status: 'FAILED',
        jobStatus: job.status,
        responseMessage: job.error || 'The link could not be read. Paste the text and try again.',
      };
    }
    await new Promise((resolve) => setTimeout(resolve, 700));
  }
  return initial;
}

// 6b. Contextual Suggestions Control (deterministic, capability-aware, zero LLM calls)
export async function fetchContextualSuggestions(
  payload: import('../types/intelligence').ContextualSuggestionsRequest,
  signal?: AbortSignal
): Promise<import('../types/intelligence').ContextualSuggestionsResponse> {
  const headers = await getAuthHeaders();
  const response = await fetch('/api/agent/suggestions', {
    method: 'POST',
    headers,
    signal,
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || `Suggestions lookup failed (${response.status})`);
  }

  return response.json();
}

export function normalizeCategory(raw: string): OpportunityCategory {
  const lower = raw.toLowerCase();
  if (lower.includes('fellow')) return 'fellowship';
  if (lower.includes('grant')) return 'grant';
  if (lower.includes('accel') || lower.includes('incubat')) return 'accelerator';
  if (lower.includes('conference') || lower.includes('summit') || lower.includes('event')) return 'conference';
  if (lower.includes('intern')) return 'internship';
  if (lower.includes('job') || lower.includes('engineer') || lower.includes('career')) return 'job';
  return 'fellowship';
}

export function extractionToOpportunity(extraction: ExtractionResult): Partial<Opportunity> {
  const days = extraction.deadline
    ? Math.max(0, Math.ceil((new Date(extraction.deadline).getTime() - Date.now()) / 86400000))
    : 0;

  return {
    title: extraction.title,
    org: extraction.organization,
    category: normalizeCategory(extraction.category),
    requirements: extraction.requirements,
    deadline: extraction.deadline,
    location: extraction.location,
    description: extraction.description,
    award_value: extraction.award_value,
    eligibility_regions: extraction.eligibility_regions,
    application_url: extraction.application_url,
    link: extraction.link,
    status: 'saved',
    urgency: days <= 7 ? 'High' : days <= 21 ? 'Medium' : 'Low',
    daysLeft: days,
  };
}
