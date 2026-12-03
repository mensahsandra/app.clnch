import type {
  NativeUsageUnits,
  PricingSource,
  ProviderPricingConfig,
  UsageBillingStatus,
} from './types';

export const DEFAULT_PRICING_VERSION = '2026-12-01';

/**
 * Default transparent unit pricing catalog.
 * - Gemini token estimates are provided from published Flash pricing rates as configurable defaults.
 * - Plan-dependent external web APIs (Firecrawl, Alexandria, TinyFish, Tavily, Exa) start with
 *   unitPriceUsd = null ("unavailable") unless configured via env or Admin manual pricing overrides,
 *   ensuring CLNCH never fabricates confirmed billing numbers.
 * - Alexandria discovery (/v2/search with sources:['alexandria']) is 0 credits (free tier capability).
 */
export function getDefaultPricingConfigs(): ProviderPricingConfig[] {
  const now = '2026-12-01T00:00:00.000Z';

  const envFloat = (name: string): number | null => {
    const raw = process.env[name]?.trim();
    if (!raw) return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  };

  return [
    {
      id: 'default_gemini_flash',
      provider: 'gemini',
      capabilityOrModel: 'gemini-3.8-flash',
      unitType: 'per_1m_tokens',
      unitPriceUsd: envFloat('CLNCH_PRICE_GEMINI_INPUT_PER_1M') ?? 0.15,
      outputUnitPriceUsd: envFloat('CLNCH_PRICE_GEMINI_OUTPUT_PER_1M') ?? 0.6,
      cachedUnitPriceUsd: envFloat('CLNCH_PRICE_GEMINI_CACHED_PER_1M') ?? 0.0375,
      pricingSource: 'configured_default',
      version: DEFAULT_PRICING_VERSION,
      notes: 'USD per 1M tokens (input / output / cached). Configurable default estimate.',
      updatedAt: now,
    },
    {
      id: 'default_gemini_lite',
      provider: 'gemini',
      capabilityOrModel: 'gemini-3.1-flash-lite',
      unitType: 'per_1m_tokens',
      unitPriceUsd: envFloat('CLNCH_PRICE_GEMINI_LITE_INPUT_PER_1M') ?? 0.075,
      outputUnitPriceUsd: envFloat('CLNCH_PRICE_GEMINI_LITE_OUTPUT_PER_1M') ?? 0.3,
      cachedUnitPriceUsd: envFloat('CLNCH_PRICE_GEMINI_LITE_CACHED_PER_1M') ?? 0.01875,
      pricingSource: 'configured_default',
      version: DEFAULT_PRICING_VERSION,
      notes: 'USD per 1M tokens for lightweight Gemini model. Configurable default estimate.',
      updatedAt: now,
    },
    {
      id: 'default_firecrawl_scrape',
      provider: 'firecrawl',
      capabilityOrModel: 'url_extraction',
      unitType: 'per_credit',
      unitPriceUsd: envFloat('CLNCH_PRICE_FIRECRAWL_PER_CREDIT'),
      pricingSource:
        envFloat('CLNCH_PRICE_FIRECRAWL_PER_CREDIT') !== null ? 'configured_default' : 'unavailable',
      version: DEFAULT_PRICING_VERSION,
      notes:
        'USD per Firecrawl credit depends on plan tier. Set a manual override in Usage Intelligence to estimate USD automatically.',
      updatedAt: now,
    },
    {
      id: 'default_alexandria_discovery',
      provider: 'alexandria',
      capabilityOrModel: 'alexandria_discovery',
      unitType: 'per_credit',
      unitPriceUsd: 0,
      pricingSource: 'free_tier_capability',
      version: DEFAULT_PRICING_VERSION,
      notes: 'Alexandria tool discovery (/v2/search sources:["alexandria"]) consumes 0 credits.',
      updatedAt: now,
    },
    {
      id: 'default_alexandria_execution',
      provider: 'alexandria',
      capabilityOrModel: 'alexandria_execution',
      unitType: 'per_credit',
      unitPriceUsd:
        envFloat('CLNCH_PRICE_ALEXANDRIA_PER_CREDIT') ?? envFloat('CLNCH_PRICE_FIRECRAWL_PER_CREDIT'),
      pricingSource:
        (envFloat('CLNCH_PRICE_ALEXANDRIA_PER_CREDIT') ?? envFloat('CLNCH_PRICE_FIRECRAWL_PER_CREDIT')) !==
        null
          ? 'configured_default'
          : 'unavailable',
      version: DEFAULT_PRICING_VERSION,
      notes:
        'USD per Firecrawl Alexandria execution credit. Configure manual override matching your Firecrawl billing plan.',
      updatedAt: now,
    },
    {
      id: 'default_tinyfish_run',
      provider: 'tinyfish',
      capabilityOrModel: 'browser_retrieval',
      unitType: 'per_request',
      unitPriceUsd: envFloat('CLNCH_PRICE_TINYFISH_PER_RUN'),
      pricingSource:
        envFloat('CLNCH_PRICE_TINYFISH_PER_RUN') !== null ? 'configured_default' : 'unavailable',
      version: DEFAULT_PRICING_VERSION,
      notes: 'USD per TinyFish browser automation task (or configure manual plan unit cost).',
      updatedAt: now,
    },
    {
      id: 'default_tavily_basic',
      provider: 'tavily',
      capabilityOrModel: 'general_discovery:basic',
      unitType: 'per_credit',
      unitPriceUsd: envFloat('CLNCH_PRICE_TAVILY_PER_CREDIT'),
      pricingSource:
        envFloat('CLNCH_PRICE_TAVILY_PER_CREDIT') !== null ? 'configured_default' : 'unavailable',
      version: DEFAULT_PRICING_VERSION,
      notes: 'USD per Tavily API credit (basic depth = 1 credit unless API reports otherwise).',
      updatedAt: now,
    },
    {
      id: 'default_tavily_advanced',
      provider: 'tavily',
      capabilityOrModel: 'general_discovery:advanced',
      unitType: 'per_credit',
      unitPriceUsd: envFloat('CLNCH_PRICE_TAVILY_PER_CREDIT'),
      pricingSource:
        envFloat('CLNCH_PRICE_TAVILY_PER_CREDIT') !== null ? 'configured_default' : 'unavailable',
      version: DEFAULT_PRICING_VERSION,
      notes: 'USD per Tavily API credit (advanced depth = 2 credits unless API reports otherwise).',
      updatedAt: now,
    },
    {
      id: 'default_exa_search',
      provider: 'exa',
      capabilityOrModel: 'semantic_discovery',
      unitType: 'per_request',
      unitPriceUsd: envFloat('CLNCH_PRICE_EXA_PER_REQUEST'),
      pricingSource:
        envFloat('CLNCH_PRICE_EXA_PER_REQUEST') !== null ? 'configured_default' : 'unavailable',
      version: DEFAULT_PRICING_VERSION,
      notes: 'USD per Exa semantic search request.',
      updatedAt: now,
    },
  ];
}

