import { supabase } from './supabase';

export type AdminTimePreset = 'today' | '7d' | '30d' | 'month' | 'custom';

export interface AdminProviderPricingConfig {
  id: string;
  provider: string;
  capabilityOrModel: string;
  unitType: 'per_1m_tokens' | 'per_credit' | 'per_request' | 'per_step';
  unitPriceUsd: number | null;
  outputUnitPriceUsd?: number | null;
  cachedUnitPriceUsd?: number | null;
  pricingSource: string;
  version: string;
  notes?: string;
  updatedBy?: string;
  updatedAt: string;
}

export interface AdminUsageAlertRule {
  id: string;
  ruleType:
    | 'monthly_spend_threshold'
    | 'provider_spike'
    | 'account_spend_threshold'
    | 'repeated_provider_errors'
    | 'cost_divergence';
  name: string;
  enabled: boolean;
  thresholdValue: number;
  windowHours: number;
  provider?: string;
  accountId?: string;
  cooldownMinutes: number;
  updatedBy?: string;
  updatedAt: string;
}

export interface AdminUsageAlert {
  id: string;
  ruleId?: string;
  ruleType: string;
  severity: 'info' | 'warning' | 'critical';
  title: string;
  message: string;
  provider?: string;
  accountId?: string;
  metricValue: number | null;
  thresholdValue: number | null;
  acknowledged: boolean;
  acknowledgedBy?: string;
  acknowledgedAt?: string;
  createdAt: string;
}

export interface AdminBillingReconciliation {
  id: string;
  provider: string;
  periodStart: string;
  periodEnd: string;
  internalRequestCount: number;
  internalNativeUnits: Record<string, number>;
  internalEstimatedUsd: number | null;
  providerReportedUsage: Record<string, unknown>;
  providerConfirmedBilledUsd: number;
  unreconciledUsd: number | null;
  divergencePct: number | null;
  status: 'reconciled' | 'discrepancy_flagged' | 'pending';
  notes?: string;
  createdBy?: string;
  createdAt: string;
}

export interface AdminUsageEvent {
  id: string;
  requestId: string;
  traceId?: string;
  userId: string;
  accountId: string;
  sessionId: string;
  feature: string;
  provider: string;
  providerCapability: string;
  model?: string;
  requestTimestamp: string;
  responseTimestamp: string;
  status: 'success' | 'partial' | 'failed';
  latencyMs: number;
  retryCount: number;
  nativeUsageUnits: {
    requests?: number;
    promptTokens?: number;
    candidatesTokens?: number;
    totalTokens?: number;
    credits?: number;
    confirmedCredits?: number | null;
    steps?: number;
  };
  pricingSource: string;
  estimatedCostUsd: number | null;
  confirmedCostUsd: number | null;
  billingStatus: 'confirmed' | 'estimated' | 'unavailable' | 'provider_error' | 'discovery_free';
  errorCode?: string;
  errorMessage?: string;
  observabilityDeliveryStatus?: string;
  createdAt: string;
}

export interface AdminOverviewResponse {
  period: {
    preset: AdminTimePreset;
    startDate: string;
    endDate: string;
  };
  totals: {
    totalRequests: number;
    successCount: number;
    partialCount: number;
    failedCount: number;
    errorRatePct: number;
    avgLatencyMs: number;
    activeUsers: number;
    activeAccounts: number;
    activeSessions: number;
    totalTokensIn: number;
    totalTokensOut: number;
    totalCreditsConsumed: number;
    totalEstimatedCostUsd: number;
    totalConfirmedCostUsd: number;
    unreconciledEstimatedUsd: number;
    unavailableCostEvents: number;
    discoveryFreeEvents: number;
  };
  providers: Array<{
    provider: string;
    requests: number;
    successCount: number;
    partialCount: number;
    failedCount: number;
    retryCount: number;
    avgLatencyMs: number;
    totalCredits: number;
    totalTokensIn: number;
    totalTokensOut: number;
    totalSteps: number;
    discoveryCount: number;
    executionCount: number;
    estimatedCostUsd: number | null;
    confirmedCostUsd: number | null;
    unavailableCostRequests: number;
    quotaErrorCount: number;
  }>;
  accounts: Array<{
    accountId: string;
    userCount: number;
    sessionCount: number;
    requests: number;
    failedCount: number;
    totalCredits: number;
    totalTokens: number;
    estimatedCostUsd: number | null;
    confirmedCostUsd: number | null;
    topProvider: string;
    lastActiveAt: string;
  }>;
  users: Array<{
    userId: string;
    accountId: string;
    sessionCount: number;
    requests: number;
    failedCount: number;
    totalCredits: number;
    totalTokens: number;
    estimatedCostUsd: number | null;
    confirmedCostUsd: number | null;
    lastActiveAt: string;
  }>;
  features: Array<{
    feature: string;
    requests: number;
    successRatePct: number;
    avgLatencyMs: number;
    estimatedCostUsd: number | null;
    confirmedCostUsd: number | null;
  }>;
  timeseries: Array<{
    date: string;
    requests: number;
    errors: number;
    estimatedCostUsd: number;
    confirmedCostUsd: number;
    byProvider: Record<string, number>;
  }>;
  pricingConfigs: AdminProviderPricingConfig[];
  alerts: AdminUsageAlert[];
  alertRules: AdminUsageAlertRule[];
  reconciliations: AdminBillingReconciliation[];
  persistenceBackend: 'supabase' | 'local_dev_file' | 'unconfigured_prod_error';
  posthogHealth?: {
    configured: boolean;
    enabled: boolean;
    host: string;
    deliveryFailures: number;
    lastDeliveryError?: string;
    eventsAttempted: number;
    eventsCaptured: number;
    tracesAttempted: number;
    tracesDelivered: number;
  };
}

