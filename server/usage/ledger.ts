import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getServerSupabaseClient } from '../agent/supabase-client';
import { redactSecrets } from '../web/security';
import {
  evaluateAlertsForEvent,
  evaluateCostDivergenceAlert,
  getDefaultAlertRules,
} from './alerts';
import { computeUsageCostAttribution, getDefaultPricingConfigs } from './pricing';
import type {
  AccountBreakdownRow,
  BillingReconciliationRecord,
  DailyTimeseriesPoint,
  FeatureBreakdownRow,
  ProviderBreakdownRow,
  ProviderPricingConfig,
  TimeRangePreset,
  UsageAlert,
  UsageAlertRule,
  UsageAnalyticsFilter,
  UsageAttributionSummary,
  UsageEvent,
  UsageEventInput,
  UsageOverviewAnalytics,
  UserBreakdownRow,
  UserUsageSummary,
} from './types';

interface PersistedUsageState {
  events: UsageEvent[];
  pricingConfigs: ProviderPricingConfig[];
  alertRules: UsageAlertRule[];
  alerts: UsageAlert[];
  reconciliations: BillingReconciliationRecord[];
  migratedLegacyFile?: boolean;
}

const DEFAULT_DATA_DIR = path.join(process.cwd(), '.data');
const DEFAULT_USAGE_STORE_FILE = path.join(DEFAULT_DATA_DIR, 'usage-ledger.json');
const LEGACY_GOVERNANCE_FILE = path.join(DEFAULT_DATA_DIR, 'alexandria-governance.json');

export class UsageStoreUnavailableError extends Error {
  public readonly code = 'USAGE_STORE_UNAVAILABLE';
  constructor(message: string) {
    super(message);
    this.name = 'UsageStoreUnavailableError';
  }
}

function getEffectiveEventUsd(event: UsageEvent): number {
  if (typeof event.confirmedCostUsd === 'number' && Number.isFinite(event.confirmedCostUsd)) {
    return event.confirmedCostUsd;
  }
  if (typeof event.estimatedCostUsd === 'number' && Number.isFinite(event.estimatedCostUsd)) {
    return event.estimatedCostUsd;
  }
  return 0;
}

export function resolveTimeWindow(filter?: UsageAnalyticsFilter): {
  preset: TimeRangePreset;
  startDate: Date;
  endDate: Date;
} {
  const now = new Date();
  const preset: TimeRangePreset = filter?.preset ?? '30d';

  if (preset === 'custom' && filter?.startDate) {
    const start = new Date(filter.startDate);
    const end = filter.endDate ? new Date(filter.endDate) : now;
    if (!isNaN(start.getTime()) && !isNaN(end.getTime())) {
      // If endDate is YYYY-MM-DD, include entire end day
      if (filter.endDate && /^\d{4}-\d{2}-\d{2}$/.test(filter.endDate.trim())) {
        end.setUTCHours(23, 59, 59, 999);
      }
      return { preset, startDate: start, endDate: end };
    }
  }

  if (preset === 'today') {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0));
    return { preset, startDate: start, endDate: now };
  }

  if (preset === '7d') {
    const start = new Date(now.getTime() - 7 * 24 * 3_600_000);
    return { preset, startDate: start, endDate: now };
  }

  if (preset === 'month') {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
    return { preset, startDate: start, endDate: now };
  }

  // Default: last 30 days
  const start = new Date(now.getTime() - 30 * 24 * 3_600_000);
  return { preset: '30d', startDate: start, endDate: now };
}

function isMissingUsageTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = String(error.code || '').toUpperCase();
  const msg = String(error.message || '').toLowerCase();
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache') ||
    (msg.includes('relation') && msg.includes('does not exist'))
  );
}

export class UsageLedgerStore {
  private readonly storeFilePath: string;
  private readonly legacyGovernanceFilePath: string;
  private readonly useSupabase: boolean;
  private readonly supabaseClientOverride?: SupabaseClient | null;
  private readonly enforceProdDatabase: boolean;
  private readonly allowLocalFileFallback: boolean;
  private readonly lockQueues = new Map<string, Promise<unknown>>();
  private supabaseSchemaMissingUntil = 0;
  private supabaseSchemaVerifiedUntil = 0;
  private hasLoggedMissingSchemaWarning = false;

  constructor(options?: {
    storeFilePath?: string;
    legacyGovernanceFilePath?: string;
    disableSupabase?: boolean;
    supabaseClient?: SupabaseClient | null;
    enforceProdDatabase?: boolean;
    allowLocalFileFallback?: boolean;
  }) {
    this.storeFilePath = options?.storeFilePath ?? DEFAULT_USAGE_STORE_FILE;
    this.legacyGovernanceFilePath = options?.legacyGovernanceFilePath ?? LEGACY_GOVERNANCE_FILE;
    this.useSupabase = !options?.disableSupabase;
    this.supabaseClientOverride = options?.supabaseClient;
    this.enforceProdDatabase = options?.enforceProdDatabase ?? process.env.NODE_ENV === 'production';
    this.allowLocalFileFallback =
      options?.allowLocalFileFallback ?? process.env.ALLOW_LOCAL_USAGE_FILE_FALLBACK === 'true';
  }

  public isStrictProductionAccounting(): boolean {
    return this.enforceProdDatabase && !this.allowLocalFileFallback;
  }

  private getSupabase(): SupabaseClient | null {
    if (!this.useSupabase) return null;
    if (this.supabaseClientOverride !== undefined) {
      return this.supabaseClientOverride;
    }
    return getServerSupabaseClient();
  }

  private canUseLocalFileFallback(): boolean {
    return !this.enforceProdDatabase || this.allowLocalFileFallback;
  }

  private assertLocalFallbackAllowedOrThrow(reason: string): void {
    if (!this.canUseLocalFileFallback()) {
      throw new UsageStoreUnavailableError(reason);
    }
  }

  private handleMissingSupabaseTable(
    error: { code?: string; message?: string } | null | undefined,
    tableName: string
  ): boolean {
    if (!isMissingUsageTableError(error)) return false;
    this.supabaseSchemaVerifiedUntil = 0;
    this.supabaseSchemaMissingUntil = Date.now() + 5 * 60_000;
    if (!this.hasLoggedMissingSchemaWarning) {
      this.hasLoggedMissingSchemaWarning = true;
      console.warn(
        `[CLNCH Usage Ledger] Supabase table public.${tableName} is not in the schema cache (migration 014 / 010 required).`
      );
    }
    return true;
  }

  public getPersistenceBackend(): 'supabase' | 'local_dev_file' | 'unconfigured_prod_error' {
    const client = this.getSupabase();
    if (client) {
      if (this.supabaseSchemaMissingUntil > Date.now()) {
        return this.canUseLocalFileFallback() ? 'local_dev_file' : 'unconfigured_prod_error';
      }
      return 'supabase';
    }
    if (!this.canUseLocalFileFallback()) {
      return 'unconfigured_prod_error';
    }
    return 'local_dev_file';
  }

  private assertWriteBackendAvailable(): 'supabase' | 'local_dev_file' {
    const backend = this.getPersistenceBackend();
    if (backend === 'unconfigured_prod_error') {
      if (this.supabaseSchemaMissingUntil > Date.now()) {
        throw new UsageStoreUnavailableError(
          'Production usage ledger schema (public.usage_events) is missing from Supabase schema cache. Apply the usage repair migration and reload PostgREST schema.'
        );
      }
      throw new UsageStoreUnavailableError(
        'Production usage ledger requires Supabase (VITE_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY). Refusing silent fallback to instance-local or ephemeral storage.'
      );
    }
    return backend;
  }

