import type { LlmProviderId, LlmRouteHop, LlmTask } from './types.ts';
import { keylessAllowed } from './openai-compat.ts';

const PROVIDER_ALIASES: Record<string, LlmProviderId> = {
  xai: 'xai',
  grok: 'xai',
  gemini: 'gemini',
  google: 'gemini',
  'google-ai-studio': 'gemini',
  'workers-ai': 'workers-ai',
  workers: 'workers-ai',
  cloudflare: 'workers-ai',
  groq: 'groq',
  openrouter: 'openrouter',
  blockrun: 'blockrun',
};

const FREE_FALLBACKS: LlmRouteHop[] = [
  { provider: 'groq', model: 'openai/gpt-oss-120b' },
  { provider: 'openrouter', model: 'google/gemma-4-31b-it:free' },
];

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

function appendUnique(hops: LlmRouteHop[], extra: LlmRouteHop[]): LlmRouteHop[] {
  const seen = new Set(hops.map((hop) => hop.provider));
  const next = [...hops];
  for (const hop of extra) {
    if (seen.has(hop.provider)) continue;
    seen.add(hop.provider);
    next.push(hop);
  }
  return next;
}

function withOptionalKeyless(hops: LlmRouteHop[], _task: LlmTask): LlmRouteHop[] {
  if (!keylessAllowed()) return hops.filter((hop) => hop.provider !== 'blockrun');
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

export function defaultFastChain(): LlmRouteHop[] {
  const groqModel = (process.env.GROQ_FAST_MODEL || 'openai/gpt-oss-120b').trim();
  return [
    { provider: 'groq', model: groqModel },
    { provider: 'gemini', model: 'gemini-3.1-flash-lite' },
    { provider: 'openrouter', model: 'google/gemma-4-31b-it:free' },
  ];
}

export function defaultExtractionChain(): LlmRouteHop[] {
  return defaultFastChain();
}

export function resolveTaskRoute(task: LlmTask = 'default'): LlmRouteHop[] {
  const envKey =
    task === 'evaluation'
      ? process.env.ROUTE_EVALUATION
      : task === 'summarization'
        ? process.env.ROUTE_SUMMARIZATION
        : task === 'extraction'
          ? process.env.ROUTE_EXTRACTION
          : task === 'routing'
            ? process.env.ROUTE_ROUTING
            : process.env.ROUTE_DEFAULT;
  const parsed = parseRouteChain(envKey);
  if (parsed.length) return withOptionalKeyless(parsed, task);

  if (task === 'extraction') {
    return withOptionalKeyless(defaultExtractionChain(), task);
  }

  if (task === 'routing') {
    return withOptionalKeyless(defaultFastChain(), task);
  }

  if (task === 'evaluation' || task === 'summarization') {
    const fallback = parseRouteChain(process.env.ROUTE_DEFAULT);
    const base = fallback.length ? fallback : defaultRouteChain();
    return withOptionalKeyless(appendUnique(base, FREE_FALLBACKS), task);
  }

  return withOptionalKeyless(appendUnique(defaultRouteChain(), FREE_FALLBACKS), task);
}
