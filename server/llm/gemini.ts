import { GoogleGenAI } from '@google/genai';
import { getGeminiApiKey, isGeminiAvailable } from '../ai-service.ts';
import { LlmProviderError, type LlmJsonRequest, type LlmJsonResponse, type LlmProvider } from './types.ts';
import { withRetry, withTimeout } from './json.ts';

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
    const client = getClient();
    if (!client) {
      throw new LlmProviderError('gemini', 'GEMINI_API_KEY is not configured');
    }
    const timeoutMs = request.timeoutMs ?? 45_000;
    let lastError: unknown;

    for (const model of GEMINI_MODELS) {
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