function roundUsd(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function findApplicablePricingRule(
  configs: ProviderPricingConfig[],
  params: {
    provider: string;
    capabilityOrModel?: string;
    operation?: string;
    searchDepth?: string;
  }
): ProviderPricingConfig | undefined {
  const provider = params.provider.toLowerCase();
  const candidates = configs.filter((c) => c.provider.toLowerCase() === provider);
  if (candidates.length === 0) return undefined;

  const keysToTry = [
    params.capabilityOrModel,
    params.operation && params.searchDepth ? `${params.operation}:${params.searchDepth}` : undefined,
    params.operation,
    'default',
  ]
    .filter((k): k is string => Boolean(k && k.trim()))
    .map((k) => k.trim().toLowerCase());

  // Prefer manual overrides over defaults when both exist for the same key
  const sorted = [...candidates].sort((a, b) => {
    if (a.pricingSource === 'manual_override' && b.pricingSource !== 'manual_override') return -1;
    if (a.pricingSource !== 'manual_override' && b.pricingSource === 'manual_override') return 1;
    return 0;
  });

  for (const key of keysToTry) {
    const exact = sorted.find((c) => c.capabilityOrModel.toLowerCase() === key);
    if (exact) return exact;
  }

  // Fallback for Gemini models with date suffixes or variants
  if (provider === 'gemini') {
    if (params.capabilityOrModel?.toLowerCase().includes('lite')) {
      return sorted.find((c) => c.capabilityOrModel.toLowerCase().includes('lite')) ?? sorted[0];
    }
    return sorted[0];
  }

  return sorted[0];
}

export interface ComputedCostAttribution {
  estimatedCostUsd: number | null;
  confirmedCostUsd: number | null;
  billingStatus: UsageBillingStatus;
  pricingSource: PricingSource;
  pricingVersion?: string;
}

/**
 * Computes honest estimated vs confirmed vs unavailable USD cost attribution.
 * Never fabricates confirmed billing when provider API did not supply it.
 */
export function computeUsageCostAttribution(params: {
  provider: string;
  capabilityOrModel?: string;
  operation?: string;
  status: 'success' | 'partial' | 'failed';
  nativeUnits: NativeUsageUnits;
  providerReportedCostUsd?: number | null;
  isFreeCapability?: boolean;
  pricingConfigs: ProviderPricingConfig[];
}): ComputedCostAttribution {
  // 1. Confirmed cost returned explicitly by provider API
  if (
    typeof params.providerReportedCostUsd === 'number' &&
    Number.isFinite(params.providerReportedCostUsd) &&
    params.providerReportedCostUsd >= 0
  ) {
    return {
      estimatedCostUsd: roundUsd(params.providerReportedCostUsd),
      confirmedCostUsd: roundUsd(params.providerReportedCostUsd),
      billingStatus: 'confirmed',
      pricingSource: 'provider_reported',
      pricingVersion: DEFAULT_PRICING_VERSION,
    };
  }

  // 2. Known free capability (e.g. Alexandria discovery or documented 0-credit free tool)
  if (params.isFreeCapability) {
    return {
      estimatedCostUsd: 0,
      confirmedCostUsd: null,
      billingStatus: params.provider === 'alexandria' && params.operation === 'alexandria_discovery' ? 'discovery_free' : 'estimated',
      pricingSource: 'free_tier_capability',
      pricingVersion: DEFAULT_PRICING_VERSION,
    };
  }

  // 3. Failed provider call without confirmed billing charges
  const creditsUsed =
    typeof params.nativeUnits.confirmedCredits === 'number'
      ? params.nativeUnits.confirmedCredits
      : typeof params.nativeUnits.credits === 'number'
        ? params.nativeUnits.credits
        : typeof params.nativeUnits.estimatedCredits === 'number'
          ? params.nativeUnits.estimatedCredits
          : undefined;

  if (
    params.status === 'failed' &&
    (!creditsUsed || creditsUsed <= 0) &&
    !(params.nativeUnits.totalTokens && params.nativeUnits.totalTokens > 0)
  ) {
    return {
      estimatedCostUsd: null,
      confirmedCostUsd: null,
      billingStatus: 'provider_error',
      pricingSource: 'unavailable',
    };
  }

  // 4. Match configured or manual pricing rule
  const rule = findApplicablePricingRule(params.pricingConfigs, {
    provider: params.provider,
    capabilityOrModel: params.capabilityOrModel,
    operation: params.operation,
    searchDepth: params.nativeUnits.searchDepth,
  });

  if (!rule || rule.unitPriceUsd === null || !Number.isFinite(rule.unitPriceUsd)) {
    return {
      estimatedCostUsd: null,
      confirmedCostUsd: null,
      billingStatus: 'unavailable',
      pricingSource: 'unavailable',
      pricingVersion: rule?.version,
    };
  }

  if (rule.unitType === 'per_1m_tokens') {
    const promptTokens = Math.max(0, params.nativeUnits.promptTokens ?? 0);
    const cachedTokens = Math.max(0, params.nativeUnits.cachedContentTokens ?? 0);
    const uncachedPromptTokens = Math.max(0, promptTokens - cachedTokens);
    const outputTokens =
      Math.max(0, params.nativeUnits.candidatesTokens ?? 0) +
      Math.max(0, params.nativeUnits.thoughtsTokens ?? 0);

    const inputRate = rule.unitPriceUsd;
    const outputRate = rule.outputUnitPriceUsd ?? rule.unitPriceUsd;
    const cachedRate = rule.cachedUnitPriceUsd ?? inputRate;

    const estimated =
      (uncachedPromptTokens / 1_000_000) * inputRate +
      (cachedTokens / 1_000_000) * cachedRate +
      (outputTokens / 1_000_000) * outputRate;

    return {
      estimatedCostUsd: roundUsd(estimated),
      confirmedCostUsd: null,
      billingStatus: 'estimated',
      pricingSource: rule.pricingSource,
      pricingVersion: rule.version,
    };
  }

  if (rule.unitType === 'per_credit') {
    const units = creditsUsed ?? params.nativeUnits.requests ?? 1;
    return {
      estimatedCostUsd: roundUsd(Math.max(0, units) * rule.unitPriceUsd),
      confirmedCostUsd: null,
      billingStatus: 'estimated',
      pricingSource: rule.pricingSource,
      pricingVersion: rule.version,
    };
  }

  if (rule.unitType === 'per_step') {
    const steps = Math.max(1, params.nativeUnits.steps ?? 1);
    return {
      estimatedCostUsd: roundUsd(steps * rule.unitPriceUsd),
      confirmedCostUsd: null,
      billingStatus: 'estimated',
      pricingSource: rule.pricingSource,
      pricingVersion: rule.version,
    };
  }

  // per_request
  const reqCount = Math.max(1, params.nativeUnits.requests ?? 1);
  return {
    estimatedCostUsd: roundUsd(reqCount * rule.unitPriceUsd),
    confirmedCostUsd: null,
    billingStatus: 'estimated',
    pricingSource: rule.pricingSource,
    pricingVersion: rule.version,
  };
}
