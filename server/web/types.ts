import type { UsageAttributionSummary, UsageFeature } from '../usage/types';

export type WebProviderId = 'firecrawl' | 'tinyfish' | 'tavily' | 'exa' | 'jina';

export type WebCapability = 'discovery' | 'retrieval' | 'interaction';

export type WebSubCapability =
  | 'url_extraction'
  | 'general_discovery'
  | 'semantic_discovery'
  | 'alexandria_discovery'
  | 'alexandria_execution'
  | 'browser_retrieval';

export type RetrievalFailureCode =
  | 'MISSING_CREDENTIALS'
  | 'CONFIGURATION_ERROR'
  | 'INVALID_URL'
  | 'SSRF_BLOCKED'
  | 'AUTH_ERROR'
  | 'INVALID_REQUEST'
  | 'RATE_LIMIT'
  | 'QUOTA_EXCEEDED'
  | 'TIMEOUT'
  | 'PROVIDER_UNAVAILABLE'
  | 'BLOCKED_PAGE'
  | 'INSUFFICIENT_CONTENT'
  | 'UNSUPPORTED_BEHAVIOR'
  | 'CONTRACT_VALIDATION_FAILED'
  | 'UNTRUSTED_ACTION_BLOCKED'
  | 'UNKNOWN_ERROR';

export interface AlexandriaPricingInfo {
  credits?: number;
  estimatedCredits?: number;
  isFree?: boolean;
  currency?: string;
  priceText?: string;
  known: boolean;
}

export interface AlexandriaDiscoveredTool {
  provider: string;
  capability: string;
  description: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  pricing: AlexandriaPricingInfo;
  rawContract?: Record<string, unknown>;
}

export interface RetrievalProvenance {
  origin: 'direct_source' | 'provider_extraction' | 'specialized_connector';
  retrievedFromUrl?: string;
  retrievedAt: string;
  provider: WebProviderId;
  capability: WebCapability;
  subCapability?: WebSubCapability;
  toolIdentifier?: string;
  toolDescription?: string;
  pricing?: AlexandriaPricingInfo;
  usageAttribution?: UsageAttributionSummary;
  limitations?: string[];
  sourceVerified: boolean;
  untrustedInputTagged?: boolean;
  promptInjectionSignals?: string[];
}

export interface RetrievalRoutingMetadata {
  selectedProvider: WebProviderId;
  attemptedProviders: WebProviderId[];
  fallbackUsed: boolean;
  reason: string;
  durationMs: number;
  retriesAttempted: number;
}

export interface WebSourceReference {
  url: string;
  title?: string;
  snippet?: string;
  publishedDate?: string;
  score?: number;
  provider?: string;
}

export interface WebRetrievalError {
  code?: RetrievalFailureCode | string;
  message: string;
  retryable?: boolean;
  httpStatus?: number;
}

export interface WebRetrievalResult {
  url: string;
  title?: string;
  description?: string;
  content: string;
  contentType?: string;

  provider: WebProviderId;
  capability: WebCapability;
  subCapability?: WebSubCapability;

  status: 'success' | 'partial' | 'failed';
  retrievedAt: string;

  metadata?: Record<string, unknown>;

  sources?: WebSourceReference[];
  provenance?: RetrievalProvenance;
  routing?: RetrievalRoutingMetadata;
  usageAttribution?: UsageAttributionSummary;

  error?: WebRetrievalError;
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface WebRetrievalRequest {
  url?: string;
  query?: string;
  /** Authenticated server-resolved internal user ID for metering attribution */
  userId?: string;
  /** Authenticated server-resolved account / tenant ID for metering attribution */
  accountId?: string;
  /** Session ID for usage correlation */
  sessionId?: string;
  /** CLNCH product feature attribution */
  feature?: UsageFeature | string;
  /** Correlation request ID */
  requestId?: string;
  intent?:
    | 'auto'
    | 'url_extraction'
    | 'web_discovery'
    | 'semantic_discovery'
    | 'specialized_data'
    | 'browser_interaction';
  interactionGoal?: string;
  requiresJavascript?: boolean;
  requiresInteraction?: boolean;
  allowFallback?: boolean;
  maxResults?: number;
  searchDepth?: 'basic' | 'advanced';
  topic?: 'general' | 'news' | 'finance';
  includeDomains?: string[];
  excludeDomains?: string[];
  timeoutMs?: number;
  maxRetries?: number;
  /** Optional explicit Alexandria options when executing a previously inspected tool */
  alexandriaTool?: {
    provider: string;
    capability: string;
    options?: Record<string, unknown>;
  };
  /** Set true ONLY behind verified CLNCH Human Approval Gate */
  humanApprovedAction?: boolean;
}

export interface WebProviderAdapter {
  readonly id: WebProviderId;
  readonly capability: WebCapability;
  isConfigured(): boolean;
  execute(request: WebRetrievalRequest, meta?: { retryCount?: number }): Promise<WebRetrievalResult>;
}

export interface ProviderHealthMetrics {
  provider: WebProviderId | 'alexandria';
  capability: WebCapability | 'specialized';
  configured: boolean;
  status: 'available' | 'degraded' | 'unavailable' | 'unconfigured';
  totalRequests: number;
  successCount: number;
  partialCount: number;
  failureCount: number;
  timeoutCount: number;
  rateLimitCount: number;
  authErrorCount: number;
  fallbackCount: number;
  averageResponseMs: number;
  lastResponseMs?: number;
  lastUsedAt?: string;
  lastErrorCode?: string;
  lastErrorAt?: string;
}

export interface WebIntelligenceHealthSnapshot {
  status: 'ok' | 'degraded' | 'unconfigured';
  providers: Record<string, ProviderHealthMetrics>;
  alexandriaUsage: {
    unrestrictedExecution: true;
    discoveryCount: number;
    executionCount: number;
    providerCreditsReported: number;
  };
  usageObservability: {
    persistenceBackend: 'supabase' | 'local_dev_file' | 'unconfigured_prod_error';
    posthogConfigured: boolean;
    posthogEnabled: boolean;
    posthogDeliveryFailures: number;
    lastPosthogError?: string;
  };
}