  /**
   * Verifies usage ledger persistence readiness BEFORE executing paid upstream API calls.
   * In non-production dev environments with local fallback enabled, allows local JSON persistence.
   * In production without explicit local fallback, fails closed with UsageStoreUnavailableError.
   */
  public async ensureUsageAccountingReady(): Promise<void> {
    if (!this.isStrictProductionAccounting()) {
      return;
    }

    this.assertWriteBackendAvailable();
    if (this.supabaseSchemaVerifiedUntil > Date.now()) {
      return;
    }

    const supabase = this.getSupabase();
    if (!supabase) {
      throw new UsageStoreUnavailableError(
        'Production usage ledger requires a privileged Supabase client (SUPABASE_SERVICE_ROLE_KEY).'
      );
    }

    try {
      const { error } = await supabase.from('usage_events').select('id').limit(1);
      if (error) {
        this.supabaseSchemaVerifiedUntil = 0;
        const safeErrMsg = redactSecrets(error.message || String(error));
        if (this.handleMissingSupabaseTable(error, 'usage_events')) {
          throw new UsageStoreUnavailableError(
            `Supabase usage_events table is missing from schema cache (${safeErrMsg}). Refusing paid execution without accounting.`
          );
        }
        throw new UsageStoreUnavailableError(
          `Usage ledger readiness check failed on Supabase usage_events: ${safeErrMsg}`
        );
      }
      this.supabaseSchemaVerifiedUntil = Date.now() + 60_000;
    } catch (err: unknown) {
      if (err instanceof UsageStoreUnavailableError) {
        throw err;
      }
      this.supabaseSchemaVerifiedUntil = 0;
      const safeErrMsg = redactSecrets(err instanceof Error ? err.message : String(err));
      throw new UsageStoreUnavailableError(
        `Usage ledger readiness check encountered an exception: ${safeErrMsg}`
      );
    }
  }

