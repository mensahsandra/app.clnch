export type UsageProviderId =
  | 'gemini'
  | 'firecrawl'
  | 'alexandria'
  | 'tinyfish'
  | 'tavily'
  | 'exa'
  | 'jina';

export type UsageFeature =
  | 'web_retrieval'
  | 'web_research'
  | 'alexandria_discovery'
  | 'alexandria_research'
  | 'browser_interaction'
  | 'ai_extraction'
  | 'ai_chat'
  | 'ai_assessment'
  | 'ai_action_prep'
  | 'agent_orchestration'
  | 'other';

export type UsageEventStatus = 'success' | 'partial' | 'failed';

export type UsageBillingStatus =
  | 'confirmed'
  | 'estimated'
  | 'unavailable'
  | 'provider_error'
  | 'discovery_free';

export type PricingSource =
  | 'provider_reported'
  | 'manual_override'
  | 'configured_default'
  | 'free_tier_capability'
  | 'unavailable'
  | 'legacy_migrated';

export interface NativeUsageUnits {
  requests?: number;
  promptTokens?: number;
  candidatesTokens?: number;
  cachedContentTokens?: number;
  thoughtsTokens?: number;
  totalTokens?: number;
  credits?: number;
  estimatedCredits?: number;
  confirmedCredits?: number | null;
  steps?: number;
  searchDepth?: 'basic' | 'advanced';
  resultsCount?: number;
  runId?: string;
}

export interface UsageEvent {
  id: string;
  requestId: string;
  traceId?: string;
  userId: string;
  accountId: string;
  sessionId: string;
  feature: UsageFeature | string;
  provider: UsageProviderId | string;
  providerCapability: string;
  endpoint?: string;
  operation?: string;
  model?: string;
  requestTimestamp: string;
  responseTimestamp: string;
  status: UsageEventStatus;
  latencyMs: number;
  retryCount: number;
  nativeUsageUnits: NativeUsageUnits;
  pricingSource: PricingSource;
  pricingVersion?: string;
  estimatedCostUsd: number | null;
  confirmedCostUsd: number | null;
  billingStatus: UsageBillingStatus;
  errorCode?: string;
  errorMessage?: string;
  observabilityDeliveryStatus?: 'sent' | 'skipped_unconfigured' | 'failed';
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface UsageEventInput {
  id?: string;
  requestId: string;
  traceId?: string;
  userId?: string;
  accountId?: string;
  sessionId?: string;
  feature: UsageFeature | string;
  provider: UsageProviderId | string;
  providerCapability: string;
  endpoint?: string;
  operation?: string;
  model?: string;
  requestTimestamp: string;
  responseTimestamp?: string;
  status: UsageEventStatus;
  latencyMs: number;
  retryCount?: number;
  nativeUsageUnits?: NativeUsageUnits;
  providerReportedCostUsd?: number | null;
  isFreeCapability?: boolean;
  errorCode?: string;
  errorMessage?: string;
  observabilityDeliveryStatus?: 'sent' | 'skipped_unconfigured' | 'failed';
  metadata?: Record<string, unknown>;
}

export interface UsageAttributionSummary {
  eventId: string;
  requestId: string;
  userId: string;
  accountId: string;
  sessionId: string;
  provider: string;
  providerCapability: string;
  nativeUsageUnits: NativeUsageUnits;
  estimatedCostUsd: number | null;
  confirmedCostUsd: number | null;
  billingStatus: UsageBillingStatus;
  pricingSource: PricingSource;
  persistenceBackend: 'supabase' | 'local_dev_file' | 'unconfigured_prod_error';
}

export interface ProviderPricingConfig {
  id: string;
  provider: UsageProviderId | string;
  capabilityOrModel: string;
  unitType: 'per_1m_tokens' | 'per_credit' | 'per_request' | 'per_step';
  unitPriceUsd: number | null;
  outputUnitPriceUsd?: number | null;
  cachedUnitPriceUsd?: number | null;
  pricingSource: PricingSource;
  version: string;
  notes?: string;
  updatedBy?: string;
  updatedAt: string;
}

export type CostAlertRuleType =
  | 'monthly_spend_threshold'
  | 'provider_spike'
  | 'account_spend_threshold'
  | 'repeated_provider_errors'
  | 'cost_divergence';

export interface UsageAlertRule {
  id: string;
  ruleType: CostAlertRuleType;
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

export interface UsageAlert {
  id: string;
  ruleId?: string;
  ruleType: CostAlertRuleType;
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
  metadata?: Record<string, unknown>;
  createdAt: string;
}

export interface BillingReconciliationRecord {
  id: string;
  provider: UsageProviderId | string;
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

export type TimeRangePreset = 'today' | '7d' | '30d' | 'month' | 'custom';

export interface UsageAnalyticsFilter {
  preset?: TimeRangePreset;
  startDate?: string;
  endDate?: string;
  provider?: string;
  userId?: string;
  accountId?: string;
  feature?: string;
  billingStatus?: UsageBillingStatus;
}

export interface ProviderBreakdownRow {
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
}

export interface AccountBreakdownRow {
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
}

export interface UserBreakdownRow {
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
}

export interface FeatureBreakdownRow {
  feature: string;
  requests: number;
  successRatePct: number;
  avgLatencyMs: number;
  estimatedCostUsd: number | null;
  confirmedCostUsd: number | null;
}

export interface DailyTimeseriesPoint {
  date: string;
  requests: number;
  errors: number;
  estimatedCostUsd: number;
  confirmedCostUsd: number;
  byProvider: Record<string, number>;
}

export interface UsageOverviewAnalytics {
  period: {
    preset: TimeRangePreset;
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
  providers: ProviderBreakdownRow[];
  accounts: AccountBreakdownRow[];
  users: UserBreakdownRow[];
  features: FeatureBreakdownRow[];
  timeseries: DailyTimeseriesPoint[];
  pricingConfigs: ProviderPricingConfig[];
  alerts: UsageAlert[];
  alertRules: UsageAlertRule[];
  reconciliations: BillingReconciliationRecord[];
  persistenceBackend: 'supabase' | 'local_dev_file' | 'unconfigured_prod_error';
}

export interface UserUsageSummary {
  userId: string;
  accountId: string;
  totalRequests: number;
  successCount: number;
  failedCount: number;
  totalTokens: number;
  totalCredits: number;
  byFeature: Array<{ feature: string; requests: number; lastUsedAt: string }>;
  byProvider: Array<{ provider: string; capability: string; requests: number }>;
  recentEvents: Array<{
    id: string;
    feature: string;
    provider: string;
    providerCapability: string;
    status: UsageEventStatus;
    latencyMs: number;
    createdAt: string;
  }>;
}
