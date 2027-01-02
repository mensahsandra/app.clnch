import { extractJsonObject } from './json.ts';
import { withTimeout } from './json.ts';
import { LlmProviderError, type LlmJsonRequest, type LlmJsonResponse, type LlmProvider, type LlmProviderId } from './types.ts';
import { gatewayPrivacyHeaders, isGatewayEnabled } from './gateway.ts';

export interface OpenAiCompatConfig {
  id: LlmProviderId;
  defaultModel: string;
  keyEnv?: string;
  keyless?: boolean;
  directBaseUrl: string;
  gatewayPath?: string;
  gatewayChatPath?: string;
  extraHeaders?: Record<string, string>;
  requireFreeModel?: boolean;
}

type FetchLike = typeof fetch;

let fetchOverride: FetchLike | undefined;

export function setOpenAiCompatFetchForTesting(fetchFn?: FetchLike): void {
  fetchOverride = fetchFn;
}

export function cleanModelContent(content: unknown): string {
  let text = '';
  if (typeof content === 'string') {
    text = content;
  } else if (Array.isArray(content)) {
    text = content
      .map((part) => {
        if (!part || typeof part !== 'object') return '';
        const row = part as { type?: string; text?: string };
        return (row.type === 'text' || row.type === 'output_text') && typeof row.text === 'string' ? row.text : '';
      })
      .join('');
  }
  text = text.replace(/<think>[\s\S]*?<\/think>/gi, '');
  text = text.replace(/<think>[\s\S]*/gi, '');
  return text.trim();
}

export function readProviderKey(keyEnv?: string): string {
  if (!keyEnv) return '';
  return (process.env[keyEnv] || '').trim();
}

export function keylessAllowed(): boolean {
  return ['1', 'true', 'yes', 'on'].includes((process.env.LLM_ALLOW_KEYLESS || '').trim().toLowerCase());
}

export function isFreeOpenRouterModel(model: string): boolean {
  return model.trim().toLowerCase().endsWith(':free');
}

export function openRouterPaidAllowed(): boolean {
  return ['1', 'true', 'yes', 'on'].includes((process.env.OPENROUTER_ALLOW_PAID || '').trim().toLowerCase());
}

function chatCompletionsUrl(config: OpenAiCompatConfig): string {
  if (isGatewayEnabled() && config.gatewayPath) {
    const accountId = (process.env.CF_ACCOUNT_ID || process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
    const gatewayId = (process.env.CF_AI_GATEWAY_ID || '').trim();
    const suffix = config.gatewayChatPath || '/chat/completions';
    return `https://gateway.ai.cloudflare.com/v1/${accountId}/${gatewayId}/${config.gatewayPath}${suffix}`;
  }
  return `${config.directBaseUrl.replace(/\/$/, '')}/chat/completions`;
}

export class OpenAiCompatProvider implements LlmProvider {
  readonly id: LlmProviderId;
  private readonly config: OpenAiCompatConfig;

  constructor(config: OpenAiCompatConfig) {
    this.id = config.id;
    this.config = config;
  }

  isConfigured(): boolean {
    if (this.config.keyless) return keylessAllowed();
    return Boolean(readProviderKey(this.config.keyEnv));
  }

  async completeJson(request: LlmJsonRequest): Promise<LlmJsonResponse> {
    if (!this.isConfigured()) {
      throw new LlmProviderError(this.id, `${this.id} is not configured`);
    }

    const model = (request.model || this.config.defaultModel).trim() || this.config.defaultModel;
    if (this.config.requireFreeModel && !openRouterPaidAllowed() && !isFreeOpenRouterModel(model)) {
      throw new LlmProviderError(
        this.id,
        `OpenRouter model ${model} is not a :free model. CLNCH will not switch to a paid model automatically.`,
      );
    }

    const apiKey = this.config.keyless ? 'not-needed' : readProviderKey(this.config.keyEnv);
    const timeoutMs = request.timeoutMs ?? 30_000;
    const fetchFn = fetchOverride ?? fetch;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...(this.config.extraHeaders || {}),
    };
    if (isGatewayEnabled() && this.config.gatewayPath) {
      Object.assign(headers, gatewayPrivacyHeaders());
    }

    const body: Record<string, unknown> = {
      model,
      temperature: 0.1,
      messages: [
        { role: 'system', content: request.system },
        { role: 'user', content: request.user },
      ],
    };
    if (this.id === 'openrouter') {
      body.provider = { data_collection: 'deny' };
    }

    let response: Response;
    try {
      response = await withTimeout(
        fetchFn(chatCompletionsUrl(this.config), {
          method: 'POST',
          headers,
          body: JSON.stringify(body),
        }),
        timeoutMs,
        `${this.id} request`,
      );
    } catch (err) {
      throw new LlmProviderError(this.id, err instanceof Error ? err.message : String(err), true);
    }

    if (!response.ok) {
      const retryable = response.status === 429 || response.status >= 500;
      throw new LlmProviderError(this.id, `${this.id} request failed with HTTP ${response.status}`, retryable);
    }

    const payload = (await response.json()) as {
      error?: unknown;
      choices?: Array<{ message?: { content?: unknown } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    if (payload.error) {
      throw new LlmProviderError(this.id, `${this.id} returned an error`, true);
    }
    const text = cleanModelContent(payload.choices?.[0]?.message?.content);
    if (!text) {
      throw new LlmProviderError(this.id, `${this.id} returned an empty completion`, true);
    }

    try {
      extractJsonObject(text);
    } catch {
      throw new LlmProviderError(this.id, `${this.id} returned invalid JSON`, true);
    }

    return {
      text,
      provider: this.id,
      model,
      promptTokens: payload.usage?.prompt_tokens,
      completionTokens: payload.usage?.completion_tokens,
    };
  }
}

export function createGroqProvider(): OpenAiCompatProvider {
  return new OpenAiCompatProvider({
    id: 'groq',
    defaultModel: (process.env.GROQ_MODEL || 'openai/gpt-oss-120b').trim(),
    keyEnv: 'GROQ_API_KEY',
    directBaseUrl: 'https://api.groq.com/openai/v1',
    gatewayPath: 'groq',
    gatewayChatPath: '/chat/completions',
  });
}

export function createOpenRouterProvider(): OpenAiCompatProvider {
  return new OpenAiCompatProvider({
    id: 'openrouter',
    defaultModel: (process.env.OPENROUTER_MODEL || 'google/gemma-4-31b-it:free').trim(),
    keyEnv: 'OPENROUTER_API_KEY',
    directBaseUrl: 'https://openrouter.ai/api/v1',
    gatewayPath: 'openrouter',
    gatewayChatPath: '/v1/chat/completions',
    requireFreeModel: true,
    extraHeaders: {
      'HTTP-Referer': process.env.APP_URL || 'https://app.clnch.tech',
      'X-Title': 'CLNCH',
    },
  });
}

export function createBlockRunProvider(): OpenAiCompatProvider {
  return new OpenAiCompatProvider({
    id: 'blockrun',
    defaultModel: (process.env.BLOCKRUN_MODEL || 'nvidia/nemotron-3.5-lightning').trim(),
    keyless: true,
    directBaseUrl: 'https://blockrun.ai/api/v1',
  });
}

export function createGeminiCompatProvider(): OpenAiCompatProvider {
  return new OpenAiCompatProvider({
    id: 'gemini',
    defaultModel: (process.env.GEMINI_MODEL || 'gemini-3.8-flash').trim(),
    keyEnv: 'GEMINI_API_KEY',
    directBaseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    gatewayPath: 'compat',
    gatewayChatPath: '/chat/completions',
  });
}