  private async withMutex<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.lockQueues.get(key) ?? Promise.resolve();
    const run = previous.then(fn, fn);
    this.lockQueues.set(
      key,
      run.then(
        () => undefined,
        () => undefined
      )
    );
    return run;
  }

  private createInitialState(): PersistedUsageState {
    return {
      events: [],
      pricingConfigs: getDefaultPricingConfigs(),
      alertRules: getDefaultAlertRules(),
      alerts: [],
      reconciliations: [],
      migratedLegacyFile: false,
    };
  }

  private ensureLocalStore(): void {
    const dir = path.dirname(this.storeFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    if (!fs.existsSync(this.storeFilePath)) {
      const initial = this.createInitialState();
      this.migrateLegacyFileIfPresent(initial);
      fs.writeFileSync(this.storeFilePath, JSON.stringify(initial, null, 2), 'utf-8');
    }
  }

  private migrateLegacyFileIfPresent(state: PersistedUsageState): boolean {
    if (state.migratedLegacyFile) return false;
    if (!fs.existsSync(this.legacyGovernanceFilePath)) {
      state.migratedLegacyFile = true;
      return false;
    }

    try {
      const raw = fs.readFileSync(this.legacyGovernanceFilePath, 'utf-8');
      const legacy = JSON.parse(raw) as {
        ledger?: Array<{
          id: string;
          userId?: string;
          sessionId?: string;
          provider?: string;
          capability?: string;
          estimatedCredits?: number;
          confirmedCredits?: number | null;
          isProviderConfirmed?: boolean;
          outcome?: string;
          billingStatus?: string;
          rejectionReason?: string;
          createdAt?: string;
        }>;
      };
      if (Array.isArray(legacy?.ledger)) {
        const existingIds = new Set(state.events.map((e) => e.id));
        for (const row of legacy.ledger) {
          const migratedId = `hist_${row.id}`;
          if (existingIds.has(migratedId)) continue;
          const userId = (row.userId || 'anonymous').trim() || 'anonymous';
          const ts = row.createdAt || new Date().toISOString();
          state.events.push({
            id: migratedId,
            requestId: row.id,
            userId,
            accountId: userId,
            sessionId: (row.sessionId || 'legacy_session').trim() || 'legacy_session',
            feature: 'alexandria_research',
            provider: 'alexandria',
            providerCapability: `${row.provider || 'unknown'}/${row.capability || 'unknown'}`,
            endpoint: '/v2/scrape',
            operation: 'alexandria_execution',
            requestTimestamp: ts,
            responseTimestamp: ts,
            status: row.outcome === 'success' ? 'success' : row.outcome === 'partial' ? 'partial' : 'failed',
            latencyMs: 0,
            retryCount: 0,
            nativeUsageUnits: {
              requests: 1,
              estimatedCredits: row.estimatedCredits,
              confirmedCredits: row.confirmedCredits ?? null,
            },
            pricingSource: 'legacy_migrated',
            estimatedCostUsd: null,
            confirmedCostUsd: null,
            billingStatus:
              row.outcome === 'provider_failure' || row.outcome === 'rejected'
                ? 'provider_error'
                : 'unavailable',
            errorMessage: row.rejectionReason ? redactSecrets(row.rejectionReason) : undefined,
            metadata: {
              migratedFrom: 'alexandria-governance.json',
              legacyBillingStatus: row.billingStatus,
            },
            createdAt: ts,
          });
        }
      }
      state.migratedLegacyFile = true;
      return true;
    } catch {
      state.migratedLegacyFile = true;
      return false;
    }
  }

  private readLocalState(): PersistedUsageState {
    this.ensureLocalStore();
    try {
      const raw = fs.readFileSync(this.storeFilePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<PersistedUsageState>;
      const state: PersistedUsageState = {
        events: Array.isArray(parsed?.events) ? parsed.events : [],
        pricingConfigs:
          Array.isArray(parsed?.pricingConfigs) && parsed.pricingConfigs.length > 0
            ? parsed.pricingConfigs
            : getDefaultPricingConfigs(),
        alertRules:
          Array.isArray(parsed?.alertRules) && parsed.alertRules.length > 0
            ? parsed.alertRules
            : getDefaultAlertRules(),
        alerts: Array.isArray(parsed?.alerts) ? parsed.alerts : [],
        reconciliations: Array.isArray(parsed?.reconciliations) ? parsed.reconciliations : [],
        migratedLegacyFile: Boolean(parsed?.migratedLegacyFile),
      };
      if (this.migrateLegacyFileIfPresent(state)) {
        this.writeLocalState(state);
      }
      return state;
    } catch {
      return this.createInitialState();
    }
  }

  private writeLocalState(state: PersistedUsageState): void {
    const dir = path.dirname(this.storeFilePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpPath = `${this.storeFilePath}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf-8');
    fs.renameSync(tmpPath, this.storeFilePath);
  }

  private async readFallbackState(): Promise<{
    events: UsageEvent[];
    pricingConfigs: ProviderPricingConfig[];
    alertRules: UsageAlertRule[];
    alerts: UsageAlert[];
    reconciliations: BillingReconciliationRecord[];
    backend: 'local_dev_file';
  }> {
    this.assertLocalFallbackAllowedOrThrow(
      'Usage ledger database is unavailable in production; refusing silent fallback to ephemeral or instance-local storage.'
    );
    return this.withMutex('__local_usage__', async () => {
      const state = this.readLocalState();
      return {
        events: [...state.events],
        pricingConfigs: [...state.pricingConfigs],
        alertRules: [...state.alertRules],
        alerts: [...state.alerts],
        reconciliations: [...state.reconciliations],
        backend: 'local_dev_file',
      };
    });
  }

  private async writeFallbackEvent(event: UsageEvent): Promise<UsageAlert[]> {
    this.assertLocalFallbackAllowedOrThrow(
      'Usage ledger database is unavailable in production; refusing silent fallback to ephemeral or instance-local storage.'
    );
    let newAlerts: UsageAlert[] = [];
    await this.withMutex('__local_usage__', async () => {
      const state = this.readLocalState();
      state.events.push(event);
      try {
        newAlerts = evaluateAlertsForEvent({
          latestEvent: event,
          allEvents: state.events,
          rules: state.alertRules,
          existingAlerts: state.alerts,
        });
        if (newAlerts.length > 0) {
          state.alerts.unshift(...newAlerts);
          if (state.alerts.length > 500) {
            state.alerts = state.alerts.slice(0, 500);
          }
        }
      } catch {
        // Non-blocking
      }
      this.writeLocalState(state);
    });
    return newAlerts;
  }

  private async loadPricingConfigs(): Promise<ProviderPricingConfig[]> {
    const backend = this.getPersistenceBackend();
    if (backend === 'supabase' && this.supabaseSchemaMissingUntil <= Date.now()) {
      const supabase = this.getSupabase()!;
      const defaults = getDefaultPricingConfigs();
      const { data, error } = await supabase.from('provider_pricing_configs').select('*');
      if (this.handleMissingSupabaseTable(error, 'provider_pricing_configs')) {
        return (await this.readFallbackState()).pricingConfigs;
      }
      if (error) {
        const safeMsg = redactSecrets(error.message || 'Failed reading provider_pricing_configs');
        if (!this.canUseLocalFileFallback()) {
          throw new UsageStoreUnavailableError(`Failed reading Supabase provider_pricing_configs: ${safeMsg}`);
        }
        console.warn('[CLNCH Usage Ledger] Falling back from provider_pricing_configs error:', safeMsg);
        return (await this.readFallbackState()).pricingConfigs;
      }
      if (Array.isArray(data) && data.length > 0) {
        const dbRows: ProviderPricingConfig[] = data.map((r: any) => ({
          id: r.id,
          provider: r.provider,
          capabilityOrModel: r.capability_or_model,
          unitType: r.unit_type,
          unitPriceUsd: r.unit_price_usd !== null ? Number(r.unit_price_usd) : null,
          outputUnitPriceUsd: r.output_unit_price_usd !== null ? Number(r.output_unit_price_usd) : null,
          cachedUnitPriceUsd: r.cached_unit_price_usd !== null ? Number(r.cached_unit_price_usd) : null,
          pricingSource: r.pricing_source,
          version: r.version,
          notes: r.notes || undefined,
          updatedBy: r.updated_by || undefined,
          updatedAt: r.updated_at,
        }));
        const merged = new Map<string, ProviderPricingConfig>();
        for (const d of defaults) merged.set(`${d.provider}:${d.capabilityOrModel}`, d);
        for (const row of dbRows) merged.set(`${row.provider}:${row.capabilityOrModel}`, row);
        return Array.from(merged.values());
      }
      return defaults;
    }

    if (backend === 'supabase') {
      return (await this.readFallbackState()).pricingConfigs;
    }

    if (backend === 'local_dev_file') {
      return this.withMutex('__local_usage__', async () => {
        const state = this.readLocalState();
        return state.pricingConfigs;
      });
    }

    throw new UsageStoreUnavailableError(
      'Usage pricing store unavailable in production without Supabase database.'
    );
  }

  private async loadEventsFromBackend(startIso?: string, endIso?: string): Promise<{
    events: UsageEvent[];
    pricingConfigs: ProviderPricingConfig[];
    alertRules: UsageAlertRule[];
    alerts: UsageAlert[];
    reconciliations: BillingReconciliationRecord[];
    backend: 'supabase' | 'local_dev_file';
  }> {
    const backend = this.assertWriteBackendAvailable();

    if (backend === 'supabase' && this.supabaseSchemaMissingUntil <= Date.now()) {
      const supabase = this.getSupabase()!;
      let eventsQuery = supabase
        .from('usage_events')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(5000);
      if (startIso) eventsQuery = eventsQuery.gte('created_at', startIso);
      if (endIso) eventsQuery = eventsQuery.lte('created_at', endIso);

      const [eventsRes, pricingConfigs, rulesRes, alertsRes, recRes] = await Promise.all([
        eventsQuery,
        this.loadPricingConfigs(),
        supabase.from('usage_alert_rules').select('*'),
        supabase.from('usage_alerts').select('*').order('created_at', { ascending: false }).limit(100),
        supabase
          .from('billing_reconciliations')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100),
      ]);

      if (this.handleMissingSupabaseTable(eventsRes.error, 'usage_events')) {
        return this.readFallbackState();
      }
      if (eventsRes.error) {
        const safeMsg = redactSecrets(eventsRes.error.message || 'Failed reading usage_events');
        if (!this.canUseLocalFileFallback()) {
          throw new UsageStoreUnavailableError(`Failed querying Supabase usage_events: ${safeMsg}`);
        }
        console.warn('[CLNCH Usage Ledger] Falling back from usage_events query error:', safeMsg);
        return this.readFallbackState();
      }

      const mapEvent = (r: any): UsageEvent => ({
        id: r.id,
        requestId: r.request_id,
        traceId: r.trace_id || undefined,
        userId: r.user_id,
        accountId: r.account_id,
        sessionId: r.session_id,
        feature: r.feature,
        provider: r.provider,
        providerCapability: r.provider_capability,
        endpoint: r.endpoint || undefined,
        operation: r.operation || undefined,
        model: r.model || undefined,
        requestTimestamp: r.request_timestamp,
        responseTimestamp: r.response_timestamp,
        status: r.status,
        latencyMs: Number(r.latency_ms || 0),
        retryCount: Number(r.retry_count || 0),
        nativeUsageUnits: r.native_usage_units || {},
        pricingSource: r.pricing_source,
        pricingVersion: r.pricing_version || undefined,
        estimatedCostUsd: r.estimated_cost_usd !== null ? Number(r.estimated_cost_usd) : null,
        confirmedCostUsd: r.confirmed_cost_usd !== null ? Number(r.confirmed_cost_usd) : null,
        billingStatus: r.billing_status,
        errorCode: r.error_code || undefined,
        errorMessage: r.error_message || undefined,
        observabilityDeliveryStatus:
          (r.metadata?.observabilityDeliveryStatus as UsageEvent['observabilityDeliveryStatus']) ||
          r.langfuse_delivery_status ||
          undefined,
        metadata: r.metadata || undefined,
        createdAt: r.created_at,
      });

      const alertRules: UsageAlertRule[] =
        !rulesRes.error && Array.isArray(rulesRes.data) && rulesRes.data.length > 0
          ? rulesRes.data.map((r: any) => ({
              id: r.id,
              ruleType: r.rule_type,
              name: r.name,
              enabled: Boolean(r.enabled),
              thresholdValue: Number(r.threshold_value),
              windowHours: Number(r.window_hours),
              provider: r.provider || undefined,
              accountId: r.account_id || undefined,
              cooldownMinutes: Number(r.cooldown_minutes),
              updatedBy: r.updated_by || undefined,
              updatedAt: r.updated_at,
            }))
          : getDefaultAlertRules();

      const alerts: UsageAlert[] =
        !alertsRes.error && Array.isArray(alertsRes.data)
          ? alertsRes.data.map((a: any) => ({
              id: a.id,
              ruleId: a.rule_id || undefined,
              ruleType: a.rule_type,
              severity: a.severity,
              title: a.title,
              message: a.message,
              provider: a.provider || undefined,
              accountId: a.account_id || undefined,
              metricValue: a.metric_value !== null ? Number(a.metric_value) : null,
              thresholdValue: a.threshold_value !== null ? Number(a.threshold_value) : null,
              acknowledged: Boolean(a.acknowledged),
              acknowledgedBy: a.acknowledged_by || undefined,
              acknowledgedAt: a.acknowledged_at || undefined,
              metadata: a.metadata || undefined,
              createdAt: a.created_at,
            }))
          : [];

      const reconciliations: BillingReconciliationRecord[] =
        !recRes.error && Array.isArray(recRes.data)
          ? recRes.data.map((rec: any) => ({
              id: rec.id,
              provider: rec.provider,
              periodStart: rec.period_start,
              periodEnd: rec.period_end,
              internalRequestCount: Number(rec.internal_request_count || 0),
              internalNativeUnits: rec.internal_native_units || {},
              internalEstimatedUsd:
                rec.internal_estimated_usd !== null ? Number(rec.internal_estimated_usd) : null,
              providerReportedUsage: rec.provider_reported_usage || {},
              providerConfirmedBilledUsd: Number(rec.provider_confirmed_billed_usd || 0),
              unreconciledUsd: rec.unreconciled_usd !== null ? Number(rec.unreconciled_usd) : null,
              divergencePct: rec.divergence_pct !== null ? Number(rec.divergence_pct) : null,
              status: rec.status,
              notes: rec.notes || undefined,
              createdBy: rec.created_by || undefined,
              createdAt: rec.created_at,
            }))
          : [];

      return {
        events: !eventsRes.error && Array.isArray(eventsRes.data) ? eventsRes.data.map(mapEvent) : [],
        pricingConfigs,
        alertRules,
        alerts,
        reconciliations,
        backend: 'supabase',
      };
    }

    if (backend === 'supabase') {
      return this.readFallbackState();
    }

    return this.withMutex('__local_usage__', async () => {
      const state = this.readLocalState();
      return {
        events: [...state.events],
        pricingConfigs: [...state.pricingConfigs],
        alertRules: [...state.alertRules],
        alerts: [...state.alerts],
        reconciliations: [...state.reconciliations],
        backend: 'local_dev_file',
      };
    });
  }

  public async previewCostAttribution(params: {
    provider: UsageEventInput['provider'];
    capabilityOrModel: string;
    operation?: string;
    status: UsageEventInput['status'];
    nativeUsageUnits?: UsageEventInput['nativeUsageUnits'];
    providerReportedCostUsd?: number | null;
    isFreeCapability?: boolean;
  }): Promise<ReturnType<typeof computeUsageCostAttribution>> {
    const pricingConfigs = await this.loadPricingConfigs();
    return computeUsageCostAttribution({
      provider: params.provider,
      capabilityOrModel: params.capabilityOrModel,
      operation: params.operation,
      status: params.status,
      nativeUnits: {
        requests: 1,
        ...(params.nativeUsageUnits || {}),
      },
      providerReportedCostUsd: params.providerReportedCostUsd,
      isFreeCapability: params.isFreeCapability,
      pricingConfigs,
    });
  }

  /**
   * Append-only recording of every external provider call, computing cost honestly and
   * running non-blocking cost/anomaly alert evaluation afterward.
   */
  public async recordUsageEvent(input: UsageEventInput): Promise<{
    event: UsageEvent;
    summary: UsageAttributionSummary;
    newAlerts: UsageAlert[];
  }> {
    const backend = this.assertWriteBackendAvailable();
    const nowIso = new Date().toISOString();
    const userId = (input.userId || 'anonymous').trim() || 'anonymous';
    const accountId = (input.accountId || userId).trim() || userId;
    const sessionId = (input.sessionId || 'default_session').trim() || 'default_session';
    const nativeUnits = {
      requests: 1,
      ...(input.nativeUsageUnits || {}),
    };

    const pricingConfigs = await this.loadPricingConfigs();
    const attribution = computeUsageCostAttribution({
      provider: input.provider,
      capabilityOrModel: input.model || input.providerCapability,
      operation: input.operation || input.providerCapability,
      status: input.status,
      nativeUnits,
      providerReportedCostUsd: input.providerReportedCostUsd,
      isFreeCapability: input.isFreeCapability,
      pricingConfigs,
    });

    const mergedMetadata = {
      ...(input.metadata || {}),
      ...(input.observabilityDeliveryStatus
        ? {
            observabilityProvider: 'posthog',
            observabilityDeliveryStatus: input.observabilityDeliveryStatus,
          }
        : {}),
    };

    const event: UsageEvent = {
      id: input.id || `usg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      requestId: input.requestId,
      traceId: input.traceId,
      userId,
      accountId,
      sessionId,
      feature: input.feature,
      provider: input.provider,
      providerCapability: input.providerCapability,
      endpoint: input.endpoint,
      operation: input.operation,
      model: input.model,
      requestTimestamp: input.requestTimestamp,
      responseTimestamp: input.responseTimestamp || nowIso,
      status: input.status,
      latencyMs: Math.max(0, Math.round(input.latencyMs)),
      retryCount: Math.max(0, Math.round(input.retryCount ?? 0)),
      nativeUsageUnits: nativeUnits,
      pricingSource: attribution.pricingSource,
      pricingVersion: attribution.pricingVersion,
      estimatedCostUsd: attribution.estimatedCostUsd,
      confirmedCostUsd: attribution.confirmedCostUsd,
      billingStatus: attribution.billingStatus,
      errorCode: input.errorCode,
      errorMessage: input.errorMessage ? redactSecrets(input.errorMessage).slice(0, 600) : undefined,
      observabilityDeliveryStatus: input.observabilityDeliveryStatus,
      metadata: Object.keys(mergedMetadata).length > 0 ? mergedMetadata : undefined,
      createdAt: nowIso,
    };

    let newAlerts: UsageAlert[] = [];
    let effectiveBackend: 'supabase' | 'local_dev_file' = backend;

    if (backend === 'supabase' && this.supabaseSchemaMissingUntil <= Date.now()) {
      const supabase = this.getSupabase()!;
      const insertRow = {
        id: event.id,
        request_id: event.requestId,
        trace_id: event.traceId || null,
        user_id: event.userId,
        account_id: event.accountId,
        session_id: event.sessionId,
        feature: event.feature,
        provider: event.provider,
        provider_capability: event.providerCapability,
        endpoint: event.endpoint || null,
        operation: event.operation || null,
        model: event.model || null,
        request_timestamp: event.requestTimestamp,
        response_timestamp: event.responseTimestamp,
        status: event.status,
        latency_ms: event.latencyMs,
        retry_count: event.retryCount,
        native_usage_units: event.nativeUsageUnits,
        pricing_source: event.pricingSource,
        pricing_version: event.pricingVersion || null,
        estimated_cost_usd: event.estimatedCostUsd,
        confirmed_cost_usd: event.confirmedCostUsd,
        billing_status: event.billingStatus,
        error_code: event.errorCode || null,
        error_message: event.errorMessage || null,
        metadata: event.metadata || {},
        created_at: event.createdAt,
      };

      let { error: insertErr } = await supabase.from('usage_events').insert(insertRow);
      if (insertErr) {
        const errCode = String((insertErr as { code?: string }).code || '').toUpperCase();
        const isDeterministicFailure =
          isMissingUsageTableError(insertErr) || errCode === '42501' || errCode.startsWith('23');
        if (!isDeterministicFailure) {
          await new Promise((resolve) => setTimeout(resolve, 150));
          const retryRes = await supabase.from('usage_events').insert(insertRow);
          insertErr = retryRes.error;
        }
      }

      if (insertErr) {
        this.supabaseSchemaVerifiedUntil = 0;
        const safeErrMsg = redactSecrets(insertErr.message || String(insertErr));
        if (this.handleMissingSupabaseTable(insertErr, 'usage_events')) {
          this.assertLocalFallbackAllowedOrThrow(
            `Supabase usage_events table is missing from schema cache (${safeErrMsg}). Refusing silent fallback in production.`
          );
          newAlerts = await this.writeFallbackEvent(event);
          effectiveBackend = 'local_dev_file';
        } else {
          console.error('[CLNCH Usage Ledger] Failed inserting into Supabase usage_events:', safeErrMsg);
          this.assertLocalFallbackAllowedOrThrow(
            `Failed inserting into Supabase usage_events: ${safeErrMsg}`
          );
          newAlerts = await this.writeFallbackEvent(event);
          effectiveBackend = 'local_dev_file';
        }
      } else {
        // Non-blocking alert check
        try {
          const snapshot = await this.loadEventsFromBackend(
            new Date(Date.now() - 31 * 24 * 3_600_000).toISOString()
          );
          newAlerts = evaluateAlertsForEvent({
            latestEvent: event,
            allEvents: snapshot.events,
            rules: snapshot.alertRules,
            existingAlerts: snapshot.alerts,
          });
          if (newAlerts.length > 0) {
            await supabase.from('usage_alerts').insert(
              newAlerts.map((a) => ({
                id: a.id,
                rule_id: a.ruleId || null,
                rule_type: a.ruleType,
                severity: a.severity,
                title: a.title,
                message: a.message,
                provider: a.provider || null,
                account_id: a.accountId || null,
                metric_value: a.metricValue,
                threshold_value: a.thresholdValue,
                acknowledged: a.acknowledged,
                metadata: a.metadata || {},
                created_at: a.createdAt,
              }))
            );
          }
        } catch {
          // Alerts must never break or block core execution
        }
      }
    } else {
      newAlerts = await this.writeFallbackEvent(event);
      effectiveBackend = 'local_dev_file';
    }

    return {
      event,
      summary: {
        eventId: event.id,
        requestId: event.requestId,
        userId: event.userId,
        accountId: event.accountId,
        sessionId: event.sessionId,
        provider: event.provider,
        providerCapability: event.providerCapability,
        nativeUsageUnits: event.nativeUsageUnits,
        estimatedCostUsd: event.estimatedCostUsd,
        confirmedCostUsd: event.confirmedCostUsd,
        billingStatus: event.billingStatus,
        pricingSource: event.pricingSource,
        persistenceBackend: effectiveBackend,
      },
      newAlerts,
    };
  }

  /**
   * Strict per-user usage summary. Never exposes global business costs or other users' data.
   */
  public async getUserUsageSummary(userId: string, accountId?: string): Promise<UserUsageSummary> {
    const { events } = await this.loadEventsFromBackend();
    const userEvents = events
      .filter((e) => e.userId === userId)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    const featureMap = new Map<string, { requests: number; lastUsedAt: string }>();
    const providerMap = new Map<string, { provider: string; capability: string; requests: number }>();

    let successCount = 0;
    let failedCount = 0;
    let totalTokens = 0;
    let totalCredits = 0;

    for (const ev of userEvents) {
      if (ev.status === 'failed') failedCount += 1;
      else successCount += 1;

      totalTokens += Number(ev.nativeUsageUnits.totalTokens ?? 0);
      totalCredits += Number(
        ev.nativeUsageUnits.confirmedCredits ??
          ev.nativeUsageUnits.credits ??
          ev.nativeUsageUnits.estimatedCredits ??
          0
      );

      const f = featureMap.get(ev.feature) || { requests: 0, lastUsedAt: ev.createdAt };
      f.requests += 1;
      if (ev.createdAt > f.lastUsedAt) f.lastUsedAt = ev.createdAt;
      featureMap.set(ev.feature, f);

      const pk = `${ev.provider}::${ev.providerCapability}`;
      const p = providerMap.get(pk) || {
        provider: ev.provider,
        capability: ev.providerCapability,
        requests: 0,
      };
      p.requests += 1;
      providerMap.set(pk, p);
    }

    return {
      userId,
      accountId: accountId || userEvents[0]?.accountId || userId,
      totalRequests: userEvents.length,
      successCount,
      failedCount,
      totalTokens,
      totalCredits,
      byFeature: Array.from(featureMap.entries()).map(([feature, stats]) => ({
        feature,
        requests: stats.requests,
        lastUsedAt: stats.lastUsedAt,
      })),
      byProvider: Array.from(providerMap.values()),
      recentEvents: userEvents.slice(0, 25).map((e) => ({
        id: e.id,
        feature: e.feature,
        provider: e.provider,
        providerCapability: e.providerCapability,
        status: e.status,
        latencyMs: e.latencyMs,
        createdAt: e.createdAt,
      })),
    };
  }

  private filterEvents(events: UsageEvent[], filter?: UsageAnalyticsFilter): {
    filtered: UsageEvent[];
    window: { preset: TimeRangePreset; startDate: Date; endDate: Date };
  } {
    const window = resolveTimeWindow(filter);
    const startMs = window.startDate.getTime();
    const endMs = window.endDate.getTime();

    const filtered = events.filter((e) => {
      const ts = Date.parse(e.createdAt);
      if (Number.isFinite(ts) && (ts < startMs || ts > endMs)) return false;
      if (filter?.provider && e.provider !== filter.provider) return false;
      if (filter?.userId && e.userId !== filter.userId) return false;
      if (filter?.accountId && e.accountId !== filter.accountId) return false;
      if (filter?.feature && e.feature !== filter.feature) return false;
      if (filter?.billingStatus && e.billingStatus !== filter.billingStatus) return false;
      return true;
    });

    return { filtered, window };
  }

  public async listEvents(filter?: UsageAnalyticsFilter, limit = 100): Promise<UsageEvent[]> {
    const { window } = this.filterEvents([], filter);
    const loaded = await this.loadEventsFromBackend(
      window.startDate.toISOString(),
      window.endDate.toISOString()
    );
    const { filtered } = this.filterEvents(loaded.events, filter);
    return filtered
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
      .slice(0, Math.max(1, Math.min(500, limit)));
  }

  public async getOverviewAnalytics(filter?: UsageAnalyticsFilter): Promise<UsageOverviewAnalytics> {
    const window = resolveTimeWindow(filter);
    const loaded = await this.loadEventsFromBackend(
      window.startDate.toISOString(),
      window.endDate.toISOString()
    );
    const { filtered } = this.filterEvents(loaded.events, filter);

    const providerAcc = new Map<
      string,
      ProviderBreakdownRow & { latencyTotal: number; hasEstimated: boolean; hasConfirmed: boolean }
    >();
    const accountAcc = new Map<
      string,
      {
        users: Set<string>;
        sessions: Set<string>;
        requests: number;
        failedCount: number;
        totalCredits: number;
        totalTokens: number;
        estimatedSum: number;
        confirmedSum: number;
        hasEstimated: boolean;
        hasConfirmed: boolean;
        providerCounts: Map<string, number>;
        lastActiveAt: string;
      }
    >();
    const userAcc = new Map<
      string,
      {
        accountId: string;
        sessions: Set<string>;
        requests: number;
        failedCount: number;
        totalCredits: number;
        totalTokens: number;
        estimatedSum: number;
        confirmedSum: number;
        hasEstimated: boolean;
        hasConfirmed: boolean;
        lastActiveAt: string;
      }
    >();
    const featureAcc = new Map<
      string,
      {
        requests: number;
        successLike: number;
        latencyTotal: number;
        estimatedSum: number;
        confirmedSum: number;
        hasEstimated: boolean;
        hasConfirmed: boolean;
      }
    >();
    const dayAcc = new Map<string, DailyTimeseriesPoint>();

    const activeUsers = new Set<string>();
    const activeAccounts = new Set<string>();
    const activeSessions = new Set<string>();

    let successCount = 0;
    let partialCount = 0;
    let failedCount = 0;
    let totalLatencyMs = 0;
    let totalTokensIn = 0;
    let totalTokensOut = 0;
    let totalCreditsConsumed = 0;
    let totalEstimatedCostUsd = 0;
    let totalConfirmedCostUsd = 0;
    let unreconciledEstimatedUsd = 0;
    let unavailableCostEvents = 0;
    let discoveryFreeEvents = 0;

    for (const ev of filtered) {
      activeUsers.add(ev.userId);
      activeAccounts.add(ev.accountId);
      activeSessions.add(ev.sessionId);

      if (ev.status === 'success') successCount += 1;
      else if (ev.status === 'partial') partialCount += 1;
      else failedCount += 1;

      totalLatencyMs += ev.latencyMs;
      const tIn = Number(ev.nativeUsageUnits.promptTokens ?? 0);
      const tOut = Number(ev.nativeUsageUnits.candidatesTokens ?? 0);
      const tTot = Number(ev.nativeUsageUnits.totalTokens ?? tIn + tOut);
      const credits = Number(
        ev.nativeUsageUnits.confirmedCredits ??
          ev.nativeUsageUnits.credits ??
          ev.nativeUsageUnits.estimatedCredits ??
          0
      );
      const steps = Number(ev.nativeUsageUnits.steps ?? 0);

      totalTokensIn += tIn;
      totalTokensOut += tOut;
      totalCreditsConsumed += credits;

      if (typeof ev.estimatedCostUsd === 'number') {
        totalEstimatedCostUsd += ev.estimatedCostUsd;
        if (ev.billingStatus !== 'confirmed') {
          unreconciledEstimatedUsd += ev.estimatedCostUsd;
        }
      }
      if (typeof ev.confirmedCostUsd === 'number') {
        totalConfirmedCostUsd += ev.confirmedCostUsd;
      }
      if (ev.billingStatus === 'unavailable') unavailableCostEvents += 1;
      if (ev.billingStatus === 'discovery_free') discoveryFreeEvents += 1;

      // Provider bucket
      let pRow = providerAcc.get(ev.provider);
      if (!pRow) {
        pRow = {
          provider: ev.provider,
          requests: 0,
          successCount: 0,
          partialCount: 0,
          failedCount: 0,
          retryCount: 0,
          avgLatencyMs: 0,
          latencyTotal: 0,
          totalCredits: 0,
          totalTokensIn: 0,
          totalTokensOut: 0,
          totalSteps: 0,
          discoveryCount: 0,
          executionCount: 0,
          estimatedCostUsd: null,
          confirmedCostUsd: null,
          hasEstimated: false,
          hasConfirmed: false,
          unavailableCostRequests: 0,
          quotaErrorCount: 0,
        };
        providerAcc.set(ev.provider, pRow);
      }
      pRow.requests += 1;
      if (ev.status === 'success') pRow.successCount += 1;
      else if (ev.status === 'partial') pRow.partialCount += 1;
      else pRow.failedCount += 1;
      pRow.retryCount += ev.retryCount;
      pRow.latencyTotal += ev.latencyMs;
      pRow.totalCredits += credits;
      pRow.totalTokensIn += tIn;
      pRow.totalTokensOut += tOut;
      pRow.totalSteps += steps;
      if (ev.operation === 'alexandria_discovery' || ev.providerCapability === 'alexandria_discovery') {
        pRow.discoveryCount += 1;
      } else {
        pRow.executionCount += 1;
      }
      if (typeof ev.estimatedCostUsd === 'number') {
        pRow.hasEstimated = true;
        pRow.estimatedCostUsd = (pRow.estimatedCostUsd ?? 0) + ev.estimatedCostUsd;
      }
      if (typeof ev.confirmedCostUsd === 'number') {
        pRow.hasConfirmed = true;
        pRow.confirmedCostUsd = (pRow.confirmedCostUsd ?? 0) + ev.confirmedCostUsd;
      }
      if (ev.billingStatus === 'unavailable') pRow.unavailableCostRequests += 1;
      if (
        ev.errorCode === 'RATE_LIMIT' ||
        ev.errorCode === 'QUOTA_EXCEEDED' ||
        ev.errorCode === 'BILLING_ERROR'
      ) {
        pRow.quotaErrorCount += 1;
      }

      // Account bucket
      let aRow = accountAcc.get(ev.accountId);
      if (!aRow) {
        aRow = {
          users: new Set(),
          sessions: new Set(),
          requests: 0,
          failedCount: 0,
          totalCredits: 0,
          totalTokens: 0,
          estimatedSum: 0,
          confirmedSum: 0,
          hasEstimated: false,
          hasConfirmed: false,
          providerCounts: new Map(),
          lastActiveAt: ev.createdAt,
        };
        accountAcc.set(ev.accountId, aRow);
      }
      aRow.users.add(ev.userId);
      aRow.sessions.add(ev.sessionId);
      aRow.requests += 1;
      if (ev.status === 'failed') aRow.failedCount += 1;
      aRow.totalCredits += credits;
      aRow.totalTokens += tTot;
      if (typeof ev.estimatedCostUsd === 'number') {
        aRow.hasEstimated = true;
        aRow.estimatedSum += ev.estimatedCostUsd;
      }
      if (typeof ev.confirmedCostUsd === 'number') {
        aRow.hasConfirmed = true;
        aRow.confirmedSum += ev.confirmedCostUsd;
      }
      aRow.providerCounts.set(ev.provider, (aRow.providerCounts.get(ev.provider) ?? 0) + 1);
      if (ev.createdAt > aRow.lastActiveAt) aRow.lastActiveAt = ev.createdAt;

      // User bucket
      let uRow = userAcc.get(ev.userId);
      if (!uRow) {
        uRow = {
          accountId: ev.accountId,
          sessions: new Set(),
          requests: 0,
          failedCount: 0,
          totalCredits: 0,
          totalTokens: 0,
          estimatedSum: 0,
          confirmedSum: 0,
          hasEstimated: false,
          hasConfirmed: false,
          lastActiveAt: ev.createdAt,
        };
        userAcc.set(ev.userId, uRow);
      }
      uRow.sessions.add(ev.sessionId);
      uRow.requests += 1;
      if (ev.status === 'failed') uRow.failedCount += 1;
      uRow.totalCredits += credits;
      uRow.totalTokens += tTot;
      if (typeof ev.estimatedCostUsd === 'number') {
        uRow.hasEstimated = true;
        uRow.estimatedSum += ev.estimatedCostUsd;
      }
      if (typeof ev.confirmedCostUsd === 'number') {
        uRow.hasConfirmed = true;
        uRow.confirmedSum += ev.confirmedCostUsd;
      }
      if (ev.createdAt > uRow.lastActiveAt) uRow.lastActiveAt = ev.createdAt;

      // Feature bucket
      let fRow = featureAcc.get(ev.feature);
      if (!fRow) {
        fRow = {
          requests: 0,
          successLike: 0,
          latencyTotal: 0,
          estimatedSum: 0,
          confirmedSum: 0,
          hasEstimated: false,
          hasConfirmed: false,
        };
        featureAcc.set(ev.feature, fRow);
      }
      fRow.requests += 1;
      if (ev.status !== 'failed') fRow.successLike += 1;
      fRow.latencyTotal += ev.latencyMs;
      if (typeof ev.estimatedCostUsd === 'number') {
        fRow.hasEstimated = true;
        fRow.estimatedSum += ev.estimatedCostUsd;
      }
      if (typeof ev.confirmedCostUsd === 'number') {
        fRow.hasConfirmed = true;
        fRow.confirmedSum += ev.confirmedCostUsd;
      }

      // Daily timeseries bucket
      const dateKey = ev.createdAt.slice(0, 10);
      let dPoint = dayAcc.get(dateKey);
      if (!dPoint) {
        dPoint = {
          date: dateKey,
          requests: 0,
          errors: 0,
          estimatedCostUsd: 0,
          confirmedCostUsd: 0,
          byProvider: {},
        };
        dayAcc.set(dateKey, dPoint);
      }
      dPoint.requests += 1;
      if (ev.status === 'failed') dPoint.errors += 1;
      dPoint.estimatedCostUsd += ev.estimatedCostUsd ?? 0;
      dPoint.confirmedCostUsd += ev.confirmedCostUsd ?? 0;
      dPoint.byProvider[ev.provider] = (dPoint.byProvider[ev.provider] ?? 0) + 1;
    }

    const providers: ProviderBreakdownRow[] = Array.from(providerAcc.values())
      .map(({ latencyTotal, hasEstimated, hasConfirmed, ...rest }) => ({
        ...rest,
        avgLatencyMs: rest.requests > 0 ? Math.round(latencyTotal / rest.requests) : 0,
        estimatedCostUsd: hasEstimated ? Number((rest.estimatedCostUsd ?? 0).toFixed(6)) : null,
        confirmedCostUsd: hasConfirmed ? Number((rest.confirmedCostUsd ?? 0).toFixed(6)) : null,
      }))
      .sort((a, b) => b.requests - a.requests);

    const accounts: AccountBreakdownRow[] = Array.from(accountAcc.entries())
      .map(([accountId, row]) => {
        let topProvider = '—';
        let topCount = -1;
        for (const [p, c] of row.providerCounts.entries()) {
          if (c > topCount) {
            topCount = c;
            topProvider = p;
          }
        }
        return {
          accountId,
          userCount: row.users.size,
          sessionCount: row.sessions.size,
          requests: row.requests,
          failedCount: row.failedCount,
          totalCredits: row.totalCredits,
          totalTokens: row.totalTokens,
          estimatedCostUsd: row.hasEstimated ? Number(row.estimatedSum.toFixed(6)) : null,
          confirmedCostUsd: row.hasConfirmed ? Number(row.confirmedSum.toFixed(6)) : null,
          topProvider,
          lastActiveAt: row.lastActiveAt,
        };
      })
      .sort((a, b) => b.requests - a.requests);

    const users: UserBreakdownRow[] = Array.from(userAcc.entries())
      .map(([userId, row]) => ({
        userId,
        accountId: row.accountId,
        sessionCount: row.sessions.size,
        requests: row.requests,
        failedCount: row.failedCount,
        totalCredits: row.totalCredits,
        totalTokens: row.totalTokens,
        estimatedCostUsd: row.hasEstimated ? Number(row.estimatedSum.toFixed(6)) : null,
        confirmedCostUsd: row.hasConfirmed ? Number(row.confirmedSum.toFixed(6)) : null,
        lastActiveAt: row.lastActiveAt,
      }))
      .sort((a, b) => b.requests - a.requests);

    const features: FeatureBreakdownRow[] = Array.from(featureAcc.entries())
      .map(([feature, row]) => ({
        feature,
        requests: row.requests,
        successRatePct: row.requests > 0 ? Math.round((row.successLike / row.requests) * 100) : 100,
        avgLatencyMs: row.requests > 0 ? Math.round(row.latencyTotal / row.requests) : 0,
        estimatedCostUsd: row.hasEstimated ? Number(row.estimatedSum.toFixed(6)) : null,
        confirmedCostUsd: row.hasConfirmed ? Number(row.confirmedSum.toFixed(6)) : null,
      }))
      .sort((a, b) => b.requests - a.requests);

    const timeseries = Array.from(dayAcc.values()).sort((a, b) => a.date.localeCompare(b.date));

    const totalRequests = filtered.length;
    return {
      period: {
        preset: window.preset,
        startDate: window.startDate.toISOString(),
        endDate: window.endDate.toISOString(),
      },
      totals: {
        totalRequests,
        successCount,
        partialCount,
        failedCount,
        errorRatePct: totalRequests > 0 ? Number(((failedCount / totalRequests) * 100).toFixed(1)) : 0,
        avgLatencyMs: totalRequests > 0 ? Math.round(totalLatencyMs / totalRequests) : 0,
        activeUsers: activeUsers.size,
        activeAccounts: activeAccounts.size,
        activeSessions: activeSessions.size,
        totalTokensIn,
        totalTokensOut,
        totalCreditsConsumed,
        totalEstimatedCostUsd: Number(totalEstimatedCostUsd.toFixed(6)),
        totalConfirmedCostUsd: Number(totalConfirmedCostUsd.toFixed(6)),
        unreconciledEstimatedUsd: Number(unreconciledEstimatedUsd.toFixed(6)),
        unavailableCostEvents,
        discoveryFreeEvents,
      },
      providers,
      accounts,
      users,
      features,
      timeseries,
      pricingConfigs: loaded.pricingConfigs,
      alerts: loaded.alerts.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
      alertRules: loaded.alertRules,
      reconciliations: loaded.reconciliations.sort(
        (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
      ),
      persistenceBackend: loaded.backend,
    };
  }

  public async upsertPricingConfig(config: {
    id?: string;
    provider: string;
    capabilityOrModel: string;
    unitType: ProviderPricingConfig['unitType'];
    unitPriceUsd: number | null;
    outputUnitPriceUsd?: number | null;
    cachedUnitPriceUsd?: number | null;
    notes?: string;
    updatedBy?: string;
  }): Promise<ProviderPricingConfig> {
    const backend = this.assertWriteBackendAvailable();
    const nowIso = new Date().toISOString();
    const saved: ProviderPricingConfig = {
      id:
        config.id ||
        `price_${config.provider.toLowerCase()}_${config.capabilityOrModel.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      provider: config.provider.trim().toLowerCase(),
      capabilityOrModel: config.capabilityOrModel.trim(),
      unitType: config.unitType,
      unitPriceUsd: config.unitPriceUsd,
      outputUnitPriceUsd: config.outputUnitPriceUsd ?? null,
      cachedUnitPriceUsd: config.cachedUnitPriceUsd ?? null,
      pricingSource: config.unitPriceUsd === null ? 'unavailable' : 'manual_override',
      version: `manual_${nowIso.slice(0, 10)}`,
      notes: config.notes,
      updatedBy: config.updatedBy,
      updatedAt: nowIso,
    };

    if (backend === 'supabase' && this.supabaseSchemaMissingUntil <= Date.now()) {
      const supabase = this.getSupabase()!;
      const { error } = await supabase.from('provider_pricing_configs').upsert(
        {
          id: saved.id,
          provider: saved.provider,
          capability_or_model: saved.capabilityOrModel,
          unit_type: saved.unitType,
          unit_price_usd: saved.unitPriceUsd,
          output_unit_price_usd: saved.outputUnitPriceUsd,
          cached_unit_price_usd: saved.cachedUnitPriceUsd,
          pricing_source: saved.pricingSource,
          version: saved.version,
          notes: saved.notes || null,
          updated_by: saved.updatedBy || null,
          updated_at: saved.updatedAt,
        },
        { onConflict: 'provider,capability_or_model' }
      );
      if (error) {
        const safeMsg = redactSecrets(error.message || 'Failed upserting pricing config');
        this.handleMissingSupabaseTable(error, 'provider_pricing_configs');
        this.assertLocalFallbackAllowedOrThrow(`Failed persisting pricing config in Supabase: ${safeMsg}`);
      } else {
        return saved;
      }
    }

    this.assertLocalFallbackAllowedOrThrow(
      'Usage pricing store is unavailable in production without Supabase database.'
    );

    return this.withMutex('__local_usage__', async () => {
      const state = this.readLocalState();
      const idx = state.pricingConfigs.findIndex(
        (c) =>
          c.provider.toLowerCase() === saved.provider &&
          c.capabilityOrModel.toLowerCase() === saved.capabilityOrModel.toLowerCase()
      );
      if (idx >= 0) {
        state.pricingConfigs[idx] = saved;
      } else {
        state.pricingConfigs.push(saved);
      }
      this.writeLocalState(state);
      return saved;
    });
  }

  public async upsertAlertRule(rule: UsageAlertRule): Promise<UsageAlertRule> {
    const backend = this.assertWriteBackendAvailable();
    const updated: UsageAlertRule = {
      ...rule,
      updatedAt: new Date().toISOString(),
    };

    if (backend === 'supabase' && this.supabaseSchemaMissingUntil <= Date.now()) {
      const supabase = this.getSupabase()!;
      const { error } = await supabase.from('usage_alert_rules').upsert({
        id: updated.id,
        rule_type: updated.ruleType,
        name: updated.name,
        enabled: updated.enabled,
        threshold_value: updated.thresholdValue,
        window_hours: updated.windowHours,
        provider: updated.provider || null,
        account_id: updated.accountId || null,
        cooldown_minutes: updated.cooldownMinutes,
        updated_by: updated.updatedBy || null,
        updated_at: updated.updatedAt,
      });
      if (error) {
        const safeMsg = redactSecrets(error.message || 'Failed upserting alert rule');
        this.handleMissingSupabaseTable(error, 'usage_alert_rules');
        this.assertLocalFallbackAllowedOrThrow(`Failed persisting alert rule in Supabase: ${safeMsg}`);
      } else {
        return updated;
      }
    }

    this.assertLocalFallbackAllowedOrThrow(
      'Usage alert rule store is unavailable in production without Supabase database.'
    );

    return this.withMutex('__local_usage__', async () => {
      const state = this.readLocalState();
      const idx = state.alertRules.findIndex((r) => r.id === updated.id);
      if (idx >= 0) state.alertRules[idx] = updated;
      else state.alertRules.push(updated);
      this.writeLocalState(state);
      return updated;
    });
  }

  public async acknowledgeAlert(alertId: string, acknowledgedBy: string): Promise<boolean> {
    const backend = this.assertWriteBackendAvailable();
    const nowIso = new Date().toISOString();

    if (backend === 'supabase' && this.supabaseSchemaMissingUntil <= Date.now()) {
      const supabase = this.getSupabase()!;
      const { error } = await supabase
        .from('usage_alerts')
        .update({
          acknowledged: true,
          acknowledged_by: acknowledgedBy,
          acknowledged_at: nowIso,
        })
        .eq('id', alertId);
      if (error) {
        const safeMsg = redactSecrets(error.message || 'Failed acknowledging alert');
        this.handleMissingSupabaseTable(error, 'usage_alerts');
        this.assertLocalFallbackAllowedOrThrow(`Failed acknowledging alert in Supabase: ${safeMsg}`);
      } else {
        return true;
      }
    }

    this.assertLocalFallbackAllowedOrThrow(
      'Usage alerts store is unavailable in production without Supabase database.'
    );

    return this.withMutex('__local_usage__', async () => {
      const state = this.readLocalState();
      const found = state.alerts.find((a) => a.id === alertId);
      if (!found) return false;
      found.acknowledged = true;
      found.acknowledgedBy = acknowledgedBy;
      found.acknowledgedAt = nowIso;
      this.writeLocalState(state);
      return true;
    });
  }

  /**
   * Billing reconciliation workflow comparing internal usage records against provider billing exports/invoices.
   */
  public async reconcileProviderBilling(params: {
    provider: string;
    periodStart: string;
    periodEnd: string;
    providerConfirmedBilledUsd: number;
    providerReportedUsage?: Record<string, unknown>;
    notes?: string;
    createdBy?: string;
  }): Promise<{
    reconciliation: BillingReconciliationRecord;
    alertGenerated: UsageAlert | null;
  }> {
    const backend = this.assertWriteBackendAvailable();
    const startMs = Date.parse(params.periodStart);
    const endDate = new Date(params.periodEnd);
    if (/^\d{4}-\d{2}-\d{2}$/.test(params.periodEnd.trim())) {
      endDate.setUTCHours(23, 59, 59, 999);
    }
    const endMs = endDate.getTime();

    const loaded = await this.loadEventsFromBackend(
      new Date(startMs).toISOString(),
      endDate.toISOString()
    );

    const matchingEvents = loaded.events.filter((e) => {
      if (e.provider.toLowerCase() !== params.provider.toLowerCase()) return false;
      const ts = Date.parse(e.createdAt);
      return Number.isFinite(ts) && ts >= startMs && ts <= endMs;
    });

    let estimatedSum = 0;
    let hasEstimated = false;
    let totalCredits = 0;
    let totalTokens = 0;
    let totalSteps = 0;

    for (const ev of matchingEvents) {
      if (typeof ev.estimatedCostUsd === 'number') {
        hasEstimated = true;
        estimatedSum += ev.estimatedCostUsd;
      } else if (typeof ev.confirmedCostUsd === 'number') {
        hasEstimated = true;
        estimatedSum += ev.confirmedCostUsd;
      }
      totalCredits += Number(
        ev.nativeUsageUnits.confirmedCredits ??
          ev.nativeUsageUnits.credits ??
          ev.nativeUsageUnits.estimatedCredits ??
          0
      );
      totalTokens += Number(ev.nativeUsageUnits.totalTokens ?? 0);
      totalSteps += Number(ev.nativeUsageUnits.steps ?? 0);
    }

    const internalEstimatedUsd = hasEstimated ? Number(estimatedSum.toFixed(6)) : null;
    const unreconciledUsd =
      internalEstimatedUsd !== null
        ? Number((params.providerConfirmedBilledUsd - internalEstimatedUsd).toFixed(6))
        : null;
    const divergencePct =
      internalEstimatedUsd !== null && internalEstimatedUsd > 0
        ? Number(
            (((params.providerConfirmedBilledUsd - internalEstimatedUsd) / internalEstimatedUsd) * 100).toFixed(
              2
            )
          )
        : null;

    const status: BillingReconciliationRecord['status'] =
      divergencePct !== null && Math.abs(divergencePct) >= 20 ? 'discrepancy_flagged' : 'reconciled';

    const reconciliation: BillingReconciliationRecord = {
      id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      provider: params.provider.toLowerCase(),
      periodStart: new Date(startMs).toISOString(),
      periodEnd: endDate.toISOString(),
      internalRequestCount: matchingEvents.length,
      internalNativeUnits: {
        requests: matchingEvents.length,
        credits: totalCredits,
        tokens: totalTokens,
        steps: totalSteps,
      },
      internalEstimatedUsd,
      providerReportedUsage: params.providerReportedUsage || {},
      providerConfirmedBilledUsd: Number(params.providerConfirmedBilledUsd.toFixed(6)),
      unreconciledUsd,
      divergencePct,
      status,
      notes: params.notes,
      createdBy: params.createdBy,
      createdAt: new Date().toISOString(),
    };

    const alertGenerated = evaluateCostDivergenceAlert({
      reconciliation,
      rules: loaded.alertRules,
      existingAlerts: loaded.alerts,
    });

    let persistedToSupabase = false;
    if (backend === 'supabase' && this.supabaseSchemaMissingUntil <= Date.now()) {
      const supabase = this.getSupabase()!;
      const { error: recInsertErr } = await supabase.from('billing_reconciliations').insert({
        id: reconciliation.id,
        provider: reconciliation.provider,
        period_start: reconciliation.periodStart,
        period_end: reconciliation.periodEnd,
        internal_request_count: reconciliation.internalRequestCount,
        internal_native_units: reconciliation.internalNativeUnits,
        internal_estimated_usd: reconciliation.internalEstimatedUsd,
        provider_reported_usage: reconciliation.providerReportedUsage,
        provider_confirmed_billed_usd: reconciliation.providerConfirmedBilledUsd,
        unreconciled_usd: reconciliation.unreconciledUsd,
        divergence_pct: reconciliation.divergencePct,
        status: reconciliation.status,
        notes: reconciliation.notes || null,
        created_by: reconciliation.createdBy || null,
        created_at: reconciliation.createdAt,
      });

      if (recInsertErr) {
        const safeMsg = redactSecrets(recInsertErr.message || 'Failed inserting billing reconciliation');
        this.handleMissingSupabaseTable(recInsertErr, 'billing_reconciliations');
        this.assertLocalFallbackAllowedOrThrow(
          `Failed persisting billing reconciliation in Supabase: ${safeMsg}`
        );
      } else {
        persistedToSupabase = true;
        if (alertGenerated) {
          await supabase.from('usage_alerts').insert({
            id: alertGenerated.id,
            rule_id: alertGenerated.ruleId || null,
            rule_type: alertGenerated.ruleType,
            severity: alertGenerated.severity,
            title: alertGenerated.title,
            message: alertGenerated.message,
            provider: alertGenerated.provider || null,
            metric_value: alertGenerated.metricValue,
            threshold_value: alertGenerated.thresholdValue,
            acknowledged: false,
            created_at: alertGenerated.createdAt,
          });
        }
      }
    }

    if (!persistedToSupabase) {
      this.assertLocalFallbackAllowedOrThrow(
        'Billing reconciliation store is unavailable in production without Supabase database.'
      );
      await this.withMutex('__local_usage__', async () => {
        const state = this.readLocalState();
        state.reconciliations.unshift(reconciliation);
        if (alertGenerated) {
          state.alerts.unshift(alertGenerated);
        }
        this.writeLocalState(state);
      });
    }

    return { reconciliation, alertGenerated };
  }

  public async clearAllForTesting(): Promise<void> {
    if (this.getPersistenceBackend() !== 'local_dev_file') return;
    await this.withMutex('__local_usage__', async () => {
      const empty = this.createInitialState();
      empty.migratedLegacyFile = true;
      this.writeLocalState(empty);
    });
  }
}

export const sharedUsageLedgerStore = new UsageLedgerStore();
export { getEffectiveEventUsd };
