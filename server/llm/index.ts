import { GeminiProvider, setGeminiJsonClientForTesting } from './gemini.ts';
import { XaiProvider, setXaiFetchForTesting } from './xai.ts';
import type { LlmJsonRequest, LlmJsonResponse, LlmProvider, LlmProviderId } from './types.ts';
import { LlmProviderError } from './types.ts';

export type { LlmJsonRequest, LlmJsonResponse, LlmProvider, LlmProviderId };
export { LlmProviderError, setGeminiJsonClientForTesting, setXaiFetchForTesting };

const xai = new XaiProvider();
const gemini = new GeminiProvider();

const PROVIDERS: Record<LlmProviderId, LlmProvider> = { xai, gemini };

let providerOverride: LlmProvider[] | undefined;

export function setLlmProvidersForTesting(providers?: LlmProvider[]): void {
  providerOverride = providers;
}

function parseProviderId(value: string | undefined, fallback: LlmProviderId): LlmProviderId {
  const normalized = (value || '').trim().toLowerCase();
  if (normalized === 'gemini' || normalized === 'xai') return normalized;
  return fallback;
}

export function resolveProviderOrder(): LlmProvider[] {
  if (providerOverride) return providerOverride;

  const primary = parseProviderId(process.env.LLM_PROVIDER, 'xai');
  const fallbackRaw = (process.env.LLM_FALLBACK || (primary === 'xai' ? 'gemini' : 'xai')).trim().toLowerCase();
  const order: LlmProviderId[] = [primary];
  if (fallbackRaw && fallbackRaw !== primary && (fallbackRaw === 'gemini' || fallbackRaw === 'xai')) {
    order.push(fallbackRaw);
  }
  return order.map((id) => PROVIDERS[id]);
}

export async function completeJsonWithFallback(request: LlmJsonRequest): Promise<LlmJsonResponse> {
  const providers = resolveProviderOrder();
  const errors: string[] = [];

  for (const provider of providers) {
    if (!provider.isConfigured()) {
      errors.push(`${provider.id}: not configured`);
      continue;
    }
    try {
      return await provider.completeJson(request);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      errors.push(`${provider.id}: ${message}`);
    }
  }

  throw new LlmProviderError(
    providers[0]?.id || 'xai',
    `No LLM provider produced a completion. ${errors.join(' | ')}`,
  );
}
