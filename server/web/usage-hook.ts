import {
  posthogTelemetry,
  sharedUsageLedgerStore,
  UsageLedgerStore,
  UsageStoreUnavailableError,
  type NativeUsageUnits,
  type UsageAttributionSummary,
  type UsageEventInput,
} from '../usage';
import { redactSecrets } from './security';

export interface TelemetryEmissionInput {
  usageStore?: UsageLedgerStore;
  requestId?: string;
  userId?: string;
  accountId?: string;
  sessionId?: string;
  distinctId?: string;
  feature: UsageEventInput['feature'];
  provider: UsageEventInput['provider'];
  providerCapability: string;
  endpoint?: string;
  operation?: string;
  model?: string;
  startedAtMs: number;
  status: 'success' | 'partial' | 'failed';
  retryCount?: number;
  nativeUsageUnits?: NativeUsageUnits;
  providerReportedCostUsd?: number | null;
  isFreeCapability?: boolean;
  errorCode?: string;
  errorMessage?: string;
  metadata?: Record<string, unknown>;
}

export async function ensureUsageAccountingReady(usageStore?: UsageLedgerStore): Promise<void> {
  const store = usageStore ?? sharedUsageLedgerStore;
  await store.ensureUsageAccountingReady();
}

/**
 * Records an external provider request into both PostHog observability and the persistent UsageLedgerStore.
 */
export async function emitProviderUsage(
  input: TelemetryEmissionInput
): Promise<UsageAttributionSummary | undefined> {
  const store = input.usageStore ?? sharedUsageLedgerStore;
  const nowIso = new Date().toISOString();
  const startedIso = new Date(input.startedAtMs).toISOString();
  const latencyMs = Math.max(0, Date.now() - input.startedAtMs);
  const userId = (input.userId || 'anonymous').trim() || 'anonymous';
  const accountId = (input.accountId || userId).trim() || userId;
  const sessionId = (input.sessionId || 'default_session').trim() || 'default_session';
  const requestId =
    input.requestId || `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  let attribution:
    | {
        estimatedCostUsd: number | null;
        confirmedCostUsd: number | null;
        billingStatus: UsageAttributionSummary['billingStatus'];
        pricingSource: UsageAttributionSummary['pricingSource'];
      }
    | undefined;

  try {
    attribution = await store.previewCostAttribution({
      provider: input.provider,
      capabilityOrModel: input.model || input.providerCapability,
      operation: input.operation || input.providerCapability,
      status: input.status,
      nativeUsageUnits: input.nativeUsageUnits,
      providerReportedCostUsd: input.providerReportedCostUsd,
      isFreeCapability: input.isFreeCapability,
    });
  } catch {
    // Fail-open preview attribution; recordUsageEvent will evaluate or throw cleanly below
  }

  const phSpan = posthogTelemetry.recordToolSpan({
    name: `${input.provider}:${input.providerCapability}`,
    provider: String(input.provider),
    capability: input.providerCapability,
    operation: input.operation,
    userId,
    accountId,
    sessionId,
    requestId,
    distinctId: input.distinctId || (userId !== 'anonymous' ? userId : undefined),
    feature: String(input.feature),
    status: input.status,
    latencyMs,
    retryCount: input.retryCount ?? 0,
    nativeUsageUnits: {
      requests: 1,
      ...(input.nativeUsageUnits || {}),
    },
    estimatedCostUsd: attribution?.estimatedCostUsd ?? null,
    confirmedCostUsd: attribution?.confirmedCostUsd ?? input.providerReportedCostUsd ?? null,
    billingStatus: attribution?.billingStatus,
    pricingSource: attribution?.pricingSource,
    errorCode: input.errorCode,
    errorMessage: input.errorMessage,
    metadata: input.metadata,
  });

  try {
    const recorded = await store.recordUsageEvent({
      requestId,
      traceId: phSpan.traceId,
      userId,
      accountId,
      sessionId,
      feature: input.feature,
      provider: input.provider,
      providerCapability: input.providerCapability,
      endpoint: input.endpoint,
      operation: input.operation,
      model: input.model,
      requestTimestamp: startedIso,
      responseTimestamp: nowIso,
      status: input.status,
      latencyMs,
      retryCount: input.retryCount ?? 0,
      nativeUsageUnits: input.nativeUsageUnits,
      providerReportedCostUsd: input.providerReportedCostUsd,
      isFreeCapability: input.isFreeCapability,
      errorCode: input.errorCode,
      errorMessage: input.errorMessage,
      observabilityDeliveryStatus: phSpan.deliveryStatus,
      metadata: input.metadata,
    });
    return recorded.summary;
  } catch (err: unknown) {
    const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err));
    console.error('[CLNCH Usage Telemetry Error]', safeMsg);
    if (err instanceof UsageStoreUnavailableError) {
      throw err;
    }
    if (store.isStrictProductionAccounting()) {
      throw new UsageStoreUnavailableError(`Failed recording provider usage event: ${safeMsg}`);
    }
    return undefined;
  }
}

export function extractNumericField(obj: unknown, paths: string[]): number | undefined {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const p of paths) {
    const segments = p.split('.');
    let cur: any = obj;
    for (const seg of segments) {
      if (cur && typeof cur === 'object' && seg in cur) {
        cur = cur[seg];
      } else {
        cur = undefined;
        break;
      }
    }
    if (typeof cur === 'number' && Number.isFinite(cur) && cur >= 0) {
      return cur;
    }
    if (typeof cur === 'string' && /^\d+(\.\d+)?$/.test(cur.trim())) {
      const n = Number(cur.trim());
      if (Number.isFinite(n) && n >= 0) return n;
    }
  }
  return undefined;
}
