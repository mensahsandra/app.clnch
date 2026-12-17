/**
 * CLNCH Stage 0 Verification Suite:
 * Authentication, RLS/Ownership Migration Integrity, Extension Ownership,
 * Usage Ledger Production Failure Semantics, SSRF / Redirect Security, and Rate Limiting.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { UsageLedgerStore, UsageStoreUnavailableError } from './usage/index.ts';
import {
  validateTargetUrl,
  verifyPublicDnsResolution,
  safePublicFetch,
  SafeFetchError,
  validatePublicHostname,
} from './web/security.ts';
import { setRuntimeComposioKey } from './integrations/composio.ts';

process.env.CLNCH_NO_LISTEN = 'true';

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

function makeJsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...(headers || {}) },
  });
}

function createMockAuthSupabaseClient() {
  const users: Record<string, { id: string; email: string; app_metadata: Record<string, unknown> }> = {
    token_user_alpha: {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'alpha@clnch.test',
      app_metadata: { role: 'user' },
    },
    token_user_beta: {
      id: '22222222-2222-4222-8222-222222222222',
      email: 'beta@clnch.test',
      app_metadata: { role: 'user' },
    },
    token_admin_op: {
      id: '99999999-9999-4999-8999-999999999999',
      email: 'operator@clnch.test',
      app_metadata: { role: 'admin' },
    },
  };

  return {
    auth: {
      async getUser(jwt?: string) {
        if (!jwt || !users[jwt]) {
          return { data: { user: null }, error: { message: 'Invalid or expired JWT' } };
        }
        return { data: { user: users[jwt] }, error: null };
      },
    },
    from(table: string) {
      const chain = {
        select() {
          return chain;
        },
        eq() {
          return chain;
        },
        order() {
          return chain;
        },
        limit() {
          return chain;
        },
        async maybeSingle() {
          if (table === 'user_profiles') {
            return {
              data: {
                full_name: 'Stage0 Test User',
                preferred_name: 'Stage0',
                background: 'Research Fellow',
                role_type: 'student',
                goals: 'Fellowships',
                opportunity_types: ['fellowship'],
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
      };
      return chain;
    },
  };
}

function createMockUsageSupabaseClient(mode: 'pgrst205' | 'rls42501' | 'healthy') {
  const errForMode =
    mode === 'pgrst205'
      ? {
          code: 'PGRST205',
          message: "Could not find the table 'public.usage_events' in the schema cache",
        }
      : mode === 'rls42501'
        ? {
            code: '42501',
            message: 'new row violates row-level security policy for table "usage_events"',
          }
        : null;

  return {
    from(_table: string) {
      const result = errForMode ? { data: null, error: errForMode } : { data: [], error: null };
      const builder: any = {
        select() {
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        gte() {
          return builder;
        },
        lte() {
          return builder;
        },
        eq() {
          return builder;
        },
        insert: async () => result,
        upsert: async () => result,
        update() {
          return builder;
        },
        then(resolve: (val: unknown) => unknown, reject?: (err: unknown) => unknown) {
          return Promise.resolve(result).then(resolve, reject);
        },
      };
      return builder;
    },
  };
}

async function expectUsageUnavailable(fn: () => Promise<unknown>, label: string): Promise<void> {
  try {
    await fn();
    assert(false, label, 'Expected UsageStoreUnavailableError but call succeeded');
  } catch (err) {
    assert(
      err instanceof UsageStoreUnavailableError,
      label,
      err instanceof Error ? `${err.name}: ${err.message}` : String(err)
    );
  }
}

async function run(): Promise<void> {
  console.log('=== CLNCH Stage 0 Security, Auth, SSRF & Persistence Verification ===\n');

  const serverMod = await import('../server.ts');
  const { app, setSupabaseClientForTesting, resetRateLimitersForTesting } = serverMod;

  const localFetch = globalThis.fetch.bind(globalThis);
  const originalComposioKey = process.env.COMPOSIO_API_KEY;
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clnch-stage0-'));

  try {
    const mockAuthClient = createMockAuthSupabaseClient() as any;
    setSupabaseClientForTesting(mockAuthClient);
    resetRateLimitersForTesting();

    // -------------------------------------------------------------------------
    // GROUP A: Protected Endpoints — Authenticated vs Unauthenticated
    // -------------------------------------------------------------------------
    const protectedEndpoints: Array<{ method: 'GET' | 'POST'; path: string; validBody?: unknown }> = [
      { method: 'POST', path: '/api/agent/inquiry', validBody: {} },
      { method: 'POST', path: '/api/extract/check-url', validBody: {} },
      { method: 'POST', path: '/api/extract/retrieve', validBody: {} },
      { method: 'POST', path: '/api/extract/analyze', validBody: {} },
      { method: 'POST', path: '/api/extract', validBody: {} },
      { method: 'POST', path: '/api/chat', validBody: {} },
      { method: 'POST', path: '/api/assess', validBody: {} },
      { method: 'POST', path: '/api/prepare-action', validBody: {} },
      { method: 'POST', path: '/api/profile/parse-cv', validBody: {} },
      { method: 'POST', path: '/api/intelligence', validBody: {} },
      { method: 'POST', path: '/api/web/retrieve', validBody: {} },
      { method: 'POST', path: '/api/web/alexandria/discover', validBody: {} },
      { method: 'GET', path: '/api/composio/status' },
      { method: 'POST', path: '/api/composio/connect', validBody: {} },
      { method: 'POST', path: '/api/composio/execute', validBody: {} },
      { method: 'POST', path: '/api/composio/disconnect', validBody: {} },
      { method: 'POST', path: '/api/ai/providers/verify', validBody: { provider: 'openai', apiKey: 'short' } },
      { method: 'GET', path: '/api/usage/me' },
      { method: 'POST', path: '/api/usage/feedback', validBody: {} },
      { method: 'GET', path: '/api/connectors/custom' },
      { method: 'GET', path: '/api/admin/usage/overview' },
    ];

    for (const ep of protectedEndpoints) {
      const noAuthRes = await localFetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: ep.method === 'POST' ? { 'Content-Type': 'application/json' } : undefined,
        body: ep.method === 'POST' ? JSON.stringify(ep.validBody ?? {}) : undefined,
      });
      assert(
        noAuthRes.status === 401,
        `Unauthenticated (missing header) -> 401 on ${ep.method} ${ep.path}`,
        `got ${noAuthRes.status}`
      );

      const placeholderRes = await localFetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: {
          Authorization: 'Bearer placeholder-anon-key',
          ...(ep.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        body: ep.method === 'POST' ? JSON.stringify(ep.validBody ?? {}) : undefined,
      });
      assert(
        placeholderRes.status === 401,
        `Unauthenticated (placeholder token) -> 401 on ${ep.method} ${ep.path}`,
        `got ${placeholderRes.status}`
      );

      const invalidJwtRes = await localFetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: {
          Authorization: 'Bearer expired-or-forged-jwt',
          ...(ep.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        body: ep.method === 'POST' ? JSON.stringify(ep.validBody ?? {}) : undefined,
      });
      assert(
        invalidJwtRes.status === 401,
        `Unauthenticated (invalid JWT) -> 401 on ${ep.method} ${ep.path}`,
        `got ${invalidJwtRes.status}`
      );
    }

    // Fail-closed 503 AUTH_UNCONFIGURED when bearer token supplied without Supabase client
    setSupabaseClientForTesting(null);
    const unconfiguredRes = await localFetch(`${baseUrl}/api/agent/inquiry`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token_user_alpha',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ inquiry: 'hello' }),
    });
    const unconfiguredJson = (await unconfiguredRes.json()) as { code?: string };
    assert(
      unconfiguredRes.status === 503 && unconfiguredJson.code === 'AUTH_UNCONFIGURED',
      'Bearer token when Supabase auth unconfigured -> 503 AUTH_UNCONFIGURED',
      `status=${unconfiguredRes.status}, code=${unconfiguredJson.code}`
    );

    // Authenticated requests reach handler logic (never 401 / never anonymous)
    setSupabaseClientForTesting(mockAuthClient);
    for (const ep of protectedEndpoints.filter((e) => !e.path.startsWith('/api/admin/'))) {
      const authRes = await localFetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: {
          Authorization: 'Bearer token_user_alpha',
          ...(ep.method === 'POST' ? { 'Content-Type': 'application/json' } : {}),
        },
        body: ep.method === 'POST' ? JSON.stringify(ep.validBody ?? {}) : undefined,
      });
      assert(
        authRes.status !== 401 && authRes.status !== 403,
        `Authenticated user passes auth guard on ${ep.method} ${ep.path}`,
        `status=${authRes.status}`
      );
    }

    // Admin isolation check
    const nonAdminRes = await localFetch(`${baseUrl}/api/admin/usage/overview`, {
      headers: { Authorization: 'Bearer token_user_alpha' },
    });
    assert(
      nonAdminRes.status === 403,
      'Non-admin authenticated user rejected with 403 on /api/admin/usage/overview',
      `got ${nonAdminRes.status}`
    );

    const adminRes = await localFetch(`${baseUrl}/api/admin/usage/overview`, {
      headers: { Authorization: 'Bearer token_admin_op' },
    });
    assert(
      adminRes.status !== 401 && adminRes.status !== 403,
      'Admin operator passes auth & role guard on /api/admin/usage/overview',
      `got ${adminRes.status}`
    );

    // Composio cross-user disconnect IDOR check
    delete process.env.COMPOSIO_API_KEY;
    setRuntimeComposioKey('composio-stage0-test-key');
    const composioDeletes: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.startsWith(baseUrl)) {
        return localFetch(input, init);
      }
      if (url.startsWith('https://backend.composio.dev/api/v3/connected_accounts') && (!init?.method || init.method === 'GET')) {
        const parsed = new URL(url);
        const requestedUsers = parsed.searchParams.get('user_ids');
        if (requestedUsers === '11111111-1111-4111-8111-111111111111') {
          return makeJsonResponse({
            items: [{ id: 'conn_alpha_owned', toolkit: { slug: 'gmail' }, status: 'ACTIVE' }],
          });
        }
        return makeJsonResponse({ items: [] });
      }
      if (url.startsWith('https://backend.composio.dev/api/v3/connected_accounts/') && init?.method === 'DELETE') {
        composioDeletes.push(url);
        return makeJsonResponse({ success: true });
      }
      return makeJsonResponse({ error: 'Unexpected external fetch in test' }, 500);
    }) as typeof fetch;

    const foreignDisconnectRes = await localFetch(`${baseUrl}/api/composio/disconnect`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token_user_alpha',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ connectionId: 'conn_beta_foreign' }),
    });
    assert(
      foreignDisconnectRes.status === 404 && composioDeletes.length === 0,
      'Composio disconnect blocks cross-user IDOR (404 & zero DELETE sent upstream)',
      `status=${foreignDisconnectRes.status}, deletes=${composioDeletes.length}`
    );

    const ownDisconnectRes = await localFetch(`${baseUrl}/api/composio/disconnect`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token_user_alpha',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ connectionId: 'conn_alpha_owned' }),
    });
    const ownDisconnectJson = (await ownDisconnectRes.json()) as { success?: boolean };
    assert(
      ownDisconnectRes.status === 200 && ownDisconnectJson.success === true && composioDeletes.length === 1,
      'Composio disconnect allows disconnecting user-owned connectionId',
      `status=${ownDisconnectRes.status}, deletes=${composioDeletes.length}`
    );

    globalThis.fetch = localFetch;

    // -------------------------------------------------------------------------
    // GROUP B: Public Endpoints & Rate Limiting
    // -------------------------------------------------------------------------
    resetRateLimitersForTesting();
    const healthRes = await localFetch(`${baseUrl}/api/health`);
    const appsRes = await localFetch(`${baseUrl}/api/composio/apps`);
    const adminAccessUnauthRes = await localFetch(`${baseUrl}/api/admin/access`);
    const adminAccessAuthRes = await localFetch(`${baseUrl}/api/admin/access`, {
      headers: { Authorization: 'Bearer token_admin_op' },
    });
    const adminAccessJson = (await adminAccessAuthRes.json()) as { authenticated?: boolean; isAdmin?: boolean };
    const orgLogoBadDomainRes = await localFetch(`${baseUrl}/api/org-logo?domain=127.0.0.1`);

    assert(healthRes.status === 200, 'Public /api/health accessible without auth');
    assert(appsRes.status === 200, 'Public /api/composio/apps accessible without auth');
    assert(adminAccessUnauthRes.status === 200, 'Public /api/admin/access returns safely without auth');
    assert(
      adminAccessJson.authenticated === true && adminAccessJson.isAdmin === true,
      '/api/admin/access validates admin JWT accurately'
    );
    assert(
      orgLogoBadDomainRes.status === 400,
      '/api/org-logo rejects IP literal / SSRF domain parameter with 400'
    );

    let got429OnOrgLogo = false;
    for (let i = 0; i < 47; i += 1) {
      const r = await localFetch(`${baseUrl}/api/org-logo`);
      if (r.status === 429) {
        got429OnOrgLogo = true;
        break;
      }
    }
    assert(got429OnOrgLogo, 'Public /api/org-logo enforces sliding-window 429 rate limit');

    let got429OnVerify = false;
    for (let i = 0; i < 17; i += 1) {
      const r = await localFetch(`${baseUrl}/api/ai/providers/verify`, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer token_user_alpha',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ provider: 'openai', apiKey: 'short' }),
      });
      if (r.status === 429) {
        got429OnVerify = true;
        break;
      }
    }
    assert(got429OnVerify, 'Authenticated /api/ai/providers/verify enforces 429 rate limit');
    resetRateLimitersForTesting();

    // -------------------------------------------------------------------------
    // GROUP C: SSRF, Fail-Closed DNS & Redirect Chain Validation
    // -------------------------------------------------------------------------
    const blockedUrls = [
      'http://localhost:3000/secret',
      'http://127.0.0.1:8080/admin',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.0.1/internal',
      'http://172.16.0.1/internal',
      'http://192.168.1.1/router',
      'http://[::1]/loopback',
      'http://[::ffff:127.0.0.1]/mapped',
      'http://2130706433/',
      'http://0x7f000001/',
      'file:///etc/passwd',
      'https://user:pass@example.com/private',
      'http://redis:6379/',
    ];
    assert(
      blockedUrls.every((u) => !validateTargetUrl(u).valid),
      'validateTargetUrl blocks all localhost/metadata/RFC1918/IPv6-mapped/hex/scheme/non-FQDN SSRF URLs'
    );

    const dnsErrCheck = await verifyPublicDnsResolution('nxdomain.example.org', {
      lookupFn: (async () => {
        throw Object.assign(new Error('ENOTFOUND'), { code: 'ENOTFOUND' });
      }) as any,
    });
    assert(!dnsErrCheck.safe, 'verifyPublicDnsResolution fails closed by default on DNS lookup error');

    const dnsEmptyCheck = await verifyPublicDnsResolution('empty.example.org', {
      lookupFn: (async () => []) as any,
    });
    assert(!dnsEmptyCheck.safe, 'verifyPublicDnsResolution fails closed by default when DNS returns zero records');

    const dnsPrivateCheck = await verifyPublicDnsResolution('rebind.example.org', {
      lookupFn: (async () => [{ address: '10.0.0.5', family: 4 }]) as any,
    });
    assert(!dnsPrivateCheck.safe, 'verifyPublicDnsResolution blocks host resolving to RFC1918 IP');

    const dnsPublicCheck = await verifyPublicDnsResolution('public.example.org', {
      lookupFn: (async () => [{ address: '93.184.216.34', family: 4 }]) as any,
    });
    assert(dnsPublicCheck.safe, 'verifyPublicDnsResolution allows host resolving to public IP');

    assert(
      !validatePublicHostname('127.0.0.1').valid &&
        !validatePublicHostname('localhost').valid &&
        !validatePublicHostname('stanford.edu:8080').valid &&
        validatePublicHostname('stanford.edu').valid,
      'validatePublicHostname allows clean FQDNs and rejects IPs/ports/localhost'
    );

    const publicDnsLookup = (async (host: string) => {
      if (host === 'rebind.example.org') return [{ address: '10.0.0.8', family: 4 }];
      if (host === 'nx.example.org') throw new Error('ENOTFOUND');
      return [{ address: '93.184.216.34', family: 4 }];
    }) as any;

    const expectSafeFetchBlocked = async (startUrl: string, mockFetch: typeof fetch, label: string) => {
      try {
        await safePublicFetch(startUrl, { fetchFn: mockFetch, lookupFn: publicDnsLookup, maxRedirects: 5 });
        assert(false, label, 'Expected SafeFetchError but fetch succeeded');
      } catch (err) {
        assert(err instanceof SafeFetchError, label, err instanceof Error ? err.message : String(err));
      }
    };

    await expectSafeFetchBlocked(
      'https://public.example.org/start',
      (async () =>
        new Response(null, { status: 302, headers: { Location: 'http://127.0.0.1:8080/admin' } })) as typeof fetch,
      'safePublicFetch blocks 302 redirect to loopback 127.0.0.1'
    );

    await expectSafeFetchBlocked(
      'https://public.example.org/start',
      (async () =>
        new Response(null, {
          status: 302,
          headers: { Location: 'http://169.254.169.254/latest/meta-data/' },
        })) as typeof fetch,
      'safePublicFetch blocks 302 redirect to cloud metadata 169.254.169.254'
    );

    await expectSafeFetchBlocked(
      'https://public.example.org/start',
      (async () =>
        new Response(null, { status: 301, headers: { Location: 'https://rebind.example.org/internal' } })) as typeof fetch,
      'safePublicFetch blocks 301 redirect to DNS-rebinding private IP target'
    );

    await expectSafeFetchBlocked(
      'https://public.example.org/start',
      (async () =>
        new Response(null, { status: 302, headers: { Location: 'https://nx.example.org/hop' } })) as typeof fetch,
      'safePublicFetch fails closed on redirect hop with DNS failure'
    );

    let loopCounter = 0;
    await expectSafeFetchBlocked(
      'https://loop.example.org/0',
      (async () => {
        loopCounter += 1;
        return new Response(null, { status: 302, headers: { Location: `https://loop.example.org/${loopCounter}` } });
      }) as typeof fetch,
      'safePublicFetch aborts excessive redirect loops (>5 hops)'
    );

    const observedHopHeaders: Array<{ url: string; auth: string | null; cookie: string | null; apiKey: string | null }> = [];
    const safeCrossOriginResult = await safePublicFetch('https://a.example.org/start', {
      headers: {
        Authorization: 'Bearer top-secret',
        Cookie: 'session=abc',
        'x-api-key': 'secret-key',
      },
      lookupFn: publicDnsLookup,
      fetchFn: (async (input, init) => {
        const u = String(input);
        const h = new Headers(init?.headers);
        observedHopHeaders.push({
          url: u,
          auth: h.get('authorization'),
          cookie: h.get('cookie'),
          apiKey: h.get('x-api-key'),
        });
        if (u.startsWith('https://a.example.org/')) {
          return new Response(null, { status: 302, headers: { Location: 'https://b.example.org/final' } });
        }
        return new Response('<html><title>Final Page</title></html>', { status: 200 });
      }) as typeof fetch,
    });
    assert(
      safeCrossOriginResult.finalUrl === 'https://b.example.org/final' &&
        safeCrossOriginResult.redirectCount === 1 &&
        observedHopHeaders[0]?.auth === 'Bearer top-secret' &&
        observedHopHeaders[1]?.auth === null &&
        observedHopHeaders[1]?.cookie === null &&
        observedHopHeaders[1]?.apiKey === null,
      'safePublicFetch permits valid public redirects while stripping sensitive headers cross-origin'
    );

    // End-to-end /api/extract/check-url blocking redirect to cloud metadata
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (u.startsWith(baseUrl)) return localFetch(input, init);
      if (u.startsWith('https://93.184.216.34/')) {
        return new Response(null, {
          status: 302,
          headers: { Location: 'http://169.254.169.254/latest/meta-data/' },
        });
      }
      return new Response('unexpected', { status: 500 });
    }) as typeof fetch;

    const e2eRedirectRes = await localFetch(`${baseUrl}/api/extract/check-url`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer token_user_alpha',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ url: 'https://93.184.216.34/redirect-trap' }),
    });
    const e2eRedirectJson = (await e2eRedirectRes.json()) as { code?: string };
    assert(
      e2eRedirectRes.status === 400 && e2eRedirectJson.code === 'SSRF_BLOCKED',
      'End-to-end POST /api/extract/check-url blocks redirect to 169.254.169.254 with HTTP 400 SSRF_BLOCKED',
      `status=${e2eRedirectRes.status}, code=${e2eRedirectJson.code}`
    );
    globalThis.fetch = localFetch;

    // -------------------------------------------------------------------------
    // GROUP D: Usage Ledger Production Fail-Fast (PGRST205 & 42501 RLS)
    // -------------------------------------------------------------------------
    const sampleUsageInput = {
      requestId: 'req_stage0_1',
      userId: 'user_alpha',
      accountId: 'acct_alpha',
      sessionId: 'sess_stage0',
      feature: 'web_retrieval' as const,
      provider: 'firecrawl' as const,
      providerCapability: 'scrape',
      requestTimestamp: new Date().toISOString(),
      status: 'success' as const,
      latencyMs: 120,
      nativeUsageUnits: { credits: 1, confirmedCredits: 1 },
    };

    const prodPgrstStore = new UsageLedgerStore({
      supabaseClient: createMockUsageSupabaseClient('pgrst205') as any,
      enforceProdDatabase: true,
      allowLocalFileFallback: false,
      storeFilePath: path.join(tmpDir, 'unused-prod.json'),
    });

    await expectUsageUnavailable(
      () => prodPgrstStore.recordUsageEvent(sampleUsageInput),
      'UsageLedgerStore (prod) throws UsageStoreUnavailableError on PGRST205 schema cache error during recordUsageEvent'
    );
    assert(
      prodPgrstStore.getPersistenceBackend() === 'unconfigured_prod_error',
      'UsageLedgerStore (prod) reports unconfigured_prod_error when PGRST205 schema missing flag is set'
    );
    await expectUsageUnavailable(
      () => prodPgrstStore.getOverviewAnalytics({ preset: '30d' }),
      'UsageLedgerStore (prod) throws UsageStoreUnavailableError on PGRST205 during getOverviewAnalytics'
    );
    await expectUsageUnavailable(
      () =>
        prodPgrstStore.upsertPricingConfig({
          provider: 'firecrawl',
          capabilityOrModel: 'scrape',
          unitType: 'per_credit',
          unitPriceUsd: 0.01,
        }),
      'UsageLedgerStore (prod) throws UsageStoreUnavailableError on PGRST205 during upsertPricingConfig'
    );
    await expectUsageUnavailable(
      () =>
        prodPgrstStore.upsertAlertRule({
          id: 'rule_1',
          ruleType: 'monthly_spend_threshold',
          name: 'Test',
          enabled: true,
          thresholdValue: 100,
          windowHours: 24,
          cooldownMinutes: 60,
          updatedAt: new Date().toISOString(),
        }),
      'UsageLedgerStore (prod) throws UsageStoreUnavailableError on PGRST205 during upsertAlertRule'
    );
    await expectUsageUnavailable(
      () => prodPgrstStore.acknowledgeAlert('alert_1', 'admin'),
      'UsageLedgerStore (prod) throws UsageStoreUnavailableError on PGRST205 during acknowledgeAlert'
    );
    await expectUsageUnavailable(
      () =>
        prodPgrstStore.reconcileProviderBilling({
          provider: 'firecrawl',
          periodStart: '2026-12-01',
          periodEnd: '2026-12-16',
          providerConfirmedBilledUsd: 5,
        }),
      'UsageLedgerStore (prod) throws UsageStoreUnavailableError on PGRST205 during reconcileProviderBilling'
    );

    const prodRlsStore = new UsageLedgerStore({
      supabaseClient: createMockUsageSupabaseClient('rls42501') as any,
      enforceProdDatabase: true,
      allowLocalFileFallback: false,
      storeFilePath: path.join(tmpDir, 'unused-rls.json'),
    });
    await expectUsageUnavailable(
      () => prodRlsStore.recordUsageEvent(sampleUsageInput),
      'UsageLedgerStore (prod) throws UsageStoreUnavailableError on RLS 42501 failure without silent swallow'
    );

    const prodHealthyStore = new UsageLedgerStore({
      supabaseClient: createMockUsageSupabaseClient('healthy') as any,
      enforceProdDatabase: true,
      allowLocalFileFallback: false,
    });
    const healthyWrite = await prodHealthyStore.recordUsageEvent(sampleUsageInput);
    assert(
      healthyWrite.summary.persistenceBackend === 'supabase',
      'UsageLedgerStore persists to supabase cleanly when schema is present'
    );

    const devLedgerPath = path.join(tmpDir, 'dev-ledger.json');
    const devFallbackStore = new UsageLedgerStore({
      supabaseClient: createMockUsageSupabaseClient('pgrst205') as any,
      enforceProdDatabase: false,
      storeFilePath: devLedgerPath,
    });
    const devWrite = await devFallbackStore.recordUsageEvent(sampleUsageInput);
    assert(
      devWrite.summary.persistenceBackend === 'local_dev_file' && fs.existsSync(devLedgerPath),
      'UsageLedgerStore preserves local_dev_file persistence in non-production development'
    );

    // -------------------------------------------------------------------------
    // GROUP E: Migration Integrity, Anonymous Fallback Removal & Extension Ownership
    // -------------------------------------------------------------------------
    const mig014 = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/20261216000000_014_stage0_signup_trigger_and_usage_repair.sql'),
      'utf-8'
    );
    const mig015 = fs.readFileSync(
      path.join(process.cwd(), 'supabase/migrations/20261216010000_015_stage0_rls_and_ownership_hardening.sql'),
      'utf-8'
    );
    const extBg = fs.readFileSync(path.join(process.cwd(), 'extension/background.js'), 'utf-8');
    const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf-8');

    assert(
      mig014.includes('INSERT INTO public.user_profiles') &&
        mig014.includes('user_id,') &&
        mig014.includes('VALUES (\n    NEW.id,') &&
        mig014.includes('ON CONFLICT (user_id) DO NOTHING') &&
        mig014.includes("SET search_path = ''") &&
        mig014.includes('REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated') &&
        !mig014.includes('INSERT INTO public.user_profiles (\n    id,\n    email') &&
        mig014.includes('CREATE TABLE IF NOT EXISTS public.usage_events') &&
        mig014.includes("NOTIFY pgrst, 'reload schema'"),
      'Migration 014 fixes handle_new_user() with NEW.id -> user_id, repairs usage_events, and reloads PostgREST schema'
    );

    assert(
      mig015.includes('DROP POLICY IF EXISTS "anon_insert_voice_profiles"') &&
        mig015.includes('DROP POLICY IF EXISTS "anon_select_sessions"') &&
        mig015.includes('DROP POLICY IF EXISTS "anon_insert_answers"') &&
        mig015.includes('ALTER COLUMN user_id SET DEFAULT auth.uid()') &&
        mig015.includes('FROM public.application_sessions s') &&
        !/\bDELETE\s+FROM\s+public\./i.test(mig015),
      'Migration 015 drops anon RLS policies, sets DEFAULT auth.uid(), enforces session ownership, and preserves legacy rows'
    );

    assert(
      extBg.includes('supabase.auth.getUser()') &&
        extBg.includes(".eq('user_id', authenticatedUser.id)") &&
        extBg.includes('liveContext.sessionOwnerId === authenticatedUserId') &&
        extBg.includes('headers.Authorization = `Bearer ${storedSession.access_token}`') &&
        extBg.includes('user_id: authenticatedUserId'),
      'Chrome extension verifies auth user, scopes DB reads/writes to user_id, and attaches Bearer token to refine'
    );

    assert(
      !/auth\.userId\s*\|\|\s*['"]anonymous['"]/.test(serverSrc) &&
        !/accountId\s*\|\|\s*['"]anonymous['"]/.test(serverSrc),
      'server.ts contains zero silent fallback to "anonymous" userId or accountId'
    );

    console.log(`\n=== Stage 0 Verification Summary: ${passed} passed, ${failed} failed ===`);
    if (failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    globalThis.fetch = localFetch;
    setSupabaseClientForTesting(undefined);
    resetRateLimitersForTesting();
    setRuntimeComposioKey('');
    if (originalComposioKey !== undefined) {
      process.env.COMPOSIO_API_KEY = originalComposioKey;
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('Stage 0 verification harness crashed:', err);
  process.exit(1);
});
