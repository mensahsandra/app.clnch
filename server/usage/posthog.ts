import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { PostHog } from 'posthog-node';
import { redactSecrets } from '../web/security';
import type { NativeUsageUnits, PricingSource, UsageBillingStatus } from './types';

export interface PostHogHealthSnapshot {
  configured: boolean;
  enabled: boolean;
  host: string;
  deliveryFailures: number;
  lastDeliveryError?: string;
  lastDeliveryErrorAt?: string;
  eventsAttempted: number;
  eventsCaptured: number;
  tracesAttempted: number;
  tracesDelivered: number;
}

export interface PostHogTraceContext {
  traceId: string;
  userId: string;
  accountId: string;
  sessionId: string;
  feature: string;
  distinctId?: string;
}

export interface PostHogCaptureMockEvent {
  lane: 'ai' | 'analytics';
  distinctId: string;
  event: string;
  properties: Record<string, unknown>;
}

type TraceFailureListener = (safeError: string) => void;

const DEFAULT_POSTHOG_HOST = 'https://us.i.posthog.com';

class PostHogTelemetryManager {
  private initialized = false;
  private enabled = false;
  private host = DEFAULT_POSTHOG_HOST;
  private client: PostHog | null = null;
  private activeToken = '';
  private traceStorage = new AsyncLocalStorage<PostHogTraceContext>();
  private deliveryFailures = 0;
  private lastDeliveryError: string | undefined;
  private lastDeliveryErrorAt: string | undefined;
  private eventsAttempted = 0;
  private eventsCaptured = 0;
  private tracesAttempted = 0;
  private tracesDelivered = 0;
  private forcedFailureForTesting: Error | null = null;
  private mockCaptureSink: ((event: PostHogCaptureMockEvent) => void) | null = null;
  private failureListeners = new Set<TraceFailureListener>();

  public isConfigured(): boolean {
    const token = process.env.POSTHOG_PROJECT_TOKEN?.trim() || '';
    return Boolean(token);
  }

  public getHost(): string {
    return (process.env.POSTHOG_HOST?.trim() || DEFAULT_POSTHOG_HOST).replace(/\/+$/, '');
  }

  public init(): boolean {
    const token = process.env.POSTHOG_PROJECT_TOKEN?.trim() || '';
    const nextHost = this.getHost();

    if (this.initialized && this.activeToken === token && this.host === nextHost) {
      return this.enabled;
    }

    this.initialized = true;
    this.activeToken = token;
    this.host = nextHost;

    if (!token) {
      this.enabled = false;
      this.client = null;
      return false;
    }

    try {
      const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
      const client = new PostHog(token, {
        host: nextHost,
        flushAt: isServerless ? 1 : 10,
        flushInterval: isServerless ? 0 : 5000,
        requestTimeout: 5000,
        disableGeoip: true,
        privacyMode: true,
        enableFullAiCapture: false,
        enableExceptionAutocapture: false,
      });

      client.on('error', (err: unknown) => {
        this.recordFailure(err, 'PostHog delivery error');
      });

      this.client = client;
      this.enabled = true;
      return true;
    } catch (err: unknown) {
      this.recordFailure(err, 'PostHog initialization failed');
      this.enabled = false;
      this.client = null;
      return false;
    }
  }

  public getHealth(): PostHogHealthSnapshot {
    return {
      configured: this.isConfigured(),
      enabled: this.enabled,
      host: this.getHost(),
      deliveryFailures: this.deliveryFailures,
      lastDeliveryError: this.lastDeliveryError,
      lastDeliveryErrorAt: this.lastDeliveryErrorAt,
      eventsAttempted: this.eventsAttempted,
      eventsCaptured: this.eventsCaptured,
      tracesAttempted: this.tracesAttempted,
      tracesDelivered: this.tracesDelivered,
    };
  }

  public setForcedFailureForTesting(err: Error | null): void {
    this.forcedFailureForTesting = err;
  }

  public setMockCaptureSinkForTesting(sink: ((event: PostHogCaptureMockEvent) => void) | null): void {
    this.mockCaptureSink = sink;
  }

  public onFailure(listener: TraceFailureListener): () => void {
    this.failureListeners.add(listener);
    return () => this.failureListeners.delete(listener);
  }