export class AdminApiError extends Error {
  public readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function getAccessToken(explicitToken?: string): Promise<string | null> {
  if (explicitToken) return explicitToken;
  try {
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token ?? null;
  } catch {
    return null;
  }
}

async function authHeaders(explicitToken?: string): Promise<Record<string, string>> {
  const token = await getAccessToken(explicitToken);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

export async function checkAdminAccess(
  explicitToken?: string
): Promise<{ authenticated: boolean; isAdmin: boolean }> {
  try {
    const headers = await authHeaders(explicitToken);
    const res = await fetch('/api/admin/access', { headers });
    if (!res.ok) return { authenticated: false, isAdmin: false };
    return (await res.json()) as { authenticated: boolean; isAdmin: boolean };
  } catch {
    return { authenticated: false, isAdmin: false };
  }
}

export async function fetchAdminUsageOverview(
  params: {
    preset: AdminTimePreset;
    startDate?: string;
    endDate?: string;
    provider?: string;
    feature?: string;
  },
  explicitToken?: string
): Promise<AdminOverviewResponse> {
  const query = new URLSearchParams();
  query.set('preset', params.preset);
  if (params.preset === 'custom' && params.startDate) query.set('startDate', params.startDate);
  if (params.preset === 'custom' && params.endDate) query.set('endDate', params.endDate);
  if (params.provider && params.provider !== 'all') query.set('provider', params.provider);
  if (params.feature && params.feature !== 'all') query.set('feature', params.feature);

  const headers = await authHeaders(explicitToken);
  const res = await fetch(`/api/admin/usage/overview?${query.toString()}`, { headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new AdminApiError(data.error || `Failed to load analytics (HTTP ${res.status})`, res.status);
  }
  return data as AdminOverviewResponse;
}

export async function fetchAdminUsageEvents(
  params: {
    preset: AdminTimePreset;
    startDate?: string;
    endDate?: string;
    provider?: string;
    feature?: string;
    limit?: number;
  },
  explicitToken?: string
): Promise<AdminUsageEvent[]> {
  const query = new URLSearchParams();
  query.set('preset', params.preset);
  if (params.preset === 'custom' && params.startDate) query.set('startDate', params.startDate);
  if (params.preset === 'custom' && params.endDate) query.set('endDate', params.endDate);
  if (params.provider && params.provider !== 'all') query.set('provider', params.provider);
  if (params.feature && params.feature !== 'all') query.set('feature', params.feature);
  query.set('limit', String(params.limit ?? 100));

  const headers = await authHeaders(explicitToken);
  const res = await fetch(`/api/admin/usage/events?${query.toString()}`, { headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new AdminApiError(data.error || `Failed to load events (HTTP ${res.status})`, res.status);
  }
  return Array.isArray(data.events) ? data.events : [];
}

export async function saveAdminPricingConfig(
  payload: {
    provider: string;
    capabilityOrModel: string;
    unitType: 'per_1m_tokens' | 'per_credit' | 'per_request' | 'per_step';
    unitPriceUsd: number | null;
    outputUnitPriceUsd?: number | null;
    notes?: string;
  },
  explicitToken?: string
): Promise<AdminProviderPricingConfig> {
  const headers = await authHeaders(explicitToken);
  const res = await fetch('/api/admin/pricing', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new AdminApiError(data.error || `Failed to save pricing (HTTP ${res.status})`, res.status);
  }
  return data.config as AdminProviderPricingConfig;
}

export async function saveAdminAlertRule(
  payload: {
    id?: string;
    ruleType: AdminUsageAlertRule['ruleType'];
    name: string;
    enabled: boolean;
    thresholdValue: number;
    windowHours: number;
    provider?: string;
    cooldownMinutes?: number;
  },
  explicitToken?: string
): Promise<AdminUsageAlertRule> {
  const headers = await authHeaders(explicitToken);
  const res = await fetch('/api/admin/alerts/rules', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new AdminApiError(data.error || `Failed to update rule (HTTP ${res.status})`, res.status);
  }
  return data.rule as AdminUsageAlertRule;
}

export async function acknowledgeAdminAlert(
  alertId: string,
  explicitToken?: string
): Promise<AdminUsageAlert> {
  const headers = await authHeaders(explicitToken);
  const res = await fetch(`/api/admin/alerts/${encodeURIComponent(alertId)}/ack`, {
    method: 'POST',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new AdminApiError(data.error || `Failed to acknowledge alert (HTTP ${res.status})`, res.status);
  }
  return data.alert as AdminUsageAlert;
}

export async function submitAdminReconciliation(
  payload: {
    provider: string;
    periodStart: string;
    periodEnd: string;
    providerConfirmedBilledUsd: number;
    providerReportedUsage?: Record<string, unknown>;
    notes?: string;
  },
  explicitToken?: string
): Promise<AdminBillingReconciliation> {
  const headers = await authHeaders(explicitToken);
  const res = await fetch('/api/admin/reconcile', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new AdminApiError(data.error || `Reconciliation failed (HTTP ${res.status})`, res.status);
  }
  return data.reconciliation as AdminBillingReconciliation;
}
