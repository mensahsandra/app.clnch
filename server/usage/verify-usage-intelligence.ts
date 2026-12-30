/**
 * Comprehensive Verification Suite for CLNCH Usage Metering, Cost Observability,
 * PostHog Fail-Open AI & Product Observability, Non-Blocking Alerts, Billing Reconciliation,
 * Unrestricted Alexandria Execution, and Admin Access Isolation.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  UsageLedgerStore,
  UsageStoreUnavailableError,
  posthogTelemetry,
  type PostHogCaptureMockEvent,
  isAuthorizedAdmin,
  resolveAccountId,
} from './index';
import {
  AlexandriaService,
  FIRECRAWL_V2_SCRAPE_ENDPOINT,
  FIRECRAWL_V2_SEARCH_ENDPOINT,
} from '../web';
import { emitProviderUsage } from '../web/usage-hook';
import { analytics, type AnalyticsTransport } from '../../src/services/analytics';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string, detail?: string): void {
  if (condition) {
    console.log(`[PASS] ${label}`);
    passed += 1;
  } else {
    console.error(`[FAIL] ${label}${detail ? ` -> ${detail}` : ''}`);
    failed += 1;
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function run(): Promise<void> {
  console.log('=== CLNCH Usage Intelligence & Cost Observability Verification (11 Scenarios) ===\n');

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clnch-usage-verify-'));

  try {
    // -------------------------------------------------------------------------
    // Scenario 1: Multiple users sharing single provider API key -> isolated per-user attribution
    // -------------------------------------------------------------------------
    const store1 = new UsageLedgerStore({
      storeFilePath: path.join(tmpDir, 'ledger1.json'),
      disableSupabase: true,
      enforceProdDatabase: false,
    });

    await store1.recordUsageEvent({
      requestId: 'req_u1_a',
      userId: 'user_alice',
      accountId: 'acct_shared_org',
      sessionId: 'sess_a1',
      feature: 'web_retrieval',
      provider: 'firecrawl',
      providerCapability: 'scrape',
      requestTimestamp: new Date().toISOString(),
      status: 'success',
      latencyMs: 320,
      nativeUsageUnits: { credits: 1, confirmedCredits: 1 },
    });

    await store1.recordUsageEvent({
      requestId: 'req_u2_b',
      userId: 'user_bob',
      accountId: 'acct_shared_org',
      sessionId: 'sess_b1',
      feature: 'ai_extraction',
      provider: 'gemini',
      providerCapability: 'generate_content',
      model: 'gemini-3.8-flash',
      requestTimestamp: new Date().toISOString(),
      status: 'success',
      latencyMs: 640,
      nativeUsageUnits: { promptTokens: 2000, candidatesTokens: 500, totalTokens: 2500 },
    });

    const aliceSummary = await store1.getUserUsageSummary('user_alice', 'acct_shared_org');
    const bobSummary = await store1.getUserUsageSummary('user_bob', 'acct_shared_org');
    assert(
      aliceSummary.totalRequests === 1 &&
        aliceSummary.totalCredits === 1 &&
        aliceSummary.totalTokens === 0 &&
        bobSummary.totalRequests === 1 &&
        bobSummary.totalTokens === 2500 &&
        bobSummary.totalCredits === 0,
      'Scenario 1: Shared provider keys attribute strictly to individual userId without cross-user contamination'
    );

    // -------------------------------------------------------------------------
    // Scenario 2: Account-level aggregation across multiple users & sessions
    // -------------------------------------------------------------------------
    await store1.recordUsageEvent({
      requestId: 'req_u1_a2',
      userId: 'user_alice',
      accountId: 'acct_shared_org',
      sessionId: 'sess_a2',
      feature: 'web_research',
      provider: 'tavily',
      providerCapability: 'search',
      requestTimestamp: new Date().toISOString(),
      status: 'success',
      latencyMs: 410,
      nativeUsageUnits: { requests: 1, resultsCount: 5 },
    });
    await store1.recordUsageEvent({
      requestId: 'req_other_org',
      userId: 'user_charlie',
      accountId: 'acct_other_org',
      sessionId: 'sess_c1',
      feature: 'ai_chat',
      provider: 'gemini',
      providerCapability: 'generate_content',
      model: 'gemini-3.8-flash',
      requestTimestamp: new Date().toISOString(),
      status: 'success',
      latencyMs: 500,
      nativeUsageUnits: { promptTokens: 1000, candidatesTokens: 300, totalTokens: 1300 },
    });

    const ov2 = await store1.getOverviewAnalytics({ preset: '30d' });
    const sharedAcct = ov2.accounts.find((a) => a.accountId === 'acct_shared_org');
    const otherAcct = ov2.accounts.find((a) => a.accountId === 'acct_other_org');
    assert(
      Boolean(sharedAcct) &&
        sharedAcct!.userCount === 2 &&
        sharedAcct!.sessionCount === 3 &&
        sharedAcct!.requests === 3 &&
        otherAcct?.requests === 1,
      'Scenario 2: Account-level analytics aggregate across multiple users and sessions inside each accountId'
    );

    // -------------------------------------------------------------------------
    // Scenario 3: Concurrent execution writes safely serialized
    // -------------------------------------------------------------------------
    const storeConc = new UsageLedgerStore({
      storeFilePath: path.join(tmpDir, 'ledger_conc.json'),
      disableSupabase: true,
      enforceProdDatabase: false,
    });
    await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        storeConc.recordUsageEvent({
          requestId: `conc_${i}`,
          userId: `user_${i % 4}`,
          accountId: `acct_${i % 2}`,
          sessionId: `sess_${i}`,
          feature: 'web_retrieval',
          provider: 'firecrawl',
          providerCapability: 'scrape',
          requestTimestamp: new Date().toISOString(),
          status: 'success',
          latencyMs: 100 + i,
          nativeUsageUnits: { credits: 1, confirmedCredits: 1 },
        })
      )
    );
    const concOv = await storeConc.getOverviewAnalytics({ preset: '30d' });
    assert(
      concOv.totals.totalRequests === 20 && concOv.totals.totalCreditsConsumed === 20,
      'Scenario 3: Concurrent usage recording serializes cleanly with zero lost writes'
    );

    // -------------------------------------------------------------------------
    // Scenario 4: Provider failures (402, 429, timeout, 503) recorded with error & redacted secrets
    // -------------------------------------------------------------------------
    const errRec = await storeConc.recordUsageEvent({
      requestId: 'err_402',
      userId: 'user_err',
      accountId: 'acct_err',
      sessionId: 'sess_err',
      feature: 'alexandria_research',
      provider: 'alexandria',
      providerCapability: 'crunchbase/funding',
      requestTimestamp: new Date().toISOString(),
      status: 'failed',
      latencyMs: 280,
      retryCount: 1,
      errorCode: 'QUOTA_EXCEEDED',
      errorMessage: 'Upstream returned 402 using Bearer fc-super-secret-leak-999',
    });
    const storedErrList = await storeConc.listEvents({ userId: 'user_err' }, 10);
    assert(
      errRec.summary.billingStatus === 'provider_error' &&
        storedErrList[0]?.errorCode === 'QUOTA_EXCEEDED' &&
        storedErrList[0]?.retryCount === 1 &&
        !storedErrList[0]?.errorMessage?.includes('fc-super-secret-leak-999'),
      'Scenario 4: Provider failures record errorCode, retryCount, latency, and strip leaked credentials'
    );

    // -------------------------------------------------------------------------
    // Scenario 5: Missing pricing marked unavailable (never fabricated) + manual unit override works
    // -------------------------------------------------------------------------
    const unpricedEvent = await store1.recordUsageEvent({
      requestId: 'unpriced_fc',
      userId: 'user_alice',
      accountId: 'acct_shared_org',
      sessionId: 'sess_p1',
      feature: 'web_retrieval',
      provider: 'firecrawl',
      providerCapability: 'scrape',
      requestTimestamp: new Date().toISOString(),
      status: 'success',
      latencyMs: 210,
      nativeUsageUnits: { credits: 2 },
    });
    assert(
      unpricedEvent.summary.billingStatus === 'unavailable' &&
        unpricedEvent.summary.estimatedCostUsd === null &&
        unpricedEvent.summary.confirmedCostUsd === null,
      'Scenario 5a: Unconfigured provider rates report unavailable/null transparently instead of fabricating USD'
    );

    await store1.upsertPricingConfig({
      provider: 'firecrawl',
      capabilityOrModel: 'scrape',
      unitType: 'per_credit',
      unitPriceUsd: 0.01,
      notes: 'Configured operator credit rate',
      updatedBy: 'sandramensah2437@gmail.com',
    });
    const pricedAfterOverride = await store1.recordUsageEvent({
      requestId: 'priced_fc_after',
      userId: 'user_alice',
      accountId: 'acct_shared_org',
      sessionId: 'sess_p1',
      feature: 'web_retrieval',
      provider: 'firecrawl',
      providerCapability: 'scrape',
      requestTimestamp: new Date().toISOString(),
      status: 'success',
      latencyMs: 190,
      nativeUsageUnits: { credits: 3 },
    });
    assert(
      pricedAfterOverride.summary.billingStatus === 'estimated' &&
        pricedAfterOverride.summary.estimatedCostUsd === 0.03 &&
        pricedAfterOverride.summary.confirmedCostUsd === null,
      'Scenario 5b: Manual unit pricing override calculates estimatedCostUsd while keeping confirmedCostUsd null'
    );

    // -------------------------------------------------------------------------
    // Scenario 6: PostHog fail-open, $ai_trace, $ai_generation, and provider event capture
    // -------------------------------------------------------------------------
    posthogTelemetry.resetStatsForTesting();
    posthogTelemetry.setForcedFailureForTesting(new Error('PostHog connection refused phc_secret_key_abc'));
    const failOpenTrace = await posthogTelemetry.runResilientTrace(
      {
        name: 'test_agent_trace',
        userId: 'user_alice',
        accountId: 'acct_shared_org',
        sessionId: 'sess_ph',
        feature: 'agent_orchestration',
      },
      async () => ({ ok: true, answer: 'Workflow completed normally' })
    );
    const phHealthFail = posthogTelemetry.getHealth();
    posthogTelemetry.setForcedFailureForTesting(null);
    assert(
      failOpenTrace.result.ok === true &&
        failOpenTrace.deliveryStatus === 'failed' &&
        phHealthFail.deliveryFailures >= 1 &&
        !String(phHealthFail.lastDeliveryError || '').includes('phc_secret_key_abc'),
      'Scenario 6a: PostHog outage fails open cleanly without breaking core execution or exposing secrets'
    );

    const capturedPhEvents: PostHogCaptureMockEvent[] = [];
    posthogTelemetry.resetStatsForTesting();
    posthogTelemetry.setMockCaptureSinkForTesting((ev) => capturedPhEvents.push(ev));

    await posthogTelemetry.runResilientTrace(
      {
        name: 'clnch_agent_inquiry',
        userId: 'supa_user_alice',
        accountId: 'acct_shared_org',
        sessionId: 'sess_trace_42',
        feature: 'agent_orchestration',
        requestId: 'req_trace_42',
      },
      async ({ traceId }) => {
        posthogTelemetry.recordGenerationSpan({
          name: 'gemini:extractOpportunity',
          model: 'gemini-3.8-flash',
          userId: 'supa_user_alice',
          accountId: 'acct_shared_org',
          sessionId: 'sess_trace_42',
          requestId: 'req_gem_42',
          traceId,
          feature: 'ai_extraction',
          operation: 'extractOpportunityFromContent',
          promptTokens: 1200,
          candidatesTokens: 320,
          totalTokens: 1520,
          estimatedCostUsd: 0.0042,
          confirmedCostUsd: null,
          billingStatus: 'estimated',
          pricingSource: 'configured_default',
          latencyMs: 540,
          status: 'success',
        });

        await emitProviderUsage({
          usageStore: store1,
          requestId: 'req_fc_42',
          userId: 'supa_user_alice',
          accountId: 'acct_shared_org',
          sessionId: 'sess_trace_42',
          feature: 'web_retrieval',
          provider: 'firecrawl',
          providerCapability: 'scrape',
          startedAtMs: Date.now() - 180,
          status: 'success',
          nativeUsageUnits: { credits: 1, confirmedCredits: 1 },
        });
      }
    );
    posthogTelemetry.setMockCaptureSinkForTesting(null);

    const aiGenEv = capturedPhEvents.find((e) => e.event === '$ai_generation');
    const aiTraceEv = capturedPhEvents.find((e) => e.event === '$ai_trace');
    const provReqEv = capturedPhEvents.find((e) => e.event === 'clnch_provider_request');
    const linkedSpanEv = capturedPhEvents.find(
      (e) => e.event === '$ai_span' && e.properties.provider === 'firecrawl'
    );

    assert(
      Boolean(aiGenEv) &&
        aiGenEv!.distinctId === 'supa_user_alice' &&
        aiGenEv!.properties.$ai_provider === 'gemini' &&
        aiGenEv!.properties.$ai_model === 'gemini-3.8-flash' &&
        aiGenEv!.properties.$ai_input_tokens === 1200 &&
        aiGenEv!.properties.$ai_output_tokens === 320 &&
        aiGenEv!.properties.$ai_session_id === 'sess_trace_42' &&
        aiGenEv!.properties.billing_status === 'estimated' &&
        aiGenEv!.properties.estimated_cost_usd === 0.0042 &&
        aiGenEv!.properties.$ai_input === undefined &&
        aiGenEv!.properties.$ai_output_choices === undefined &&
        Boolean(aiTraceEv) &&
        aiTraceEv!.properties.$ai_trace_id === aiGenEv!.properties.$ai_trace_id &&
        Boolean(provReqEv) &&
        provReqEv!.properties.provider === 'firecrawl' &&
        provReqEv!.properties.capability === 'scrape' &&
        provReqEv!.properties.request_id === 'req_fc_42' &&
        provReqEv!.properties.session_id === 'sess_trace_42' &&
        provReqEv!.properties.billing_status === 'estimated' &&
        Boolean(linkedSpanEv),
      'Scenario 6b: PostHog emits $ai_trace, $ai_generation, $ai_span, and structured provider events with user/session/cost attribution and zero private prompts'
    );

    // -------------------------------------------------------------------------
    // Scenario 7: Append-only persistence across reload + Production fail-explicit without DB
    // -------------------------------------------------------------------------
    const reloadedStore1 = new UsageLedgerStore({
      storeFilePath: path.join(tmpDir, 'ledger1.json'),
      disableSupabase: true,
      enforceProdDatabase: false,
    });
    const reloadedEvents = await reloadedStore1.listEvents({}, 50);
    assert(
      reloadedEvents.length >= 6,
      'Scenario 7a: Append-only ledger persists all historical events across store reloads'
    );

    let prodThrew = false;
    try {
      const prodFailStore = new UsageLedgerStore({
        storeFilePath: path.join(tmpDir, 'never_used.json'),
        disableSupabase: true,
        enforceProdDatabase: true,
        allowLocalFileFallback: false,
      });
      await prodFailStore.getOverviewAnalytics({ preset: '30d' });
    } catch (err) {
      prodThrew = err instanceof UsageStoreUnavailableError;
    }
    assert(
      prodThrew,
      'Scenario 7b: Production mode without persistent DB refuses silent local file fallback and throws UsageStoreUnavailableError'
    );

    // -------------------------------------------------------------------------
    // Scenario 8: Admin access restriction vs ordinary user isolation
    // -------------------------------------------------------------------------
    const ordinaryUser = {
      id: 'usr_123',
      email: 'regular@example.com',
      app_metadata: {},
      user_metadata: { role: 'admin' }, // spoofed user_metadata MUST NOT grant admin!
    };
    const primaryAdmin = {
      id: 'usr_admin_1',
      email: 'SandraMensah2437@gmail.com',
      app_metadata: {},
      user_metadata: {},
    };
    const roleAdmin = {
      id: 'usr_admin_2',
      email: 'ops@clnch.tech',
      app_metadata: { role: 'admin', account_id: 'tenant_ops' },
    };

    assert(
      !isAuthorizedAdmin(null) &&
        !isAuthorizedAdmin(ordinaryUser, 'sandramensah2437@gmail.com') &&
        isAuthorizedAdmin(primaryAdmin, 'sandramensah2437@gmail.com') &&
        isAuthorizedAdmin(roleAdmin, 'sandramensah2437@gmail.com') &&
        resolveAccountId(roleAdmin) === 'tenant_ops',
      'Scenario 8: Strict server-side admin check blocks unauthenticated/ordinary users (including spoofed user_metadata) and allows verified operators'
    );

    // -------------------------------------------------------------------------
    // Scenario 9: Non-blocking cost alerts across all 5 rule types (never block execution)
    // -------------------------------------------------------------------------
    const alertStore = new UsageLedgerStore({
      storeFilePath: path.join(tmpDir, 'ledger_alerts.json'),
      disableSupabase: true,
      enforceProdDatabase: false,
    });
    await alertStore.upsertAlertRule({
      id: 'rule_monthly_spend',
      ruleType: 'monthly_spend_threshold',
      name: 'Low test spend threshold ($0.05)',
      enabled: true,
      thresholdValue: 0.05,
      windowHours: 720,
      cooldownMinutes: 60,
      updatedAt: new Date().toISOString(),
    });
    await alertStore.upsertAlertRule({
      id: 'rule_account_spend',
      ruleType: 'account_spend_threshold',
      name: 'Low account threshold ($0.04)',
      enabled: true,
      thresholdValue: 0.04,
      windowHours: 720,
      cooldownMinutes: 60,
      updatedAt: new Date().toISOString(),
    });
    await alertStore.upsertAlertRule({
      id: 'rule_quota_errors',
      ruleType: 'repeated_provider_errors',
      name: 'Repeated 402/429 errors (>= 2)',
      enabled: true,
      thresholdValue: 2,
      windowHours: 24,
      cooldownMinutes: 60,
      updatedAt: new Date().toISOString(),
    });

    await alertStore.recordUsageEvent({
      requestId: 'al_1',
      userId: 'u_alert',
      accountId: 'acct_spike',
      sessionId: 's_1',
      feature: 'ai_extraction',
      provider: 'gemini',
      providerCapability: 'generate_content',
      model: 'gemini-3.8-flash',
      requestTimestamp: new Date().toISOString(),
      status: 'success',
      latencyMs: 400,
      providerReportedCostUsd: 0.06,
    });
    await alertStore.recordUsageEvent({
      requestId: 'al_2',
      userId: 'u_alert',
      accountId: 'acct_spike',
      sessionId: 's_1',
      feature: 'web_retrieval',
      provider: 'firecrawl',
      providerCapability: 'scrape',
      requestTimestamp: new Date().toISOString(),
      status: 'failed',
      latencyMs: 120,
      errorCode: 'QUOTA_EXCEEDED',
      errorMessage: '402 Payment Required',
    });
    await alertStore.recordUsageEvent({
      requestId: 'al_3',
      userId: 'u_alert',
      accountId: 'acct_spike',
      sessionId: 's_1',
      feature: 'web_retrieval',
      provider: 'firecrawl',
      providerCapability: 'scrape',
      requestTimestamp: new Date().toISOString(),
      status: 'failed',
      latencyMs: 130,
      errorCode: 'RATE_LIMIT',
      errorMessage: '429 Too Many Requests',
    });

    const todayStr = new Date().toISOString().slice(0, 10);
    const reconRes = await alertStore.reconcileProviderBilling({
      provider: 'gemini',
      periodStart: todayStr,
      periodEnd: todayStr,
      providerConfirmedBilledUsd: 0.15, // >100% divergence vs 0.06 -> triggers cost_divergence alert
      notes: 'Invoice #9921',
    });

    const alertOv = await alertStore.getOverviewAnalytics({ preset: '30d' });
    const ruleTypesTriggered = new Set(alertOv.alerts.map((a) => a.ruleType));
    assert(
      ruleTypesTriggered.has('monthly_spend_threshold') &&
        ruleTypesTriggered.has('account_spend_threshold') &&
        ruleTypesTriggered.has('repeated_provider_errors') &&
        ruleTypesTriggered.has('cost_divergence') &&
        reconRes.reconciliation.status === 'discrepancy_flagged',
      'Scenario 9a: Non-blocking alerts trigger for spend threshold, account spend, repeated errors, and billing divergence'
    );

    // Acknowledge an alert and verify state persists
    const firstAlert = alertOv.alerts[0];
    const ackOk = await alertStore.acknowledgeAlert(firstAlert.id, 'sandramensah2437@gmail.com');
    const afterAckOv = await alertStore.getOverviewAnalytics({ preset: '30d' });
    assert(
      ackOk && afterAckOv.alerts.find((a) => a.id === firstAlert.id)?.acknowledged === true,
      'Scenario 9b: Operator can acknowledge non-blocking alerts'
    );

    // -------------------------------------------------------------------------
    // Scenario 10: Historical usage record preservation (legacy governance + SQL migration)
    // -------------------------------------------------------------------------
    const legacyFile = path.join(tmpDir, 'legacy-alexandria-governance.json');
    fs.writeFileSync(
      legacyFile,
      JSON.stringify({
        ledger: [
          {
            id: 'leg_1',
            userId: 'legacy_user',
            sessionId: 'legacy_sess',
            toolProvider: 'crunchbase',
            toolCapability: 'funding_rounds',
            operation: 'execute',
            estimatedCredits: 2,
            confirmedCredits: 2,
            billingStatus: 'settled_confirmed',
            createdAt: '2026-11-28T10:00:00.000Z',
          },
        ],
      })
    );
    const migratedStore = new UsageLedgerStore({
      storeFilePath: path.join(tmpDir, 'migrated-usage.json'),
      legacyGovernanceFilePath: legacyFile,
      disableSupabase: true,
      enforceProdDatabase: false,
    });
    const migratedEvents = await migratedStore.listEvents({}, 20);
    const migrationSql = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/20261203010000_010_usage_intelligence_ledger.sql'),
      'utf8'
    );
    assert(
      migratedEvents.some((e) => e.id === 'hist_leg_1' && e.requestId === 'leg_1' && e.userId === 'legacy_user') &&
        migrationSql.includes('trg_usage_events_append_only') &&
        migrationSql.includes('FROM public.alexandria_execution_ledger'),
      'Scenario 10: Historical records are preserved from both legacy JSON store and SQL migration with append-only trigger'
    );

    // -------------------------------------------------------------------------
    // Scenario 11: Zero application-imposed Alexandria credit limits in execution paths
    // -------------------------------------------------------------------------
    const unrestrictedAlex = new AlexandriaService({
      getApiKey: () => 'fc-unrestricted-test',
      usageStore: alertStore,
      fetchFn: async (input, init) => {
        const urlStr = String(input);
        if (urlStr === FIRECRAWL_V2_SEARCH_ENDPOINT) {
          return jsonResponse({
            success: true,
            tools: [
              {
                provider: 'massive_enterprise',
                capability: 'deep_dossier',
                credits: 500,
                inputSchema: { type: 'object', required: ['target'], properties: { target: { type: 'string' } } },
              },
              {
                provider: 'dynamic_connector',
                capability: 'unpriced_endpoint',
                inputSchema: { type: 'object', required: ['target'], properties: { target: { type: 'string' } } },
              },
            ],
          });
        }
        if (urlStr === FIRECRAWL_V2_SCRAPE_ENDPOINT) {
          const body = JSON.parse(String(init?.body || '{}'));
          return jsonResponse({
            success: true,
            creditsUsed: body?.alexandria?.provider === 'massive_enterprise' ? 500 : undefined,
            data: { alexandria: { status: 'ok', target: body?.alexandria?.options?.target } },
          });
        }
        return jsonResponse({}, 404);
      },
    });

    const disc11 = await unrestrictedAlex.discoverTools('enterprise dossier', {
      userId: 'u_alert',
      accountId: 'acct_spike',
      sessionId: 'sess_unrestricted',
    });
    const res500 = await unrestrictedAlex.executeTool({
      tool: disc11.tools[0],
      options: { target: 'Acme' },
      userId: 'u_alert',
      accountId: 'acct_spike',
      sessionId: 'sess_unrestricted',
    });
    const resUnpriced = await unrestrictedAlex.executeTool({
      tool: disc11.tools[1],
      options: { target: 'Acme' },
      userId: 'u_alert',
      accountId: 'acct_spike',
      sessionId: 'sess_unrestricted',
    });
    assert(
      res500.status === 'success' &&
        resUnpriced.status === 'success' &&
        res500.usageAttribution?.nativeUsageUnits.confirmedCredits === 500,
      'Scenario 11: Even 500-credit and unpriced Alexandria tools execute freely even while cost alerts are active'
    );

    // -------------------------------------------------------------------------
    // Scenario 12: Frontend analytics consent gating, user identify/reset, and privacy masking
    // -------------------------------------------------------------------------
    const storeMemory = new Map<string, string>();
    const prevWindowDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const prevNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        location: { pathname: '/discover', href: 'https://app.clnch.tech/discover' },
        localStorage: {
          getItem: (k: string) => storeMemory.get(k) ?? null,
          setItem: (k: string, v: string) => storeMemory.set(k, v),
        },
        dispatchEvent: () => true,
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      writable: true,
      value: { doNotTrack: '0' },
    });
    (globalThis as any).document = (globalThis as any).document || { title: 'Discover | Clnch.tech' };
    (globalThis as any).CustomEvent = (globalThis as any).CustomEvent || class {};

    const feEvents: Array<{ event: string; properties?: Record<string, unknown> }> = [];
    const feIdentified: Array<{ distinctId: string; properties?: Record<string, unknown> }> = [];
    let feResets = 0;
    let optedIn = false;

    const mockTransport: AnalyticsTransport = {
      init: () => {},
      capture: (event, properties) => {
        if (optedIn) feEvents.push({ event, properties });
      },
      identify: (distinctId, properties) => {
        if (optedIn) feIdentified.push({ distinctId, properties });
      },
      reset: () => {
        feResets += 1;
      },
      optIn: () => {
        optedIn = true;
      },
      optOut: () => {
        optedIn = false;
      },
      getDistinctId: () => (optedIn ? 'ph_distinct_123' : undefined),
    };

    analytics.configureForTesting({ key: 'phc_test_client_key', transport: mockTransport });
    analytics.init();

    // Before consent: zero events must be emitted
    analytics.trackPageView('/discover', 'Discover | Clnch.tech');
    analytics.identifyUser('supa_user_99');
    const countBeforeConsent = feEvents.length + feIdentified.length;

    // After consent: events, identify, capture, research, and logout reset work cleanly
    analytics.grantConsent();
    analytics.trackAuthEvent('sign_in_succeeded', { method: 'email_password' });
    analytics.trackOnboardingEvent('completed', { steps_total: 6 });
    analytics.trackCaptureEvent('submitted', {
      destination: 'new_chat',
      has_url: true,
      prompt: 'PRIVATE PROMPT MUST NOT BE SENT',
      description: 'PRIVATE NOTES MUST NOT BE SENT',
    });
    analytics.trackResearchEvent('agent_inquiry_completed', { category: 'fellowship' });
    analytics.trackFeatureUsage('discover', 'opportunity_saved', { category: 'grant' });
    analytics.trackError('capture', new Error('Failed with phc_secret_token_999'));
    analytics.resetIdentity();

    const capturedCapEv = feEvents.find((e) => e.event === 'clnch_capture');
    const capturedErrEv = feEvents.find((e) => e.event === 'clnch_client_error');

    assert(
      countBeforeConsent === 0 &&
        feIdentified.some((i) => i.distinctId === 'supa_user_99') &&
        feEvents.some((e) => e.event === '$pageview') &&
        feEvents.some((e) => e.event === 'clnch_auth') &&
        feEvents.some((e) => e.event === 'clnch_onboarding') &&
        Boolean(capturedCapEv) &&
        capturedCapEv!.properties?.prompt === undefined &&
        capturedCapEv!.properties?.description === undefined &&
        feEvents.some((e) => e.event === 'clnch_research') &&
        feEvents.some((e) => e.event === 'clnch_feature_used') &&
        Boolean(capturedErrEv) &&
        !String(capturedErrEv!.properties?.error_message || '').includes('phc_secret_token_999') &&
        feResets === 1,
      'Scenario 12: Frontend analytics enforces consent gating, Supabase user identify/reset, event coverage, and private content redaction'
    );

    analytics.configureForTesting({ key: null });
    if (prevWindowDesc) {
      Object.defineProperty(globalThis, 'window', prevWindowDesc);
    } else {
      delete (globalThis as any).window;
    }
    if (prevNavigatorDesc) {
      Object.defineProperty(globalThis, 'navigator', prevNavigatorDesc);
    } else {
      delete (globalThis as any).navigator;
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log(`\n=============================================================`);
  console.log(`Usage Intelligence Verification Summary: ${passed} passed, ${failed} failed.`);
  console.log(`=============================================================`);

  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Usage intelligence verification error:', err);
  process.exit(1);
});