  public resetStatsForTesting(): void {
    this.deliveryFailures = 0;
    this.lastDeliveryError = undefined;
    this.lastDeliveryErrorAt = undefined;
    this.eventsAttempted = 0;
    this.eventsCaptured = 0;
    this.tracesAttempted = 0;
    this.tracesDelivered = 0;
    this.forcedFailureForTesting = null;
    this.mockCaptureSink = null;
    this.initialized = false;
    this.enabled = false;
    this.client = null;
    this.activeToken = '';
  }

  public getActiveTraceContext(): PostHogTraceContext | undefined {
    return this.traceStorage.getStore();
  }

  public getActiveTraceId(): string | undefined {
    return this.traceStorage.getStore()?.traceId;
  }

  private recordFailure(err: unknown, prefix: string): void {
    const rawMsg = err instanceof Error ? err.message : String(err);
    const safeMsg = redactSecrets(`${prefix}: ${rawMsg}`);
    this.deliveryFailures += 1;
    this.lastDeliveryError = safeMsg;
    this.lastDeliveryErrorAt = new Date().toISOString();
    console.warn(`[CLNCH PostHog Fail-Open] ${safeMsg}`);
    for (const listener of this.failureListeners) {
      try {
        listener(safeMsg);
      } catch {
        // Ignore listener failure
      }
    }
  }

