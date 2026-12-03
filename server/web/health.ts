import { posthogTelemetry, sharedUsageLedgerStore } from '../usage';
import { redactSecrets } from './security';
import type {
  ProviderHealthMetrics,
  WebCapability,
  WebIntelligenceHealthSnapshot,
  WebProviderId,
  WebRetrievalResult,
} from './types';

interface MutableMetrics {
  provider: WebProviderId | 'alexandria';
  capability: WebCapability | 'specialized';
  totalRequests: number;
  successCount: number;
  partialCount: number;
  failureCount: number;
  timeoutCount: number;
  rateLimitCount: number;
  authErrorCount: number;
  fallbackCount: number;
  totalDurationMs: number;
  lastResponseMs?: number;
  lastUsedAt?: string;
  lastErrorCode?: string;
  lastErrorAt?: string;
}

const PROVIDER_CAPABILITY_MAP: Record<WebProviderId | 'alexandria', WebCapability | 'specialized'> = {
  firecrawl: 'retrieval',
  tinyfish: 'interaction',
  tavily: 'discovery',
  exa: 'discovery',
  jina: 'retrieval',
  alexandria: 'specialized',
};

const metricsStore = new Map<WebProviderId | 'alexandria', MutableMetrics>();

let alexandriaDiscoveryCount = 0;
let alexandriaExecutionCount = 0;
let alexandriaCreditsReported = 0;

function getOrCreateMetrics(provider: WebProviderId | 'alexandria'): MutableMetrics {
  let entry = metricsStore.get(provider);
  if (!entry) {
    entry = {
      provider,
      capability: PROVIDER_CAPABILITY_MAP[provider],
      totalRequests: 0,
      successCount: 0,
      partialCount: 0,
      failureCount: 0,
      timeoutCount: 0,
      rateLimitCount: 0,
      authErrorCount: 0,
      fallbackCount: 0,
      totalDurationMs: 0,
    };
    metricsStore.set(provider, entry);
  }
  return entry;
}

export function isProviderConfigured(provider: WebProviderId | 'alexandria'): boolean {
  switch (provider) {
    case 'firecrawl':
    case 'alexandria':
      return Boolean(process.env.FIRECRAWL_API_KEY?.trim());
    case 'tinyfish':
      return Boolean(process.env.TINYFISH_API_KEY?.trim());
    case 'tavily':
      return Boolean(process.env.TAVILY_API_KEY?.trim());
    case 'exa':
      return Boolean(process.env.EXA_API_KEY?.trim());
    case 'jina':
      return process.env.ENABLE_JINA_READER === 'true';
  }
}

export function recordProviderOutcome(params: {
  provider: WebProviderId | 'alexandria';
  status: WebRetrievalResult['status'];
  durationMs: number;
  errorCode?: string;
  usedAsFallback?: boolean;
}): void {
  const m = getOrCreateMetrics(params.provider);
  m.totalRequests += 1;
  m.totalDurationMs += Math.max(0, params.durationMs);
  m.lastResponseMs = Math.max(0, params.durationMs);
  m.lastUsedAt = new Date().toISOString();

  if (params.usedAsFallback) {
    m.fallbackCount += 1;
  }

  if (params.status === 'success') {
    m.successCount += 1;
  } else if (params.status === 'partial') {
    m.partialCount += 1;
  } else {
    m.failureCount += 1;
    m.lastErrorCode = params.errorCode || 'UNKNOWN_ERROR';
    m.lastErrorAt = m.lastUsedAt;

    if (params.errorCode === 'TIMEOUT') m.timeoutCount += 1;
    if (params.errorCode === 'RATE_LIMIT' || params.errorCode === 'QUOTA_EXCEEDED') {
      m.rateLimitCount += 1;
    }
    if (params.errorCode === 'AUTH_ERROR' || params.errorCode === 'MISSING_CREDENTIALS') {
      m.authErrorCount += 1;
    }
  }
}

export function recordAlexandriaDiscovery(): void {
  alexandriaDiscoveryCount += 1;
}

export function recordAlexandriaExecution(creditsReported: number): void {
  alexandriaExecutionCount += 1;
  if (Number.isFinite(creditsReported) && creditsReported > 0) {
    alexandriaCreditsReported += creditsReported;
  }
}

export function resetWebHealthMetrics(): void {
  metricsStore.clear();
  alexandriaDiscoveryCount = 0;
  alexandriaExecutionCount = 0;
  alexandriaCreditsReported = 0;
}

