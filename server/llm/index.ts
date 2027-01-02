import { GeminiProvider, setGeminiJsonClientForTesting } from './gemini.ts';
import {
  createBlockRunProvider,
  createGroqProvider,
  createOpenRouterProvider,
  setOpenAiCompatFetchForTesting,
} from './openai-compat.ts';
import { WorkersAiProvider, setWorkersAiFetchForTesting } from './workers-ai.ts';
import { XaiProvider, setXaiFetchForTesting } from './xai.ts';
import { resolveTaskRoute } from './routing.ts';
import type {
  CompleteJsonOptions,
  LlmJsonRequest,
  LlmJsonResponse,
  LlmProvider,
  LlmProviderId,
  LlmRouteHop,
  LlmTask,
} from './types.ts';
import { LlmProviderError } from './types.ts';

export type {
  CompleteJsonOptions,
  LlmJsonRequest,
  LlmJsonResponse,
  LlmProvider,
  LlmProviderId,
  LlmRouteHop,
  LlmTask,
};
export {
  LlmProviderError,
  setGeminiJsonClientForTesting,
  setXaiFetchForTesting,
  setWorkersAiFetchForTesting,
  setOpenAiCompatFetchForTesting,
};
export { resolveTaskRoute, parseRouteChain } from './routing.ts';
export { getGatewayConfig, isGatewayEnabled } from './gateway.ts';
export { isFreeOpenRouterModel, keylessAllowed } from './openai-compat.ts';

const PROVIDERS: Record<LlmProviderId, LlmProvider> = {
  xai: new XaiProvider(),
  gemini: new GeminiProvider(),
  'workers-ai': new WorkersAiProvider(),
  groq: createGroqProvider(),
  openrouter: createOpenRouterProvider(),
  blockrun: createBlockRunProvider(),
};

let providerOverride: LlmProvider[] | undefined;

export function setLlmProvidersForTesting(providers?: LlmProvider[]): void {
  providerOverride = providers;
}

export function resolveProviderOrder(task: LlmTask = 'default'): LlmProvider[] {
  if (providerOverride) return providerOverride;
  const hops = resolveTaskRoute(task);
  const seen = new Set<LlmProviderId>();
  const providers: LlmProvider[] = [];
  for (const hop of hops) {
    if (seen.has(hop.provider)) continue;
    seen.add(hop.provider);
    providers.push(PROVIDERS[hop.provider]);
  }
  return providers.length ? providers : [PROVIDERS.xai, PROVIDERS.gemini];
}

export function resolveRouteHops(task: LlmTask = 'default'): LlmRouteHop[] {
  if (providerOverride) {
    return providerOverride.map((provider) => ({ provider: provider.id }));
  }
  return resolveTaskRoute(task);
}

export async function completeJsonWithFallback(
  request: LlmJsonRequest,
  options?: CompleteJsonOptions,
): Promise<LlmJsonResponse> {
  if (providerOverride) {
    return completeWithProviders(providerOverride, request, options?.validate);
  }

  const hops = resolveTaskRoute(options?.task || 'default');
  const errors: string[] = [];

  for (const hop of hops) {
    const provider = PROVIDERS[hop.provider];
    if (!provider) {
      errors.push(`${hop.provider}: unknown provider`);
      continue;
    }
    if (!provider.isConfigured()) {
      errors.push(`${provider.id}: not configured`);
      continue;
    }
    try {
      const completion = await provider.completeJson({
        ...request,
        model: hop.model || request.model,
        timeoutMs: options?.timeoutMs ?? request.timeoutMs ?? (options?.task === 'routing' || options?.task === 'extraction' ? 10_000 : request.timeoutMs),
      });
      options?.validate?.(completion.text);
      return completion;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      errors.push(`${provider.id}: ${message}`);
    }
  }

  throw new LlmProviderError(
    hops[0]?.provider || 'xai',
    `No LLM provider produced a completion. ${errors.join(' | ')}`,
  );
}

async function completeWithProviders(
  providers: LlmProvider[],
  request: LlmJsonRequest,
  validate?: (text: string) => void,
): Promise<LlmJsonResponse> {
  const errors: string[] = [];

  for (const provider of providers) {
    if (!provider.isConfigured()) {
      errors.push(`${provider.id}: not configured`);
      continue;
    }
    try {
      const completion = await provider.completeJson(request);
      validate?.(completion.text);
      return completion;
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
