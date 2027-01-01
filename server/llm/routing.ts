import type { LlmProviderId, LlmRouteHop, LlmTask } from './types.ts';

const PROVIDER_ALIASES: Record<string, LlmProviderId> = {
  xai: 'xai',
  grok: 'xai',
  gemini: 'gemini',
  google: 'gemini',
  'google-ai-studio': 'gemini',
  'workers-ai': 'workers-ai',
  workers: 'workers-ai',
  cloudflare: 'workers-ai',
};

export function parseProviderId(value: string | undefined): LlmProviderId | null {
  const normalized = (value || '').trim().toLowerCase();
  return PROVIDER_ALIASES[normalized] || null;
}

export function parseRouteChain(raw: string | undefined): LlmRouteHop[] {
  if (!raw?.trim()) return [];
  const hops: LlmRouteHop[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const colon = trimmed.indexOf(':');
    const providerRaw = colon >= 0 ? trimmed.slice(0, colon) : trimmed;
    const model = colon >= 0 ? trimmed.slice(colon + 1).trim() : undefined;
    const provider = parseProviderId(providerRaw);
    if (!provider) continue;
    hops.push(model ? { provider, model } : { provider });
  }
  return hops;
}

export function defaultRouteChain(): LlmRouteHop[] {
  const primary = parseProviderId(process.env.LLM_PROVIDER) || 'xai';
  const fallbackRaw = (process.env.LLM_FALLBACK || (primary === 'xai' ? 'gemini' : 'xai')).trim();
  const hops: LlmRouteHop[] = [{ provider: primary }];
  const fallback = parseProviderId(fallbackRaw);
  if (fallback && fallback !== primary) hops.push({ provider: fallback });
  return hops;
}

export function resolveTaskRoute(task: LlmTask = 'default'): LlmRouteHop[] {
  const envKey =
    task === 'evaluation'
      ? process.env.ROUTE_EVALUATION
      : task === 'summarization'
        ? process.env.ROUTE_SUMMARIZATION
        : process.env.ROUTE_DEFAULT;
  const parsed = parseRouteChain(envKey);
  if (parsed.length) return parsed;
  if (task === 'evaluation' || task === 'summarization') {
    const fallback = parseRouteChain(process.env.ROUTE_DEFAULT);
    if (fallback.length) return fallback;
  }
  return defaultRouteChain();
}
