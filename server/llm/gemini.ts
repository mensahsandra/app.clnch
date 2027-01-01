import { GoogleGenAI } from '@google/genai';
import { getGeminiApiKey, isGeminiAvailable } from '../ai-service.ts';
import { LlmProviderError, type LlmJsonRequest, type LlmJsonResponse, type LlmProvider } from './types.ts';
import { withRetry, withTimeout } from './json.ts';
import { gatewayPrivacyHeaders, geminiCompatChatCompletionsUrl, isGatewayEnabled } from './gateway.ts';

const GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-3.1-flash-lite'];

type GeminiClient = Pick<GoogleGenAI, 'models'>;

let clientOverride: GeminiClient | null | undefined;

export function setGeminiJsonClientForTesting(client?: GeminiClient | null): void {
  clientOverride = client;
}

function getClient(): GeminiClient | null {
  if (clientOverride !== undefined) return clientOverride;
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({ apiKey });
}

export class GeminiProvider implements LlmProvider {
  readonly id = 'gemini' as const;

  isConfigured(): boolean {
    if (clientOverride) return true;
    return isGeminiAvailable();
  }

  async completeJson(request: LlmJsonRequest): Promise<LlmJsonResponse> {
    const compatUrl = isGatewayEnabled() ? geminiCompatChatCompletionsUrl() : null;
    if (compatUrl && getGeminiApiKey()) {
      return completeGeminiViaGateway(request, compatUrl);
    }

    const client = getClient();
    if (!client) {
      throw new LlmProviderError('gemini', 'GEMINI_API_KEY is not configured');
    }
    const timeoutMs = request.timeoutMs ?? 45_000;
    let lastError: unknown;
    const models = request.model?.trim() ? [request.model.trim(), ...GEMINI_MODELS.filter((item) => item !== request.model)] : GEMINI_MODELS;

    for (const model of models) {
      try {
        const result = await withRetry(async () => {
          const response = await withTimeout(
            client.models.generateContent({
              model,
              contents: `${request.system}\n\n${request.user}`,
              config: {
                temperature: 0.1,
                responseMimeType: 'application/json',
              },
            }),
            timeoutMs,
            `Gemini ${model}`,
          );
          const text = response.text;
          if (!text) {
            throw new LlmProviderError('gemini', `Gemini ${model} returned an empty completion`);
          }
          return {
            text,
            provider: 'gemini' as const,
            model,
          };
        }, 2, 400);
        return result;
      } catch (err) {
        lastError = err;
      }
    }

    throw new LlmProviderError(
      'gemini',
      lastError instanceof Error ? lastError.message : 'Gemini request failed',
      true,
    );
  }
}

async function completeGeminiViaGateway(request: LlmJsonRequest, url: string): Promise<LlmJsonResponse> {
  const apiKey = getGeminiApiKey();
  const model = (request.model || GEMINI_MODELS[0]).trim();
  const timeoutMs = request.timeoutMs ?? 45_000;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    ...gatewayPrivacyHeaders(),
  };

  const response = await withTimeout(
    fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: `google-ai-studio/${model}`,
        temperature: 0.1,
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: request.user },
        ],
      }),
    }),
    timeoutMs,
    `Gemini gateway ${model}`,
  );

  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500;
    throw new LlmProviderError('gemini', `Gemini gateway request failed with HTTP ${response.status}`, retryable);
  }

  const payload = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = payload.choices?.[0]?.message?.content;
  if (!text) {
    throw new LlmProviderError('gemini', 'Gemini gateway returned an empty completion');
  }
  return { text, provider: 'gemini', model };
}