  private sanitizeProperties(props: Record<string, unknown>): Record<string, unknown> {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined) continue;
      if (typeof v === 'string') {
        clean[k] = redactSecrets(v).slice(0, 800);
      } else {
        clean[k] = v;
      }
    }
    return clean;
  }

  private emit(
    lane: 'ai' | 'analytics',
    distinctId: string,
    event: string,
    properties: Record<string, unknown>
  ): 'sent' | 'skipped_unconfigured' | 'failed' {
    this.eventsAttempted += 1;
    const safeDistinctId = (distinctId || 'anonymous').trim() || 'anonymous';
    const safeProps = this.sanitizeProperties({
      ...properties,
      $process_person_profile: safeDistinctId !== 'anonymous',
    });

    if (this.forcedFailureForTesting) {
      this.recordFailure(this.forcedFailureForTesting, 'PostHog exporter error');
      return 'failed';
    }

    if (this.mockCaptureSink) {
      try {
        this.mockCaptureSink({
          lane,
          distinctId: safeDistinctId,
          event,
          properties: safeProps,
        });
        this.eventsCaptured += 1;
        return 'sent';
      } catch (err: unknown) {
        this.recordFailure(err, 'PostHog mock sink failure');
        return 'failed';
      }
    }

    if (!this.init() || !this.client) {
      return 'skipped_unconfigured';
    }

    try {
      const payload = {
        distinctId: safeDistinctId,
        event,
        properties: safeProps,
        options: {
          process_person_profile: safeDistinctId !== 'anonymous',
        },
      };

      if (lane === 'ai') {
        this.client.captureAi(payload);
      } else {
        this.client.capture(payload);
      }
      this.eventsCaptured += 1;
      return 'sent';
    } catch (err: unknown) {
      this.recordFailure(err, `PostHog ${event} capture failed`);
      return 'failed';
    }
  }

  /**
   * Identifies an authenticated user to PostHog without sending sensitive PII beyond safe profile metadata.
   */
  public identifyUser(params: {
    userId: string;
    accountId?: string;
    roleType?: string;
  }): void {
    if (!params.userId || params.userId === 'anonymous') return;
    if (this.forcedFailureForTesting || !this.init() || !this.client) return;

    try {
      this.client.identify({
        distinctId: params.userId,
        properties: {
          account_id: params.accountId || params.userId,
          ...(params.roleType ? { role_type: params.roleType } : {}),
        },
      });
    } catch (err: unknown) {
      this.recordFailure(err, 'PostHog user identify failed');
    }
  }

  /**
   * Runs an async agent/workflow operation inside a correlated PostHog `$ai_trace` context.
   * Fail-open: analytics failures never interrupt CLNCH execution; business errors propagate normally.
   */
  public async runResilientTrace<T>(
    params: {
      name: string;
      userId: string;
      accountId?: string;
      sessionId: string;
      feature: string;
      distinctId?: string;
      requestId?: string;
      metadata?: Record<string, string | number | boolean>;
    },
    fn: (ctx: { traceId: string }) => Promise<T>
  ): Promise<{ result: T; traceId: string; deliveryStatus: 'sent' | 'skipped_unconfigured' | 'failed' }> {
    this.tracesAttempted += 1;
    const traceId = `tr_${randomUUID()}`;
    const startedAtMs = Date.now();
    const ctx: PostHogTraceContext = {
      traceId,
      userId: (params.userId || 'anonymous').trim() || 'anonymous',
      accountId: (params.accountId || params.userId || 'anonymous').trim() || 'anonymous',
      sessionId: (params.sessionId || 'default_session').trim() || 'default_session',
      feature: params.feature || 'agent_orchestration',
      distinctId: params.distinctId,
    };

    let status: 'success' | 'failed' = 'success';
    let safeErrorMessage: string | undefined;

    try {
      const result = await this.traceStorage.run(ctx, async () => fn({ traceId }));
      const deliveryStatus = this.emit(
        'ai',
        params.distinctId || ctx.userId,
        '$ai_trace',
        {
          $ai_trace_id: traceId,
          $ai_session_id: ctx.sessionId,
          $ai_span_name: params.name,
          $ai_latency: Number(((Date.now() - startedAtMs) / 1000).toFixed(4)),
          $ai_is_error: false,
          user_id: ctx.userId,
          account_id: ctx.accountId,
          session_id: ctx.sessionId,
          request_id: params.requestId,
          trace_id: traceId,
          feature: ctx.feature,
          status: 'success',
          privacy_redacted: true,
          ...(params.metadata || {}),
        }
      );

      if (deliveryStatus === 'sent') {
        this.tracesDelivered += 1;
      }

      return { result, traceId, deliveryStatus };
    } catch (err: unknown) {
      status = 'failed';
      safeErrorMessage = redactSecrets(err instanceof Error ? err.message : String(err)).slice(0, 400);
      this.emit('ai', params.distinctId || ctx.userId, '$ai_trace', {
        $ai_trace_id: traceId,
        $ai_session_id: ctx.sessionId,
        $ai_span_name: params.name,
        $ai_latency: Number(((Date.now() - startedAtMs) / 1000).toFixed(4)),
        $ai_is_error: true,
        $ai_error: safeErrorMessage,
        user_id: ctx.userId,
        account_id: ctx.accountId,
        session_id: ctx.sessionId,
        request_id: params.requestId,
        trace_id: traceId,
        feature: ctx.feature,
        status,
        privacy_redacted: true,
        ...(params.metadata || {}),
      });
      throw err;
    }
  }

  /**
   * Emits a PostHog `$ai_generation` event for Gemini LLM calls without sending full private prompts or outputs.
   */
  public recordGenerationSpan(params: {
    name: string;
    model: string;
    userId: string;
    accountId?: string;
    sessionId: string;
    requestId: string;
    traceId?: string;
    distinctId?: string;
    feature: string;
    operation?: string;
    promptTokens?: number;
    candidatesTokens?: number;
    cachedContentTokens?: number;
    thoughtsTokens?: number;
    totalTokens?: number;
    nativeUsageUnits?: NativeUsageUnits;
    estimatedCostUsd?: number | null;
    confirmedCostUsd?: number | null;
    billingStatus?: UsageBillingStatus;
    pricingSource?: PricingSource;
    latencyMs: number;
    retryCount?: number;
    status: 'success' | 'failed';
    errorCode?: string;
    errorMessage?: string;
    metadata?: Record<string, unknown>;
  }): { traceId: string; deliveryStatus: 'sent' | 'skipped_unconfigured' | 'failed' } {
    const active = this.getActiveTraceContext();
    const traceId = params.traceId || active?.traceId || `tr_${randomUUID()}`;
    const spanId = `sp_${randomUUID()}`;
    const distinctId = params.distinctId || active?.distinctId || params.userId || 'anonymous';
    const costForAiAnalytics =
      typeof params.confirmedCostUsd === 'number'
        ? params.confirmedCostUsd
        : typeof params.estimatedCostUsd === 'number'
          ? params.estimatedCostUsd
          : undefined;

    const deliveryStatus = this.emit('ai', distinctId, '$ai_generation', {
      $ai_trace_id: traceId,
      $ai_session_id: params.sessionId,
      $ai_span_id: spanId,
      $ai_span_name: params.name,
      $ai_provider: 'gemini',
      $ai_model: params.model,
      $ai_input_tokens: params.promptTokens ?? 0,
      $ai_output_tokens: params.candidatesTokens ?? 0,
      ...(typeof params.cachedContentTokens === 'number' && params.cachedContentTokens > 0
        ? { $ai_cache_read_input_tokens: params.cachedContentTokens }
        : {}),
      ...(typeof params.thoughtsTokens === 'number' && params.thoughtsTokens > 0
        ? { $ai_reasoning_tokens: params.thoughtsTokens }
        : {}),
      $ai_latency: Number((Math.max(0, params.latencyMs) / 1000).toFixed(4)),
      $ai_stream: false,
      $ai_is_error: params.status === 'failed',
      ...(params.errorMessage ? { $ai_error: redactSecrets(params.errorMessage).slice(0, 400) } : {}),
      ...(typeof costForAiAnalytics === 'number' ? { $ai_total_cost_usd: costForAiAnalytics } : {}),
      user_id: params.userId,
      account_id: params.accountId || params.userId,
      session_id: params.sessionId,
      request_id: params.requestId,
      trace_id: traceId,
      provider: 'gemini',
      capability: params.model,
      operation: params.operation || 'generateContent',
      feature: params.feature,
      latency_ms: Math.max(0, Math.round(params.latencyMs)),
      status: params.status,
      success: params.status === 'success',
      retry_count: params.retryCount ?? 0,
      native_usage_units: params.nativeUsageUnits || {
        requests: 1,
        promptTokens: params.promptTokens,
        candidatesTokens: params.candidatesTokens,
        cachedContentTokens: params.cachedContentTokens,
        thoughtsTokens: params.thoughtsTokens,
        totalTokens: params.totalTokens,
      },
      estimated_cost_usd: params.estimatedCostUsd ?? null,
      confirmed_cost_usd: params.confirmedCostUsd ?? null,
      billing_status: params.billingStatus || (params.status === 'failed' ? 'provider_error' : 'unavailable'),
      pricing_source: params.pricingSource || 'unavailable',
      error_code: params.errorCode,
      privacy_redacted: true,
      ...(params.metadata || {}),
    });

    return { traceId, deliveryStatus };
  }

  /**
   * Emits a custom structured event for non-LLM external web providers (Firecrawl, Alexandria, TinyFish, Tavily, Exa, Jina)
   * plus a linked `$ai_span` when inside an active agent trace.
   */
  public recordToolSpan(params: {
    name: string;
    provider: string;
    capability: string;
    operation?: string;
    userId: string;
    accountId?: string;
    sessionId: string;
    requestId: string;
    traceId?: string;
    distinctId?: string;
    feature: string;
    status: 'success' | 'partial' | 'failed';
    latencyMs: number;
    retryCount?: number;
    nativeUsageUnits?: NativeUsageUnits;
    estimatedCostUsd?: number | null;
    confirmedCostUsd?: number | null;
    billingStatus?: UsageBillingStatus;
    pricingSource?: PricingSource;
    errorCode?: string;
    errorMessage?: string;
    metadata?: Record<string, unknown>;
  }): { traceId: string; deliveryStatus: 'sent' | 'skipped_unconfigured' | 'failed' } {
    const active = this.getActiveTraceContext();
    const traceId = params.traceId || active?.traceId || `tr_${randomUUID()}`;
    const spanId = `sp_${randomUUID()}`;
    const distinctId = params.distinctId || active?.distinctId || params.userId || 'anonymous';
    const safeError = params.errorMessage ? redactSecrets(params.errorMessage).slice(0, 400) : undefined;

    const sharedProps: Record<string, unknown> = {
      $ai_trace_id: traceId,
      $ai_session_id: params.sessionId,
      $ai_span_id: spanId,
      $ai_span_name: params.name,
      $ai_latency: Number((Math.max(0, params.latencyMs) / 1000).toFixed(4)),
      $ai_is_error: params.status === 'failed',
      ...(safeError ? { $ai_error: safeError } : {}),
      user_id: params.userId,
      account_id: params.accountId || params.userId,
      session_id: params.sessionId,
      request_id: params.requestId,
      trace_id: traceId,
      provider: params.provider,
      capability: params.capability,
      operation: params.operation,
      feature: params.feature,
      status: params.status,
      success: params.status !== 'failed',
      latency_ms: Math.max(0, Math.round(params.latencyMs)),
      retry_count: params.retryCount ?? 0,
      native_usage_units: params.nativeUsageUnits || {},
      estimated_cost_usd: params.estimatedCostUsd ?? null,
      confirmed_cost_usd: params.confirmedCostUsd ?? null,
      billing_status: params.billingStatus || (params.status === 'failed' ? 'provider_error' : 'unavailable'),
      pricing_source: params.pricingSource || 'unavailable',
      error_code: params.errorCode,
      error_message: safeError,
      privacy_redacted: true,
      ...(params.metadata || {}),
    };

    const deliveryStatus = this.emit('analytics', distinctId, 'clnch_provider_request', sharedProps);

    if (active) {
      this.emit('ai', distinctId, '$ai_span', sharedProps);
    }

    return { traceId, deliveryStatus };
  }

  /**
   * Emits structured agent tool execution telemetry without private inquiry or document bodies.
   */
  public recordAgentStep(params: {
    name: string;
    toolName?: string;
    userId: string;
    accountId?: string;
    sessionId: string;
    traceId?: string;
    distinctId?: string;
    status: 'success' | 'failed';
    latencyMs: number;
    metadata?: Record<string, unknown>;
  }): { traceId: string; deliveryStatus: 'sent' | 'skipped_unconfigured' | 'failed' } {
    const active = this.getActiveTraceContext();
    const traceId = params.traceId || active?.traceId || `tr_${randomUUID()}`;
    const spanId = `sp_${randomUUID()}`;
    const distinctId = params.distinctId || active?.distinctId || params.userId || 'anonymous';

    const deliveryStatus = this.emit('ai', distinctId, '$ai_span', {
      $ai_trace_id: traceId,
      $ai_session_id: params.sessionId,
      $ai_span_id: spanId,
      $ai_span_name: params.name,
      $ai_latency: Number((Math.max(0, params.latencyMs) / 1000).toFixed(4)),
      $ai_is_error: params.status === 'failed',
      user_id: params.userId,
      account_id: params.accountId || params.userId,
      session_id: params.sessionId,
      trace_id: traceId,
      tool_name: params.toolName,
      status: params.status,
      latency_ms: Math.max(0, Math.round(params.latencyMs)),
      privacy_redacted: true,
      ...(params.metadata || {}),
    });

    return { traceId, deliveryStatus };
  }

  /**
   * Captures user feedback scores tied to an AI trace ID (fail-open).
   */
  public async submitUserFeedback(params: {
    userId?: string;
    traceId: string;
    name: string;
    value: number;
    comment?: string;
  }): Promise<{ delivered: boolean; error?: string }> {
    if (!params.traceId) {
      return { delivered: false, error: 'traceId is required.' };
    }

    const status = this.emit('ai', params.userId || 'anonymous', '$ai_feedback', {
      $ai_trace_id: params.traceId,
      feedback_name: params.name || 'user_feedback',
      feedback_value: params.value,
      comment: params.comment ? redactSecrets(params.comment).slice(0, 400) : undefined,
      privacy_redacted: true,
    });

    if (status === 'sent') {
      return { delivered: true };
    }
    return {
      delivered: false,
      error:
        status === 'skipped_unconfigured'
          ? 'PostHog telemetry is not configured on the server.'
          : this.lastDeliveryError || 'PostHog feedback delivery failed.',
    };
  }

  public async flush(): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.flush();
    } catch (err: unknown) {
      this.recordFailure(err, 'PostHog flush error');
    }
  }

  public async shutdown(): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.shutdown();
    } catch (err: unknown) {
      this.recordFailure(err, 'PostHog shutdown error');
    } finally {
      this.client = null;
      this.enabled = false;
      this.initialized = false;
    }
  }
}

export const posthogTelemetry = new PostHogTelemetryManager();
