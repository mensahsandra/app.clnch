import { LlmProviderError, type LlmJsonRequest, type LlmJsonResponse, type LlmProvider } from './types.ts';
import { withRetry, withTimeout } from './json.ts';
import { gatewayPrivacyHeaders, isGatewayEnabled, workersAiChatCompletionsUrl } from './gateway.ts';

const DEFAULT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

export function getCloudflareApiToken(): string {
  return (process.env.CLOUDFLARE_API_TOKEN || process.env.CF_API_TOKEN || process.env.CF_AIG_TOKEN || '').trim();
}

export function getCloudflareAccountId(): string {
  return (process.env.CF_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
}

export function getWorkersAiModel(): string {
  return (process.env.WORKERS_AI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
}

type FetchLike = typeof fetch;

let fetchOverride: FetchLike | undefined;

export function setWorkersAiFetchForTesting(fetchFn?: FetchLike): void {
  fetchOverride = fetchFn;
}

export class WorkersAiProvider implements LlmProvider {
  readonly id = 'workers-ai' as const;

  isConfigured(): boolean {
    return Boolean(getCloudflareApiToken() && getCloudflareAccountId());
  }

  async completeJson(request: LlmJsonRequest): Promise<LlmJsonResponse> {
    const apiKey = getCloudflareApiToken();
    const accountId = getCloudflareAccountId();
    if (!apiKey || !accountId) {
      throw new LlmProviderError('workers-ai', 'CLOUDFLARE_API_TOKEN and CF_ACCOUNT_ID are required');
    }
    const model = (request.model || getWorkersAiModel()).trim();
    const timeoutMs = request.timeoutMs ?? 10_000;
    const fetchFn = fetchOverride ?? fetch;
    const url = workersAiChatCompletionsUrl();

    const body = {
      model,
      temperature: 0.1,
      messages: [
        { role: 'system', content: request.system },
        { role: 'user', content: `${request.user}\n\nReturn ONLY a JSON object that matches schema ${request.schemaName}.` },
      ],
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
        'Workers AI request',
      );

      if (!response.ok) {
        const retryable = response.status === 429 || response.status >= 500;
        throw new LlmProviderError('workers-ai', `Workers AI request failed with HTTP ${response.status}`, retryable);
      }

      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        result?: { response?: string };
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const text = payload.choices?.[0]?.message?.content || payload.result?.response;
      if (!text || typeof text !== 'string') {
        throw new LlmProviderError('workers-ai', 'Workers AI returned an empty completion');
      }
      return {
        text,
        provider: 'workers-ai' as const,
        model,
        promptTokens: payload.usage?.prompt_tokens,
        completionTokens: payload.usage?.completion_tokens,
      };
    };

    try {
      return await withRetry(run, 2, 400);
    } catch (err) {
      if (err instanceof LlmProviderError) throw err;
      throw new LlmProviderError('workers-ai', err instanceof Error ? err.message : String(err), true);
    }
  }
}
