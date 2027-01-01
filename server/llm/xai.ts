import { LlmProviderError, type LlmJsonRequest, type LlmJsonResponse, type LlmProvider } from './types.ts';
import { withRetry, withTimeout } from './json.ts';
import { gatewayPrivacyHeaders, isGatewayEnabled, xaiChatCompletionsUrl } from './gateway.ts';

const DEFAULT_MODEL = 'grok-4.7';

export function getXaiApiKey(): string {
  return (process.env.XAI_API_KEY || '').trim();
}

export function getXaiModel(): string {
  return (process.env.XAI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
}

type FetchLike = typeof fetch;

let fetchOverride: FetchLike | undefined;

export function setXaiFetchForTesting(fetchFn?: FetchLike): void {
  fetchOverride = fetchFn;
}

export class XaiProvider implements LlmProvider {
  readonly id = 'xai' as const;

  isConfigured(): boolean {
    return Boolean(getXaiApiKey());
  }

  async completeJson(request: LlmJsonRequest): Promise<LlmJsonResponse> {
    const apiKey = getXaiApiKey();
    if (!apiKey) {
      throw new LlmProviderError('xai', 'XAI_API_KEY is not configured');
    }
    const model = (request.model || getXaiModel()).trim() || getXaiModel();
    const timeoutMs = request.timeoutMs ?? 45_000;
    const fetchFn = fetchOverride ?? fetch;
    const url = xaiChatCompletionsUrl();

    const body = {
      model,
      temperature: 0.1,
      messages: [
        { role: 'system', content: request.system },
        { role: 'user', content: request.user },
      ],
      response_format: {
        type: 'json_schema',
        json_schema: {
          name: request.schemaName,
          strict: true,
          schema: request.schema,
        },
      },
    };

    const run = async () => {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      };
      if (isGatewayEnabled()) Object.assign(headers, gatewayPrivacyHeaders());

      const response = await withTimeout(
        fetchFn(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        }),
        timeoutMs,
        'xAI request',
      );

      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        throw new LlmProviderError('xai', `xAI request failed with HTTP ${response.status}`, retryable);
      }

      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const text = payload.choices?.[0]?.message?.content;
      if (!text || typeof text !== 'string') {
        throw new LlmProviderError('xai', 'xAI returned an empty completion');
      }
      return {
        text,
        provider: 'xai' as const,
        model,
        promptTokens: payload.usage?.prompt_tokens,
        completionTokens: payload.usage?.completion_tokens,
      };
    };

    try {
      return await withRetry(run, 2, 400);
    } catch (err) {
      if (err instanceof LlmProviderError) throw err;
      throw new LlmProviderError('xai', err instanceof Error ? err.message : String(err), true);
    }
  }
}
