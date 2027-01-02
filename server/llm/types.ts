export type LlmProviderId = 'xai' | 'gemini' | 'workers-ai' | 'groq' | 'openrouter' | 'blockrun';

export type LlmTask = 'evaluation' | 'summarization' | 'extraction' | 'routing' | 'default';

export interface LlmJsonRequest {
  system: string;
  user: string;
  schemaName: string;
  schema: Record<string, unknown>;
  timeoutMs?: number;
  model?: string;
}

export interface LlmJsonResponse {
  text: string;
  provider: LlmProviderId;
  model: string;
  promptTokens?: number;
  completionTokens?: number;
}

export interface LlmProvider {
  id: LlmProviderId;
  isConfigured(): boolean;
  completeJson(request: LlmJsonRequest): Promise<LlmJsonResponse>;
}

export class LlmProviderError extends Error {
  readonly provider: LlmProviderId;
  readonly retryable: boolean;

  constructor(provider: LlmProviderId, message: string, retryable = false) {
    super(message);
    this.name = 'LlmProviderError';
    this.provider = provider;
    this.retryable = retryable;
  }
}

export interface LlmRouteHop {
  provider: LlmProviderId;
  model?: string;
}

export interface CompleteJsonOptions {
  task?: LlmTask;
  validate?: (text: string) => void;
  timeoutMs?: number;
}
