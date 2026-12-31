export type LlmProviderId = 'xai' | 'gemini';

export interface LlmJsonRequest {
  system: string;
  user: string;
  schemaName: string;
  schema: Record<string, unknown>;
  timeoutMs?: number;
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