function computeProviderStatus(
  _provider: WebProviderId | 'alexandria',
  configured: boolean,
  m: MutableMetrics
): ProviderHealthMetrics['status'] {
  if (!configured) return 'unconfigured';
  if (m.totalRequests === 0) return 'available';
  if (m.authErrorCount > 0 && m.successCount === 0) return 'unavailable';
  const failRate = m.failureCount / m.totalRequests;
  if (failRate >= 0.8 && m.failureCount >= 2) return 'unavailable';
  if (failRate > 0.25 || m.rateLimitCount > 0 || m.timeoutCount > 0) return 'degraded';
  return 'available';
}

export function getWebIntelligenceHealth(): WebIntelligenceHealthSnapshot {
  const providersToReport: Array<WebProviderId | 'alexandria'> = [
    'firecrawl',
    'tavily',
    'tinyfish',
    'exa',
    'alexandria',
  ];

  const providers: Record<string, ProviderHealthMetrics> = {};
  let anyConfigured = false;
  let anyDegraded = false;

  for (const p of providersToReport) {
    const configured = isProviderConfigured(p);
    if (configured) anyConfigured = true;

    const m = getOrCreateMetrics(p);
    const status = computeProviderStatus(p, configured, m);
    if (status === 'degraded' || (configured && status === 'unavailable')) {
      anyDegraded = true;
    }

    providers[p] = {
      provider: p,
      capability: m.capability,
      configured,
      status,
      totalRequests: m.totalRequests,
      successCount: m.successCount,
      partialCount: m.partialCount,
      failureCount: m.failureCount,
      timeoutCount: m.timeoutCount,
      rateLimitCount: m.rateLimitCount,
      authErrorCount: m.authErrorCount,
      fallbackCount: m.fallbackCount,
      averageResponseMs: m.totalRequests > 0 ? Math.round(m.totalDurationMs / m.totalRequests) : 0,
      lastResponseMs: m.lastResponseMs,
      lastUsedAt: m.lastUsedAt,
      lastErrorCode: m.lastErrorCode,
      lastErrorAt: m.lastErrorAt,
    };
  }

  const phHealth = posthogTelemetry.getHealth();
  const persistenceBackend = sharedUsageLedgerStore.getPersistenceBackend();
  if (persistenceBackend === 'unconfigured_prod_error') {
    anyDegraded = true;
  }

  return {
    status: !anyConfigured ? 'unconfigured' : anyDegraded ? 'degraded' : 'ok',
    providers,
    alexandriaUsage: {
      unrestrictedExecution: true,
      discoveryCount: alexandriaDiscoveryCount,
      executionCount: alexandriaExecutionCount,
      providerCreditsReported: alexandriaCreditsReported,
    },
    usageObservability: {
      persistenceBackend,
      posthogConfigured: phHealth.configured,
      posthogEnabled: phHealth.enabled,
      posthogDeliveryFailures: phHealth.deliveryFailures,
      lastPosthogError: phHealth.lastDeliveryError,
    },
  };
}

export async function getWebIntelligenceHealthAsync(): Promise<WebIntelligenceHealthSnapshot> {
  return getWebIntelligenceHealth();
}

/**
 * Structured, secret-safe logger for Web Intelligence routing, usage metering, and execution.
 */
export function logWebEvent(event: {
  level?: 'info' | 'warn' | 'error';
  stage: string;
  provider?: string;
  capability?: string;
  status?: string;
  durationMs?: number;
  host?: string;
  failureCode?: string;
  fallbackUsed?: boolean;
  userId?: string;
  accountId?: string;
  sessionId?: string;
  toolIdentifier?: string;
  billingStatus?: string;
  message: string;
}): void {
  const payload = {
    ts: new Date().toISOString(),
    component: 'clnch-web-intelligence',
    stage: event.stage,
    provider: event.provider,
    capability: event.capability,
    status: event.status,
    durationMs: event.durationMs,
    host: event.host,
    failureCode: event.failureCode,
    fallbackUsed: event.fallbackUsed,
    userId: event.userId,
    accountId: event.accountId,
    sessionId: event.sessionId,
    toolIdentifier: event.toolIdentifier,
    billingStatus: event.billingStatus,
    message: redactSecrets(event.message),
  };

  if (event.level === 'error') {
    console.error(JSON.stringify(payload));
  } else if (event.level === 'warn') {
    console.warn(JSON.stringify(payload));
  } else if (process.env.WEB_INTELLIGENCE_DEBUG === 'true') {
    console.info(JSON.stringify(payload));
  }
}
