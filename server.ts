// Load environment variables from .env only in non-serverless runtimes
import dotenv from 'dotenv';
if (!process.env.VERCEL && !process.env.AWS_LAMBDA_FUNCTION_NAME) {
  dotenv.config();
}

// Ensure quiet logging level for external SDKs
if (!process.env.COMPOSIO_LOGGING_LEVEL) {
  process.env.COMPOSIO_LOGGING_LEVEL = 'error';
}

import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import path from 'path';
import {
  getPrivilegedSupabaseClient,
  hasServerServiceRoleSupabase,
  createUserScopedSupabaseClient,
} from './server/agent/supabase-client.ts';
import {
  scrapeUrl,
  routeWebIntelligence,
  discoverAlexandriaTools,
  getWebHealthSnapshotAsync,
  WebRetrievalErrorWithCode,
} from './server/web-intelligence.ts';
import {
  validateTargetUrl,
  verifyPublicDnsResolution,
  assertReadOnlyBrowserGoal,
  redactSecrets,
  SafeFetchError,
  safePublicFetch,
  validatePublicHostname,
} from './server/web/security.ts';
import {
  extractOpportunityFromContent,
  chatWithOpportunityCoach,
  assessOpportunityEligibility,
  prepareActionFromIntent,
  parseResumeCv,
  isGeminiAvailable,
} from './server/ai-service.ts';
import type { UserProfileContext, VoiceProfileContext } from './server/context-builder.ts';
import { emitPostHogLog, shutdownPostHogLogs } from './server/posthog-logs.ts';
import { ClnchAgent } from './server/agent/agent.ts';
import { ToolRegistry } from './server/agent/registry.ts';
import { registerAllClnchTools } from './server/agent/tools/index.ts';
import {
  buildContextualSuggestions,
  evaluateCapabilityStatus,
} from './server/agent/contextual-suggestions.ts';
import {
  getComposioStatus,
  getComposioApiKey,
  initiateAppConnection,
  executeComposioAction,
  disconnectConnectedAccount,
  setRuntimeComposioKey,
  createComposioAgentTools,
  type ComposioStatusResult,
} from './server/integrations/composio.ts';
import {
  getCustomConnectors,
  saveCustomConnector,
  deleteCustomConnector,
  testCustomConnectorEndpoint,
  CustomConnectorStoreError,
  type CustomConnectorType,
  type CustomConnectorAuthMethod,
} from './server/integrations/customConnectors.ts';
import {
  sharedUsageLedgerStore,
  UsageStoreUnavailableError,
  posthogTelemetry,
  resolveAccountId,
  isAuthorizedAdmin,
  type TimeRangePreset,
  type UsageAnalyticsFilter,
  type UsageBillingStatus,
  type CostAlertRuleType,
} from './server/usage/index.ts';
import {
  handleEvaluateOpportunity,
  handleSaveOpportunityEvaluation,
} from './server/evaluation/http.ts';
import {
  handleConfirmExtractedOpportunity,
  handleExtractOpportunity,
} from './server/extraction/http.ts';
import { handleFormDraft } from './server/forms/http.ts';
import {
  handleConfirmMemory,
  handleDeleteItem,
  handleDeleteMemoryRecord,
  handleGetMemorySettings,
  handlePatchMemorySettings,
  handlePurgeMemory,
  handleSearchMemory,
} from './server/memory/http.ts';
import { isMemoryLayerConfigured, recallConfirmedContext, rememberConfirmedAction } from './server/memory/index.ts';
import { isGatewayEnabled, resolveTaskRoute } from './server/llm/index.ts';
import {
  handleGenerateApplication,
  handleGetApplication,
  handleListApplications,
  handleReviewApplication,
} from './server/applications/http.ts';
import {
  extractIncomingWhatsAppMessages,
  extractOpportunityImageProvenance,
  getWhatsAppConfigStatus,
  normalizePhoneE164,
  processIncomingWhatsAppMessage,
  sendMetaWhatsAppMessage,
  verifyMetaWebhookSignature,
} from './server/whatsapp/memoryHandler.ts';
import { extractSourceDomain, sanitizeSafeHttpUrl } from './shared/opportunityMemory.ts';
import { fetchActiveCaptureContext, fetchConfirmedUserMemories } from './server/workspace/user-memory.ts';

const PORT = 3000;
const app = express();

// Normalize pre-parsed req.body on Vercel serverless Node runtime before express.json() runs
app.use((req: Request, _res: Response, next: NextFunction) => {
  const reqWithBody = req as Request & { _body?: boolean; readableEnded?: boolean };
  const bodyDesc = Object.getOwnPropertyDescriptor(req, 'body');
  if (bodyDesc && typeof bodyDesc.get === 'function' && !bodyDesc.set) {
    const preParsed = req.body;
    if (bodyDesc.configurable) {
      Object.defineProperty(req, 'body', {
        value: preParsed,
        writable: true,
        enumerable: true,
        configurable: true,
      });
    }
  }
  if (req.body !== undefined && reqWithBody.readableEnded) {
    reqWithBody._body = true;
  }
  next();
});

app.use(
  express.json({
    limit: '16mb',
    verify: (req, _res, buf) => {
      (req as Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
    },
  })
);

function isAllowedDesktopOrigin(origin: string): boolean {
  const extra = (process.env.CLNCH_DESKTOP_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  const allowed = new Set([
    'http://localhost:1420',
    'http://127.0.0.1:1420',
    'https://tauri.localhost',
    'tauri://localhost',
    ...extra,
  ]);
  return allowed.has(origin);
}

app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin : '';
  if (origin && isAllowedDesktopOrigin(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Session-Id');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Initialize CLNCH Agent Orchestrator with verified tool registry
const agentRegistry = new ToolRegistry();
registerAllClnchTools(agentRegistry);

// Register Composio & MCP tools into Agent ToolRegistry
const composioTools = createComposioAgentTools();
for (const tool of composioTools) {
  agentRegistry.register(tool);
}

const clnchAgent = new ClnchAgent({ registry: agentRegistry });

// Supabase setup for server-side profile enrichment (strict separation of privileged vs user-scoped clients)
type ServerSupabaseClient = ReturnType<typeof getPrivilegedSupabaseClient>;
let supabaseClientOverrideForTesting: ServerSupabaseClient | undefined;
let nodeEnvOverrideForTesting: string | undefined;

export function setSupabaseClientForTesting(client?: ServerSupabaseClient): void {
  supabaseClientOverrideForTesting = client;
}

export function setNodeEnvForTesting(env?: string): void {
  nodeEnvOverrideForTesting = env;
}

function isProductionDeployment(): boolean {
  const activeEnv = nodeEnvOverrideForTesting !== undefined ? nodeEnvOverrideForTesting : process.env.NODE_ENV;
  return activeEnv === 'production';
}

function hasAnyUserScopedSupabaseConfig(): boolean {
  const url = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
  const anonKey = (process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '').trim();
  return Boolean(url && anonKey);
}

interface ResolvedAuthContext {
  userId?: string;
  accountId?: string;
  email?: string;
  isAdmin: boolean;
  authFailureReason?: 'supabase_unconfigured' | 'missing_token' | 'invalid_or_expired_token';
  userProfile?: UserProfileContext;
  voiceProfile?: VoiceProfileContext;
}

async function resolveUserProfile(authHeader?: string): Promise<ResolvedAuthContext> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { isAdmin: false, authFailureReason: 'missing_token' };
  }

  const token = authHeader.replace('Bearer ', '').trim();
  if (!token || token === 'placeholder-anon-key') {
    return { isAdmin: false, authFailureReason: 'missing_token' };
  }

  let activeSupabase: ServerSupabaseClient = null;
  if (supabaseClientOverrideForTesting !== undefined) {
    activeSupabase = supabaseClientOverrideForTesting;
  } else if (hasServerServiceRoleSupabase()) {
    activeSupabase = getPrivilegedSupabaseClient();
  } else if (!isProductionDeployment()) {
    // Non-production local development only: verify caller JWT with a strictly user-scoped RLS client.
    activeSupabase = createUserScopedSupabaseClient(token);
  }

  if (!activeSupabase) {
    return { isAdmin: false, authFailureReason: 'supabase_unconfigured' };
  }

  try {
    const { data: userData, error: userError } = await activeSupabase.auth.getUser(token);
    if (userError || !userData?.user?.id) {
      if (userError) {
        console.warn('[CLNCH Server] Auth token verification rejected:', redactSecrets(userError.message));
      }
      return { isAdmin: false, authFailureReason: 'invalid_or_expired_token' };
    }

    const userId = userData.user.id;
    const accountId = resolveAccountId(userData.user) || userId;
    const email = typeof userData.user.email === 'string' ? userData.user.email : undefined;
    const isAdmin = isAuthorizedAdmin(userData.user);

    const [{ data: profile }, { data: voice }] = await Promise.all([
      activeSupabase
        .from('user_profiles')
        .select('full_name, preferred_name, background, role_type, goals, opportunity_types')
        .eq('user_id', userId)
        .maybeSingle(),
      activeSupabase
        .from('voice_profiles')
        .select('tone_schema')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);

    const userProfile: UserProfileContext | undefined = profile
      ? {
          fullName: profile.full_name || undefined,
          preferredName: profile.preferred_name || undefined,
          background: profile.background || undefined,
          roleType: profile.role_type || undefined,
          goals: profile.goals || undefined,
          opportunityTypes: profile.opportunity_types || undefined,
        }
      : undefined;

    const voiceProfile: VoiceProfileContext | undefined = voice?.tone_schema
      ? { toneSchema: voice.tone_schema }
      : undefined;

    posthogTelemetry.identifyUser({
      userId,
      accountId,
      roleType: userProfile?.roleType,
    });

    return { userId, accountId, email, isAdmin, userProfile, voiceProfile };
  } catch (err) {
    console.warn('[CLNCH Server] Profile resolution error:', redactSecrets(err instanceof Error ? err.message : String(err)));
    return { isAdmin: false, authFailureReason: 'invalid_or_expired_token' };
  }
}

async function requireAuthenticatedUser(
  req: Request,
  res: Response
): Promise<ResolvedAuthContext | null> {
  const auth = await resolveUserProfile(req.headers.authorization);
  if (auth.userId) {
    return auth;
  }
  if (auth.authFailureReason === 'supabase_unconfigured') {
    res.status(503).json({
      error: 'Authentication service is not configured on this deployment.',
      code: 'AUTH_UNCONFIGURED',
    });
    return null;
  }
  res.status(401).json({
    error:
      auth.authFailureReason === 'invalid_or_expired_token'
        ? 'Your session expired or is invalid. Please sign in again.'
        : 'Authentication required.',
    code: 'AUTH_REQUIRED',
  });
  return null;
}

const rateLimitStores = new Map<string, Map<string, number[]>>();

export function resetRateLimitersForTesting(): void {
  for (const store of rateLimitStores.values()) {
    store.clear();
  }
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

function createRateLimiter(options: { keyPrefix: string; windowMs: number; maxRequests: number }) {
  const hits = new Map<string, number[]>();
  rateLimitStores.set(options.keyPrefix, hits);

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const clientKey = `${options.keyPrefix}:${getClientIp(req)}`;
    const recent = (hits.get(clientKey) || []).filter((ts) => ts > cutoff);

    if (recent.length >= options.maxRequests) {
      const oldest = recent[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: 'Too many requests. Please wait before trying again.',
        code: 'RATE_LIMIT',
      });
      return;
    }

    recent.push(now);
    hits.set(clientKey, recent);

    if (hits.size > 5000) {
      for (const [k, timestamps] of hits.entries()) {
        const filtered = timestamps.filter((ts) => ts > cutoff);
        if (filtered.length === 0) hits.delete(k);
        else hits.set(k, filtered);
      }
    }

    next();
  };
}

const publicHealthLimiter = createRateLimiter({ keyPrefix: 'health', windowMs: 60_000, maxRequests: 120 });
const publicMetadataLimiter = createRateLimiter({ keyPrefix: 'public_meta', windowMs: 60_000, maxRequests: 60 });
const publicGeocodeLimiter = createRateLimiter({ keyPrefix: 'geocode', windowMs: 60_000, maxRequests: 45 });
const publicOrgLogoLimiter = createRateLimiter({ keyPrefix: 'org_logo', windowMs: 60_000, maxRequests: 45 });
const verifyAiKeyLimiter = createRateLimiter({ keyPrefix: 'ai_verify', windowMs: 60_000, maxRequests: 15 });
const opportunityEvaluateLimiter = createRateLimiter({
  keyPrefix: 'opportunity_evaluate',
  windowMs: 60_000,
  maxRequests: 10,
});

function resolveSessionId(req: Request, bodySessionId?: unknown): string {
  const headerSession =
    typeof req.headers['x-session-id'] === 'string' ? req.headers['x-session-id'].trim() : '';
  if (typeof bodySessionId === 'string' && bodySessionId.trim()) {
    return bodySessionId.trim();
  }
  if (headerSession) return headerSession;
  return `http_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function resolveDistinctId(req: Request, userId?: string): string | undefined {
  if (userId && userId !== 'anonymous') return userId;
  const raw = req.headers['x-posthog-distinct-id'];
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  return /^[A-Za-z0-9._:-]{1,128}$/.test(trimmed) ? trimmed : undefined;
}

async function requireAdminOperator(
  req: Request,
  res: Response
): Promise<ResolvedAuthContext | null> {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return null;
  if (!auth.isAdmin) {
    res.status(403).json({ error: 'Forbidden: operator privileges required.' });
    return null;
  }
  return auth;
}

function mapRetrievalHttpStatus(err: unknown): number {
  if (err instanceof UsageStoreUnavailableError) {
    return 503;
  }
  if (err instanceof WebRetrievalErrorWithCode) {
    switch (err.code) {
      case 'INVALID_URL':
      case 'SSRF_BLOCKED':
      case 'INVALID_REQUEST':
      case 'UNTRUSTED_ACTION_BLOCKED':
      case 'CONTRACT_VALIDATION_FAILED':
        return 400;
      case 'QUOTA_EXCEEDED':
        return 402;
      case 'CONFIGURATION_ERROR':
        return 500;
      case 'MISSING_CREDENTIALS':
        return 503;
      case 'RATE_LIMIT':
        return 429;
      case 'TIMEOUT':
        return 504;
      default:
        return 502;
    }
  }
  return 500;
}

function sendPaidEndpointError(
  res: Response,
  err: unknown,
  fallbackCode: string,
  logPrefix: string,
  extra?: Record<string, unknown>
): void {
  const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err));
  console.error(logPrefix, safeMsg);
  if (err instanceof UsageStoreUnavailableError) {
    res.status(503).json({
      ...(extra || {}),
      error: safeMsg,
      code: err.code,
    });
    return;
  }
  if (err instanceof WebRetrievalErrorWithCode) {
    res.status(mapRetrievalHttpStatus(err)).json({
      ...(extra || {}),
      error: safeMsg,
      code: err.code,
    });
    return;
  }
  res.status(500).json({
    ...(extra || {}),
    error: safeMsg,
    code: fallbackCode,
  });
}

// 1. Health check endpoint (public, rate-limited, never exposes secrets or keys)
app.get('/api/health', publicHealthLimiter, async (_req: Request, res: Response): Promise<void> => {
  try {
    const webIntelligence = await getWebHealthSnapshotAsync();
    const privilegedSupabaseConfigured = hasServerServiceRoleSupabase();
    res.json({
      status: 'ok',
      firecrawlConfigured: webIntelligence.providers.firecrawl?.configured ?? false,
      tavilyConfigured: webIntelligence.providers.tavily?.configured ?? false,
      tinyfishConfigured: webIntelligence.providers.tinyfish?.configured ?? false,
      exaConfigured: webIntelligence.providers.exa?.configured ?? false,
      geminiConfigured: isGeminiAvailable(),
      memoryLayer: isMemoryLayerConfigured() ? 'mem0' : 'off',
      aiGatewayEnabled: isGatewayEnabled(),
      evaluationRoute: resolveTaskRoute('evaluation'),
      extractionRoute: resolveTaskRoute('extraction'),
      supabaseConfigured: privilegedSupabaseConfigured || (!isProductionDeployment() && hasAnyUserScopedSupabaseConfig()),
      privilegedSupabaseConfigured,
      posthogConfigured: posthogTelemetry.isConfigured(),
      usagePersistenceBackend: sharedUsageLedgerStore.getPersistenceBackend(),
      posthogHealth: posthogTelemetry.getHealth(),
      webIntelligence,
    });
  } catch (err: unknown) {
    const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err));
    console.error(
      JSON.stringify({
        ts: new Date().toISOString(),
        component: 'clnch-api',
        route: '/api/health',
        message: safeMsg,
      })
    );
    res.status(500).json({
      status: 'error',
      error: 'Health check failed.',
      code: 'HEALTH_CHECK_FAILED',
    });
  }
});

function isXStatusUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    return (host === 'x.com' || host === 'twitter.com') && /\/status\/\d+/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function canonicalizeXStatusUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const match = parsed.pathname.match(/^\/([^/]+)\/status\/(\d+)/i);
    if (match) {
      return `https://x.com/${match[1]}/status/${match[2]}`;
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

function decodeBasicHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : _m;
    });
}

function stripHtmlToPlainText(html: string): string {
  return decodeBasicHtmlEntities(
    html
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_m, href: string, label: string) => {
        const cleanLabel = label.replace(/<[^>]+>/g, '').trim();
        return cleanLabel && cleanLabel !== href ? `${cleanLabel} (${href})` : href;
      })
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function fetchXOEmbedFast(rawUrl: string): Promise<{
  title: string;
  author: string;
  snippet: string;
  markdown: string;
  canonicalUrl: string;
} | null> {
  const canonicalUrl = canonicalizeXStatusUrl(rawUrl);
  try {
    const endpoint = `https://publish.twitter.com/oembed?url=${encodeURIComponent(canonicalUrl)}&omit_script=1`;
    const response = await fetch(endpoint, {
      method: 'GET',
      redirect: 'manual',
      headers: { Accept: 'application/json', 'User-Agent': 'CLNCH/1.0' },
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return null;
    const data = (await response.json().catch(() => null)) as {
      author_name?: string;
      author_url?: string;
      html?: string;
      url?: string;
    } | null;
    if (!data?.html) return null;

    const plainText = stripHtmlToPlainText(data.html);
    const author = (data.author_name || 'X Post').trim();
    const firstLine = plainText.split('\n').find((l) => l.trim().length > 0) || plainText;
    const title = `${author}: ${firstLine.slice(0, 90)}${firstLine.length > 90 ? '…' : ''}`;
    const markdown = [
      `# ${author}`,
      data.author_url ? `Author profile: ${data.author_url}` : '',
      `Source: ${data.url || canonicalUrl}`,
      '',
      plainText,
    ]
      .filter(Boolean)
      .join('\n');

    return {
      title,
      author,
      snippet: plainText.slice(0, 280),
      markdown,
      canonicalUrl: data.url || canonicalUrl,
    };
  } catch {
    return null;
  }
}

function extractMetaTagContent(html: string, key: string): string | undefined {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const patternA = new RegExp(
    `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`,
    'i'
  );
  const patternB = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["'][^>]*>`,
    'i'
  );
  const match = html.match(patternA) || html.match(patternB);
  return match?.[1] ? decodeBasicHtmlEntities(match[1].trim()) : undefined;
}

async function probeWebMetadataFast(normalizedUrl: string): Promise<{
  reachable: boolean;
  blocked?: boolean;
  blockReason?: string;
  blockCode?: 'INVALID_URL' | 'SSRF_BLOCKED';
  finalUrl?: string;
  httpStatus?: number;
  title?: string;
  siteName?: string;
  snippet?: string;
}> {
  try {
    const { response, finalUrl } = await safePublicFetch(normalizedUrl, {
      method: 'GET',
      maxRedirects: 5,
      timeoutMs: 2200,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; CLNCH/1.0)',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
      },
    });

    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      return {
        reachable: response.ok,
        finalUrl,
        httpStatus: response.status,
      };
    }

    const reader = response.body?.getReader();
    let htmlChunk = '';
    if (reader) {
      const decoder = new TextDecoder();
      let bytes = 0;
      while (bytes < 32_768) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        bytes += value.byteLength;
        htmlChunk += decoder.decode(value, { stream: true });
        if (/<\/head>/i.test(htmlChunk)) break;
      }
      await reader.cancel().catch(() => {});
    }

    const titleMatch = htmlChunk.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title =
      extractMetaTagContent(htmlChunk, 'og:title') ||
      extractMetaTagContent(htmlChunk, 'twitter:title') ||
      (titleMatch?.[1] ? decodeBasicHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : undefined);
    const siteName = extractMetaTagContent(htmlChunk, 'og:site_name');
    const snippet =
      extractMetaTagContent(htmlChunk, 'og:description') ||
      extractMetaTagContent(htmlChunk, 'description');

    return {
      reachable: response.ok || response.status < 500,
      finalUrl,
      httpStatus: response.status,
      title: title || undefined,
      siteName: siteName || undefined,
      snippet: snippet || undefined,
    };
  } catch (err: unknown) {
    if (err instanceof SafeFetchError) {
      return {
        reachable: false,
        blocked: true,
        blockReason: err.message,
        blockCode: err.code,
      };
    }
    return { reachable: false };
  }
}

// 2a. Staged Capture Step 1: Fast URL validation, DNS check, and lightweight metadata probe
app.post('/api/extract/check-url', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const { url } = req.body || {};

  if (!url || typeof url !== 'string') {
    res.status(400).json({ error: 'A valid URL string is required.' });
    return;
  }

  const urlCheck = validateTargetUrl(url);
  if (!urlCheck.valid || !urlCheck.normalizedUrl || !urlCheck.parsedUrl) {
    res.status(400).json({ error: urlCheck.error || 'Invalid or disallowed URL.', code: urlCheck.code });
    return;
  }

  const dnsCheck = await verifyPublicDnsResolution(urlCheck.parsedUrl.hostname);
  if (!dnsCheck.safe) {
    res.status(400).json({
      error: dnsCheck.error || 'Target host resolved to a restricted internal IP range.',
      code: 'SSRF_BLOCKED',
    });
    return;
  }

  const hostname = urlCheck.parsedUrl.hostname.replace(/^www\./, '');
  const isX = isXStatusUrl(urlCheck.normalizedUrl);

  if (isX) {
    const oembed = await fetchXOEmbedFast(urlCheck.normalizedUrl);
    res.json({
      valid: true,
      normalizedUrl: urlCheck.normalizedUrl,
      hostname,
      reachable: true,
      sourceType: 'x_post',
      preview: oembed
        ? {
            title: oembed.title,
            author: oembed.author,
            siteName: 'X',
            snippet: oembed.snippet,
          }
        : {
            siteName: 'X',
          },
      prefetchedMarkdown: oembed?.markdown,
      prefetchedMetadata: oembed
        ? {
            title: oembed.title,
            description: oembed.snippet,
            ogSiteName: oembed.author,
          }
        : undefined,
    });
    return;
  }

  const probe = await probeWebMetadataFast(urlCheck.normalizedUrl);
  if (probe.blocked) {
    res.status(400).json({
      error: probe.blockReason || 'Redirect chain targeted a restricted internal IP or disallowed URL.',
      code: probe.blockCode || 'SSRF_BLOCKED',
    });
    return;
  }

  res.json({
    valid: true,
    normalizedUrl: probe.finalUrl || urlCheck.normalizedUrl,
    hostname,
    reachable: probe.reachable,
    httpStatus: probe.httpStatus,
    sourceType: 'webpage',
    preview: {
      title: probe.title,
      siteName: probe.siteName || hostname,
      snippet: probe.snippet,
    },
  });
});

// 2b. Staged Capture Step 2: Retrieve full source content from URL
app.post('/api/extract/retrieve', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const {
    url,
    requiresInteraction,
    requiresJavascript,
    sessionId: bodySessionId,
    prefetchedMarkdown,
    prefetchedMetadata,
  } = req.body || {};

  if (!url || typeof url !== 'string') {
    res.status(400).json({ error: 'A valid URL string is required.' });
    return;
  }

  const urlCheck = validateTargetUrl(url);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    res.status(400).json({ error: urlCheck.error || 'Invalid or disallowed URL.', code: urlCheck.code });
    return;
  }

  try {
    const userId = auth.userId!;
    const accountId = auth.accountId || userId;
    const sessionId = resolveSessionId(req, bodySessionId);
    const isX = isXStatusUrl(urlCheck.normalizedUrl);
    const hasPrefetched = typeof prefetchedMarkdown === 'string' && prefetchedMarkdown.trim().length > 20;

    try {
      const scraped = await scrapeUrl(urlCheck.normalizedUrl, {
        requiresInteraction: Boolean(requiresInteraction),
        requiresJavascript: Boolean(requiresJavascript),
        allowFallback: !(isX && hasPrefetched),
        timeoutMs: isX ? 11_000 : 18_000,
        userId,
        accountId,
        sessionId,
        feature: 'web_retrieval',
      });

      const looksLikeXLoginWall =
        isX &&
        (/javascript is not available|something went wrong, but don.?t fret|log in to x/i.test(
          scraped.markdown
        ) ||
          scraped.markdown.trim().length < 80);

      if (looksLikeXLoginWall && hasPrefetched) {
        res.json({
          url: urlCheck.normalizedUrl,
          markdown: prefetchedMarkdown,
          metadata: prefetchedMetadata || scraped.metadata,
          source: 'x_oembed',
        });
        return;
      }

      res.json({
        url: urlCheck.normalizedUrl,
        markdown: scraped.markdown,
        metadata: scraped.metadata,
        source: scraped.source,
        retrievalMetadata: scraped.retrievalResult
          ? {
              provider: scraped.retrievalResult.provider,
              capability: scraped.retrievalResult.capability,
              status: scraped.retrievalResult.status,
              retrievedAt: scraped.retrievalResult.retrievedAt,
              provenance: scraped.retrievalResult.provenance,
              routing: scraped.retrievalResult.routing,
            }
          : undefined,
      });
      return;
    } catch (scrapeErr: unknown) {
      if (isX && hasPrefetched) {
        res.json({
          url: urlCheck.normalizedUrl,
          markdown: prefetchedMarkdown,
          metadata: prefetchedMetadata || { ogSiteName: 'X' },
          source: 'x_oembed',
        });
        return;
      }
      throw scrapeErr;
    }
  } catch (err: unknown) {
    sendPaidEndpointError(res, err, 'EXTRACTION_FAILED', '[CLNCH Pipeline] Source retrieval failed:');
  }
});

// 2c. Staged Capture Step 3: Analyze retrieved source content into structured insight
app.post('/api/extract/analyze', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const { url, markdown, metadata, contextHints, sessionId: bodySessionId, retrievalMetadata } = req.body || {};

  if (!url || typeof url !== 'string') {
    res.status(400).json({ error: 'A valid URL string is required.' });
    return;
  }
  if (!markdown || typeof markdown !== 'string') {
    res.status(400).json({ error: 'Retrieved source content is required for analysis.' });
    return;
  }

  const urlCheck = validateTargetUrl(url);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    res.status(400).json({ error: urlCheck.error || 'Invalid or disallowed URL.', code: urlCheck.code });
    return;
  }

  try {
    const userId = auth.userId!;
    const accountId = auth.accountId || userId;
    const sessionId = resolveSessionId(req, bodySessionId);
    const distinctId = resolveDistinctId(req, userId);

    const structured = await extractOpportunityFromContent(
      urlCheck.normalizedUrl,
      markdown,
      metadata && typeof metadata === 'object' ? metadata : {},
      contextHints,
      {
        userId,
        accountId,
        sessionId,
        distinctId,
        feature: 'ai_extraction',
      }
    );

    const metaObj = metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>) : {};
    const imageProvenance = extractOpportunityImageProvenance(metaObj);
    const sourceDomain = extractSourceDomain(urlCheck.normalizedUrl);

    res.json({
      ...structured,
      source_domain: sourceDomain || undefined,
      source_title: imageProvenance.sourceTitle || structured.title,
      image_url: imageProvenance.imageUrl,
      image_origin: imageProvenance.imageOrigin,
      verification_status: 'details_extracted',
      evidence_refs: [
        {
          label: `Source page captured from ${sourceDomain || 'web'}`,
          url: urlCheck.normalizedUrl,
          capturedAt: new Date().toISOString(),
          status: 'confirmed',
        },
        ...(!structured.deadline
          ? [{ label: 'Deadline not stated by source', status: 'uncertain' }]
          : []),
      ],
      retrievalMetadata,
    });
  } catch (err: unknown) {
    sendPaidEndpointError(res, err, 'ANALYSIS_FAILED', '[CLNCH Pipeline] Source analysis failed:');
  }
});

// 2. Web understanding & extraction pipeline
// URL -> WebRetrievalRouter (Firecrawl v2 / TinyFish fallback) -> AI interpretation -> structured opportunity data
app.post('/api/extract', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const { url, contextHints, requiresInteraction, requiresJavascript, sessionId: bodySessionId } = req.body || {};

  if (!url || typeof url !== 'string') {
    res.status(400).json({ error: 'A valid URL string is required.' });
    return;
  }

  const urlCheck = validateTargetUrl(url);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    res.status(400).json({ error: urlCheck.error || 'Invalid or disallowed URL.', code: urlCheck.code });
    return;
  }

  try {
    const userId = auth.userId!;
    const accountId = auth.accountId || userId;
    const sessionId = resolveSessionId(req, bodySessionId);
    const distinctId = resolveDistinctId(req, userId);

    console.log(`[CLNCH Pipeline] Step 1: Retrieving web content via WebRetrievalRouter for ${urlCheck.normalizedUrl}...`);
    const scraped = await scrapeUrl(urlCheck.normalizedUrl, {
      requiresInteraction: Boolean(requiresInteraction),
      requiresJavascript: Boolean(requiresJavascript),
      userId,
      accountId,
      sessionId,
      feature: 'web_retrieval',
    });

    console.log(`[CLNCH Pipeline] Step 2: Interpreting content with Gemini AI (${scraped.markdown.length} chars)...`);
    const structured = await extractOpportunityFromContent(
      urlCheck.normalizedUrl,
      scraped.markdown,
      scraped.metadata,
      contextHints,
      {
        userId,
        accountId,
        sessionId,
        distinctId,
        feature: 'ai_extraction',
      }
    );

    const imageProvenance = extractOpportunityImageProvenance(scraped.metadata);
    const sourceDomain = extractSourceDomain(urlCheck.normalizedUrl);
    console.log(`[CLNCH Pipeline] Success: Extracted "${structured.title}" (${structured.category})`);
    emitPostHogLog('INFO', 'opportunity_extraction_completed', {
      route: '/api/extract',
      outcome: 'success',
      provider: 'web_retrieval_gemini',
    });
    res.json({
      ...structured,
      source_domain: sourceDomain || undefined,
      source_title: imageProvenance.sourceTitle || structured.title,
      image_url: imageProvenance.imageUrl,
      image_origin: imageProvenance.imageOrigin,
      verification_status: 'details_extracted',
      evidence_refs: [
        {
          label: `Source page captured from ${sourceDomain || 'web'}`,
          url: urlCheck.normalizedUrl,
          capturedAt: new Date().toISOString(),
          status: 'confirmed',
        },
        ...(!structured.deadline
          ? [{ label: 'Deadline not stated by source', status: 'uncertain' }]
          : []),
      ],
      retrievalMetadata: scraped.retrievalResult
        ? {
            provider: scraped.retrievalResult.provider,
            capability: scraped.retrievalResult.capability,
            status: scraped.retrievalResult.status,
            retrievedAt: scraped.retrievalResult.retrievedAt,
            provenance: scraped.retrievalResult.provenance,
            routing: scraped.retrievalResult.routing,
          }
        : undefined,
    });
  } catch (err: unknown) {
    emitPostHogLog('ERROR', 'opportunity_extraction_completed', {
      route: '/api/extract',
      outcome: 'failed',
      provider: 'web_retrieval_gemini',
    });
    sendPaidEndpointError(res, err, 'EXTRACTION_FAILED', '[CLNCH Pipeline] Extraction failed:');
  }
});

// 3. AI Assistant chat endpoint with full shared context (opportunity + profile + assessment)
app.post('/api/chat', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const { message, opportunity, conversationHistory, pageContent, assessment, threadContext, sessionId: bodySessionId } = req.body || {};

  if (!message || typeof message !== 'string') {
    res.status(400).json({ error: 'Message text is required.' });
    return;
  }

  if (!opportunity || typeof opportunity !== 'object') {
    res.status(400).json({ error: 'Opportunity context is required.' });
    return;
  }

  try {
    const userId = auth.userId!;
    const accountId = auth.accountId || userId;
    const { userProfile, voiceProfile } = auth;
    const sessionId = resolveSessionId(req, bodySessionId);
    const distinctId = resolveDistinctId(req, userId);

    const result = await chatWithOpportunityCoach(
      message,
      opportunity,
      Array.isArray(conversationHistory) ? conversationHistory : [],
      pageContent,
      userProfile,
      voiceProfile,
      assessment,
      undefined,
      {
        userId,
        accountId,
        sessionId,
        distinctId,
        feature: 'ai_chat',
      },
      threadContext
    );

    res.json(result);
  } catch (err: unknown) {
    sendPaidEndpointError(res, err, 'CHAT_FAILED', '[CLNCH Chat] Chat failed:');
  }
});

// 4. Eligibility and fit assessment endpoint
app.post('/api/assess', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const { opportunity, sessionId: bodySessionId } = req.body || {};

  if (!opportunity || typeof opportunity !== 'object') {
    res.status(400).json({ error: 'Opportunity context is required for assessment.' });
    return;
  }

  try {
    const userId = auth.userId!;
    const accountId = auth.accountId || userId;
    const sessionId = resolveSessionId(req, bodySessionId);
    const distinctId = resolveDistinctId(req, userId);

    const result = await assessOpportunityEligibility(opportunity, auth.userProfile, {
      userId,
      accountId,
      sessionId,
      distinctId,
      feature: 'ai_assessment',
    });
    res.json(result);
  } catch (err: unknown) {
    sendPaidEndpointError(res, err, 'ASSESSMENT_FAILED', '[CLNCH Assess] Assessment failed:');
  }
});

// 4b. Glass-box opportunity evaluation. Runs only when the user asks.
// Returns the evaluation without saving. Saving is a separate accepted call.
app.post(
  '/api/opportunities/evaluate',
  opportunityEvaluateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    const auth = await requireAuthenticatedUser(req, res);
    if (!auth) return;
    await handleEvaluateOpportunity(req, res, {
      userId: auth.userId!,
      accountId: auth.accountId,
      userProfile: auth.userProfile,
    });
  },
);

app.post(
  '/api/opportunities/extract',
  opportunityEvaluateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    const auth = await requireAuthenticatedUser(req, res);
    if (!auth) return;
    await handleExtractOpportunity(req, res, {
      userId: auth.userId!,
      accountId: auth.accountId,
    });
  },
);

app.post(
  '/api/opportunities/extract/confirm',
  opportunityEvaluateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    const auth = await requireAuthenticatedUser(req, res);
    if (!auth) return;
    await handleConfirmExtractedOpportunity(req, res, {
      userId: auth.userId!,
      accountId: auth.accountId,
    });
  },
);

app.post(
  '/api/opportunities/check-deadline',
  opportunityEvaluateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    const auth = await requireAuthenticatedUser(req, res);
    if (!auth) return;
    const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!url) {
      res.status(400).json({ error: 'An official URL is required.' });
      return;
    }
    const urlCheck = validateTargetUrl(url);
    if (!urlCheck.valid) {
      res.status(400).json({ error: urlCheck.error, code: urlCheck.code });
      return;
    }
    try {
      const retrieved = await routeWebIntelligence({
        url,
        userId: auth.userId!,
        accountId: auth.accountId || auth.userId!,
        sessionId: resolveSessionId(req, req.body?.sessionId),
        feature: 'web_retrieval',
        allowFallback: true,
      });
      const text = (retrieved.content || '').trim();
      const deadlineHint = text.match(/.{0,80}(deadline|due date|closes|apply by).{0,80}/i);
      res.json({
        written: false,
        url,
        excerpt: deadlineHint?.[0] || text.slice(0, 400) || null,
        retrievedAt: new Date().toISOString(),
      });
    } catch (err: unknown) {
      sendPaidEndpointError(res, err, 'DEADLINE_CHECK_FAILED', '[CLNCH Tracker] Deadline check failed:');
    }
  },
);

app.post(
  '/api/opportunities/evaluations',
  opportunityEvaluateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    const auth = await requireAuthenticatedUser(req, res);
    if (!auth) return;
    await handleSaveOpportunityEvaluation(req, res, {
      userId: auth.userId!,
      accountId: auth.accountId,
      userProfile: auth.userProfile,
    });
  },
);

app.get('/api/memory/settings', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  await handleGetMemorySettings(req, res, auth.userId!);
});

app.patch('/api/memory/settings', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  await handlePatchMemorySettings(req, res, auth.userId!);
});

app.post('/api/memory/confirm', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  await handleConfirmMemory(req, res, auth.userId!);
});

app.post('/api/memory/search', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  await handleSearchMemory(req, res, auth.userId!);
});

app.post('/api/memory/delete', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  await handleDeleteMemoryRecord(req, res, auth.userId!);
});

app.post('/api/memory/purge', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  await handlePurgeMemory(req, res, auth.userId!);
});

app.delete('/api/items/:id', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  await handleDeleteItem(req, res, auth.userId!);
});

// Draft form answers only. Auth required. Saves nothing.
app.post(
  '/api/forms/draft',
  opportunityEvaluateLimiter,
  async (req: Request, res: Response): Promise<void> => {
    const auth = await requireAuthenticatedUser(req, res);
    if (!auth) return;
    await handleFormDraft(req, res, {
      userId: auth.userId!,
      userProfile: auth.userProfile,
    });
  },
);

const applicationGenerateLimiter = createRateLimiter({
  keyPrefix: 'application_generate',
  windowMs: 60_000,
  maxRequests: 8,
});

app.post('/api/applications/generate', applicationGenerateLimiter, async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  await handleGenerateApplication(req, res, { userId: auth.userId!, userProfile: auth.userProfile });
});

app.get('/api/applications', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  await handleListApplications(req, res, { userId: auth.userId!, userProfile: auth.userProfile });
});

app.get('/api/applications/:id', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  await handleGetApplication(req, res, { userId: auth.userId!, userProfile: auth.userProfile });
});

app.post('/api/applications/:id/review', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  await handleReviewApplication(req, res, { userId: auth.userId!, userProfile: auth.userProfile });
});

// 5. Action preparation endpoint: "CLNCH CAN PREPARE. THE HUMAN DECIDES."
app.post('/api/prepare-action', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const { opportunity, actionType, userGoal, parameters, sessionId: bodySessionId } = req.body || {};

  if (!opportunity || typeof opportunity !== 'object') {
    res.status(400).json({ error: 'Opportunity context is required.' });
    return;
  }

  if (!actionType || typeof actionType !== 'string') {
    res.status(400).json({ error: 'actionType is required.' });
    return;
  }

  try {
    const userId = auth.userId!;
    const accountId = auth.accountId || userId;
    const { userProfile, voiceProfile } = auth;
    const sessionId = resolveSessionId(req, bodySessionId);
    const distinctId = resolveDistinctId(req, userId);

    const recalledContext = await recallConfirmedContext(
      userId,
      `${userGoal || actionType}\n${typeof opportunity.title === 'string' ? opportunity.title : ''}`,
    );
    const result = await prepareActionFromIntent(
      opportunity,
      actionType as 'status_change' | 'draft_answer' | 'application_step' | 'checklist_item',
      userGoal || `Prepare ${actionType}`,
      userProfile,
      voiceProfile,
      {
        ...(parameters && typeof parameters === 'object' ? parameters : {}),
        recalledContext,
      },
      {
        userId,
        accountId,
        sessionId,
        distinctId,
        feature: 'ai_action_prep',
      }
    );

    res.json({ ...result, recalledContext });
  } catch (err: unknown) {
    sendPaidEndpointError(res, err, 'ACTION_PREP_FAILED', '[CLNCH PrepareAction] Preparation failed:');
  }
});

// 5b. CV / Resume parsing endpoint (PDF up to 10MB or text)
app.post('/api/profile/parse-cv', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const { fileName, mimeType, dataBase64, textContent, sessionId: bodySessionId } = req.body || {};
  if (!fileName || typeof fileName !== 'string') {
    res.status(400).json({ success: false, error: 'fileName is required.' });
    return;
  }

  const normalizedMime = typeof mimeType === 'string' && mimeType.trim() ? mimeType.trim() : 'application/pdf';
  const base64Clean = typeof dataBase64 === 'string' ? dataBase64.replace(/^data:[^;]+;base64,/, '').trim() : '';

  if (!base64Clean && (!textContent || typeof textContent !== 'string' || !textContent.trim())) {
    res.status(400).json({ success: false, error: 'Please upload a valid PDF or text resume.' });
    return;
  }

  if (base64Clean && Buffer.byteLength(base64Clean, 'base64') > 10 * 1024 * 1024) {
    res.status(413).json({ success: false, error: 'Resume file exceeds the 10 MB limit.' });
    return;
  }

  try {
    const userId = auth.userId!;
    const accountId = auth.accountId || userId;
    const sessionId = resolveSessionId(req, bodySessionId);
    const distinctId = resolveDistinctId(req, userId);

    const result = await parseResumeCv(
      {
        fileName: fileName.slice(0, 180),
        mimeType: normalizedMime,
        dataBase64: base64Clean || undefined,
        textContent: typeof textContent === 'string' ? textContent : undefined,
      },
      {
        userId,
        accountId,
        sessionId,
        distinctId,
        feature: 'ai_extraction',
      }
    );

    if (!result.data) {
      res.status(result.source === 'unavailable' ? 503 : 502).json({
        success: false,
        source: result.source,
        error: result.error || 'Could not extract details from resume.',
      });
      return;
    }

    res.json({
      success: true,
      source: result.source,
      data: result.data,
    });
  } catch (err: unknown) {
    sendPaidEndpointError(res, err, 'CV_PARSE_FAILED', '[CLNCH ParseCV] CV parsing failed:', { success: false });
  }
});

// 5c. City / Town search powered by OpenStreetMap contributors (Photon + Nominatim fallback)
app.get('/api/geocode/cities', publicGeocodeLimiter, async (req: Request, res: Response): Promise<void> => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const country = typeof req.query.country === 'string' ? req.query.country.trim() : '';
  const countryCode = typeof req.query.countryCode === 'string' ? req.query.countryCode.trim().toLowerCase() : '';

  if (q.length < 2) {
    res.json({ results: [] });
    return;
  }

  interface CityResult {
    id: string;
    name: string;
    region: string;
    country: string;
    countryCode: string;
    displayName: string;
  }

  const dedupeResults = (items: CityResult[]): CityResult[] => {
    const seen = new Set<string>();
    const out: CityResult[] = [];
    for (const item of items) {
      const key = `${item.name.toLowerCase()}|${item.region.toLowerCase()}|${item.country.toLowerCase()}`;
      if (!seen.has(key) && item.name) {
        seen.add(key);
        out.push(item);
      }
    }
    return out.slice(0, 10);
  };

  try {
    const searchQuery = country ? `${q}, ${country}` : q;
    const photonUrl = new URL('https://photon.komoot.io/api/');
    photonUrl.searchParams.set('q', searchQuery);
    photonUrl.searchParams.set('limit', '12');
    photonUrl.searchParams.set('lang', 'en');

    const photonRes = await fetch(photonUrl.toString(), {
      redirect: 'manual',
      headers: { Accept: 'application/json', 'User-Agent': 'CLNCH/1.0' },
      signal: AbortSignal.timeout(4500),
    });

    if (photonRes.ok) {
      const json = (await photonRes.json()) as {
        features?: Array<{
          properties?: {
            osm_id?: number;
            name?: string;
            city?: string;
            town?: string;
            village?: string;
            state?: string;
            county?: string;
            country?: string;
            countrycode?: string;
            osm_value?: string;
          };
        }>;
      };

      const parsed: CityResult[] = [];
      for (const f of json.features || []) {
        const p = f.properties || {};
        const name = (p.city || p.town || p.village || p.name || '').trim();
        const region = (p.state || p.county || '').trim();
        const resCountry = (p.country || country || '').trim();
        const resCode = (p.countrycode || countryCode || '').toUpperCase();
        if (!name) continue;
        if (countryCode && resCode && resCode.toLowerCase() !== countryCode) continue;
        parsed.push({
          id: `osm_${p.osm_id || `${name}_${region}`}`,
          name,
          region,
          country: resCountry,
          countryCode: resCode,
          displayName: region ? `${name}, ${region}` : name,
        });
      }

      const deduped = dedupeResults(parsed);
      if (deduped.length > 0) {
        res.json({ results: deduped, attribution: 'Place names © OpenStreetMap contributors, Overture Maps Foundation' });
        return;
      }
    }
  } catch {
    // Fall through to Nominatim
  }

  try {
    const nomUrl = new URL('https://nominatim.openstreetmap.org/search');
    nomUrl.searchParams.set('format', 'jsonv2');
    nomUrl.searchParams.set('addressdetails', '1');
    nomUrl.searchParams.set('limit', '10');
    nomUrl.searchParams.set('q', country ? `${q}, ${country}` : q);
    if (countryCode && /^[a-z]{2}$/.test(countryCode)) {
      nomUrl.searchParams.set('countrycodes', countryCode);
    }

    const nomRes = await fetch(nomUrl.toString(), {
      redirect: 'manual',
      headers: {
        Accept: 'application/json',
        'User-Agent': 'CLNCH-Workspace/1.0 (https://app.clnch.tech)',
      },
      signal: AbortSignal.timeout(4500),
    });

    if (nomRes.ok) {
      const rows = (await nomRes.json()) as Array<{
        place_id?: number;
        name?: string;
        display_name?: string;
        address?: {
          city?: string;
          town?: string;
          village?: string;
          municipality?: string;
          state?: string;
          region?: string;
          county?: string;
          country?: string;
          country_code?: string;
        };
      }>;

      const parsed: CityResult[] = rows
        .map((r) => {
          const addr = r.address || {};
          const name = (addr.city || addr.town || addr.village || addr.municipality || r.name || '').trim();
          const region = (addr.state || addr.region || addr.county || '').trim();
          const resCountry = (addr.country || country || '').trim();
          const resCode = (addr.country_code || countryCode || '').toUpperCase();
          return {
            id: `nom_${r.place_id || name}`,
            name,
            region,
            country: resCountry,
            countryCode: resCode,
            displayName: region ? `${name}, ${region}` : name,
          };
        })
        .filter((r) => Boolean(r.name));

      res.json({
        results: dedupeResults(parsed),
        attribution: 'Place names © OpenStreetMap contributors, Overture Maps Foundation',
      });
      return;
    }
  } catch (err: unknown) {
    console.warn('[CLNCH Geocode] City search failed:', redactSecrets(err instanceof Error ? err.message : String(err)));
  }

  res.json({ results: [], attribution: 'Place names © OpenStreetMap contributors, Overture Maps Foundation' });
});

// 5d. Organization / School logo resolver (Clearbit Autocomplete -> verified Google S2 Favicon)
const orgLogoCache = new Map<string, { domain: string | null; logoUrl: string | null }>();

async function checkFaviconAvailable(domain: string): Promise<string | null> {
  const domainCheck = validatePublicHostname(domain);
  if (!domainCheck.valid || !domainCheck.hostname) return null;
  const cleanDomain = domainCheck.hostname;
  const url = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(cleanDomain)}&sz=128`;
  try {
    const { response: resp } = await safePublicFetch(url, {
      method: 'GET',
      maxRedirects: 3,
      timeoutMs: 2500,
    });
    if (!resp.ok) return null;
    const ctype = resp.headers.get('content-type') || '';
    if (!ctype.startsWith('image/')) return null;
    return url;
  } catch {
    return null;
  }
}

app.get('/api/org-logo', publicOrgLogoLimiter, async (req: Request, res: Response): Promise<void> => {
  const rawName = typeof req.query.name === 'string' ? req.query.name.trim() : '';
  const rawDomain = typeof req.query.domain === 'string' ? req.query.domain.trim() : '';

  if (!rawName && !rawDomain) {
    res.json({ domain: null, logoUrl: null });
    return;
  }

  let validatedDomain: string | undefined;
  if (rawDomain) {
    const domainCheck = validatePublicHostname(rawDomain);
    if (!domainCheck.valid || !domainCheck.hostname) {
      res.status(400).json({ domain: null, logoUrl: null, error: domainCheck.error || 'Invalid domain parameter.' });
      return;
    }
    validatedDomain = domainCheck.hostname;
  }

  const cacheKey = `${(validatedDomain || '').toLowerCase()}::${rawName.toLowerCase()}`;
  const cached = orgLogoCache.get(cacheKey);
  if (cached) {
    res.json(cached);
    return;
  }

  try {
    if (validatedDomain) {
      const logoUrl = await checkFaviconAvailable(validatedDomain);
      if (logoUrl) {
        const hit = { domain: validatedDomain, logoUrl };
        orgLogoCache.set(cacheKey, hit);
        res.json(hit);
        return;
      }
    }

    const strippedName = rawName.replace(/\([^)]*\)/g, '').trim();
    const withoutLegalSuffix = strippedName
      .replace(/\b(limited|ltd|inc|incorporated|llc|plc|corp|corporation)\b\.?/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    const candidatesToQuery = Array.from(
      new Set([rawName, strippedName, withoutLegalSuffix].filter((s) => s.length >= 2))
    );

    for (const q of candidatesToQuery) {
      const suggestUrl = `https://autocomplete.clearbit.com/v1/companies/suggest?query=${encodeURIComponent(q)}`;
      const suggestRes = await fetch(suggestUrl, {
        redirect: 'manual',
        headers: { Accept: 'application/json', 'User-Agent': 'CLNCH/1.0' },
        signal: AbortSignal.timeout(3000),
      });
      if (!suggestRes.ok) continue;

      const suggestions = (await suggestRes.json()) as Array<{ name?: string; domain?: string }>;
      if (!Array.isArray(suggestions) || suggestions.length === 0) continue;

      const queryTokens = q
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((t) => t.length >= 3);

      const ordered = suggestions
        .filter((s) => Boolean(s?.domain))
        .map((s, idx) => {
          const nameLower = (s.name || '').toLowerCase();
          const domainLower = (s.domain || '').toLowerCase();
          const tokenHits = queryTokens.filter(
            (t) => nameLower.includes(t) || domainLower.includes(t)
          ).length;
          const eduBoost = /\.edu(\.[a-z]{2})?$|\.ac\.[a-z]{2}$/i.test(domainLower) ? 0.5 : 0;
          return { item: s, score: tokenHits + eduBoost, idx };
        })
        .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx))
        .map((x) => x.item);

      for (const item of ordered.slice(0, 4)) {
        const domainCheck = validatePublicHostname(item.domain!);
        if (!domainCheck.valid || !domainCheck.hostname) continue;
        const candidateDomain = domainCheck.hostname;
        const itemName = (item.name || '').toLowerCase();
        if (
          queryTokens.length > 0 &&
          !queryTokens.some((t) => itemName.includes(t) || candidateDomain.includes(t))
        ) {
          continue;
        }
        const logoUrl = await checkFaviconAvailable(candidateDomain);
        if (logoUrl) {
          const hit = { domain: candidateDomain, logoUrl };
          orgLogoCache.set(cacheKey, hit);
          res.json(hit);
          return;
        }
      }
    }
  } catch (err: unknown) {
    console.warn('[CLNCH OrgLogo] Lookup failed:', redactSecrets(err instanceof Error ? err.message : String(err)));
  }

  const miss = { domain: null, logoUrl: null };
  orgLogoCache.set(cacheKey, miss);
  res.json(miss);
});

// 6. Unified Core Intelligence Contract endpoint
// INPUT -> CONTEXT -> INTENT -> UNDERSTAND -> REASON -> RESULT -> HUMAN DECISION
app.post('/api/intelligence', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const { input, context, intent, sessionId: bodySessionId } = req.body || {};

  if (!intent || !intent.kind) {
    res.status(400).json({ error: 'Valid intent with "kind" property is required.' });
    return;
  }

  try {
    const userId = auth.userId!;
    const accountId = auth.accountId || userId;
    const { userProfile, voiceProfile } = auth;
    const sessionId = resolveSessionId(req, bodySessionId || context?.sessionId);
    const distinctId = resolveDistinctId(req, userId);
    const effectiveTracking = {
      userId,
      accountId,
      sessionId,
      distinctId,
    };

    const effectiveOpportunity = context?.opportunity || {};

    if (intent.kind === 'understand') {
      const urlToScrape = input?.content || context?.sourceUrl;
      if (!urlToScrape || typeof urlToScrape !== 'string') {
        res.status(400).json({ error: 'URL input or context.sourceUrl is required for understand intent.' });
        return;
      }
      const urlCheck = validateTargetUrl(urlToScrape);
      if (!urlCheck.valid || !urlCheck.normalizedUrl) {
        res.status(400).json({ error: urlCheck.error || 'Invalid or disallowed URL.', code: urlCheck.code });
        return;
      }
      const scraped = await scrapeUrl(urlCheck.normalizedUrl, {
        ...effectiveTracking,
        feature: 'web_retrieval',
      });
      const structured = await extractOpportunityFromContent(
        urlCheck.normalizedUrl,
        scraped.markdown,
        scraped.metadata,
        context?.activeTask?.notes ? { description: context.activeTask.notes } : undefined,
        { ...effectiveTracking, feature: 'ai_extraction' }
      );
      res.json({
        intent,
        structuredData: structured,
        source: `${scraped.source}+${structured.source || 'gemini'}`,
        provenance: scraped.retrievalResult?.provenance,
        routing: scraped.retrievalResult?.routing,
      });
      return;
    }

    if (intent.kind === 'assess_fit') {
      const result = await assessOpportunityEligibility(effectiveOpportunity, userProfile, {
        ...effectiveTracking,
        feature: 'ai_assessment',
      });
      res.json({
        intent,
        assessment: result.assessment,
        source: result.source,
      });
      return;
    }

    if (intent.kind === 'chat') {
      const message = intent.userGoal || input?.content || 'Explain this opportunity.';
      const result = await chatWithOpportunityCoach(
        message,
        effectiveOpportunity,
        Array.isArray(context?.conversationHistory) ? context.conversationHistory : [],
        context?.pageContent,
        userProfile,
        voiceProfile,
        context?.assessment,
        undefined,
        { ...effectiveTracking, feature: 'ai_chat' }
      );
      res.json({
        intent,
        text: result.reply,
        source: result.source,
      });
      return;
    }

    if (intent.kind === 'prepare_action') {
      const actionType = intent.parameters?.actionType || 'status_change';
      const userGoal = intent.userGoal || `Prepare ${actionType}`;
      const result = await prepareActionFromIntent(
        effectiveOpportunity,
        actionType as 'status_change' | 'draft_answer' | 'application_step' | 'checklist_item',
        userGoal,
        userProfile,
        voiceProfile,
        intent.parameters,
        { ...effectiveTracking, feature: 'ai_action_prep' }
      );
      res.json({
        intent,
        preparedAction: result.preparedAction,
        source: result.source,
      });
      return;
    }

    res.status(400).json({ error: `Unsupported intent kind: ${intent.kind}` });
  } catch (err: unknown) {
    sendPaidEndpointError(res, err, 'INTELLIGENCE_FAILED', '[CLNCH Intelligence Gateway] Request failed:');
  }
});

function mapAgentResultForClient(result: Awaited<ReturnType<ClnchAgent['execute']>>) {
  const pending = result.pendingApproval;
  if (!pending) return result;
  const payload = pending.targetPayload || {};
  return {
    ...result,
    pendingApproval: {
      id: pending.id,
      actionType: (typeof payload.actionType === 'string' ? payload.actionType : 'draft_answer') as
        | 'status_change'
        | 'draft_answer'
        | 'application_step'
        | 'checklist_item',
      title: pending.title,
      description: pending.description,
      targetPayload: payload,
      consequence: pending.consequence,
      status: 'pending_approval' as const,
      createdAt: pending.createdAt,
    },
  };
}

async function runAuthenticatedInquiry(params: {
  auth: NonNullable<Awaited<ReturnType<typeof requireAuthenticatedUser>>>;
  req: Request;
  onProgress?: (event: { stepNumber: number; statusText: string; timestamp: string }) => void;
  onToken?: (token: string) => void;
}) {
  const { inquiry, sessionId, opportunityContext, conversationHistory, currentStage, taskMode, parameters } =
    params.req.body || {};
  if (!inquiry || typeof inquiry !== 'string') {
    return { error: 'A valid inquiry string is required.', status: 400 as const };
  }

  const allowedTaskModes = new Set(['auto', 'research', 'find_opportunities', 'find_people', 'analyze', 'create']);
  const rawMode = taskMode ?? parameters?.taskMode;
  const resolvedTaskMode =
    typeof rawMode === 'string' && allowedTaskModes.has(rawMode)
      ? (rawMode as 'auto' | 'research' | 'find_opportunities' | 'find_people' | 'analyze' | 'create')
      : 'auto';

  const userId = params.auth.userId!;
  const accountId = params.auth.accountId || userId;
  const includeProfileContext = parameters?.includeProfileContext !== false;
  const includeMemoryContext = parameters?.includeMemoryContext !== false;
  const resolvedSessionId = resolveSessionId(params.req, sessionId);
  const opportunityId =
    opportunityContext && typeof opportunityContext === 'object' && typeof opportunityContext.id === 'string'
      ? opportunityContext.id
      : undefined;

  const timerStarted = Date.now();
  const [confirmedMemories, activeCapture] = await Promise.all([
    includeMemoryContext ? fetchConfirmedUserMemories(userId) : Promise.resolve([]),
    fetchActiveCaptureContext({
      userId,
      sessionId: resolvedSessionId,
      opportunityId,
    }),
  ]);
  const contextMs = Date.now() - timerStarted;

  const asyncJobs = parameters?.asyncJobs !== false;
  if (asyncJobs && /https?:\/\/\S+/i.test(inquiry)) {
    const { enqueueHelperJob } = await import('./server/perf/jobs.ts');
    const urlMatch = inquiry.match(/https?:\/\/[^\s]+/i);
    const job = await enqueueHelperJob({
      userId,
      kind: 'link_ingest',
      payload: { url: urlMatch?.[0] || null, text: inquiry.trim(), sessionId: resolvedSessionId },
    });
    return {
      status: 200 as const,
      result: mapAgentResultForClient({
        status: 'WAITING_FOR_USER',
        sessionId: resolvedSessionId,
        responseMessage: 'Reading the link in the background. I will show the draft when it is ready. Nothing is saved yet.',
        currentStage: currentStage || 'inquiry',
        needsUserInput: true,
        requiresHumanApproval: false,
        toolExecutions: [],
        helper: 'jobs',
        helperReason: 'Shared links are fetched and extracted as a background job.',
        helperConfidence: 0.8,
        jobId: job.id,
        jobStatus: job.status,
        timings: { totalMs: contextMs, steps: [{ name: 'context_reads', ms: contextMs }, { name: 'enqueue_job', ms: 0 }] },
      }),
    };
  }

  const whyFromClient =
    parameters && typeof parameters.captureWhy === 'string' ? parameters.captureWhy.trim() : '';
  const mergedCapture = activeCapture
    ? { ...activeCapture, why: activeCapture.why || whyFromClient || undefined }
    : whyFromClient
      ? { why: whyFromClient }
      : null;

  const result = await clnchAgent.execute({
    inquiry: inquiry.trim(),
    sessionId: resolvedSessionId,
    userId,
    accountId,
    opportunityContext,
    conversationHistory: Array.isArray(conversationHistory) ? conversationHistory : [],
    userProfile: includeProfileContext ? params.auth.userProfile : undefined,
    voiceProfile: includeProfileContext ? params.auth.voiceProfile : undefined,
    currentStage,
    taskMode: resolvedTaskMode,
    onProgress: params.onProgress,
    onToken: params.onToken,
    parameters: {
      ...(parameters && typeof parameters === 'object' ? parameters : {}),
      includeMemoryContext,
      confirmedMemories,
      activeCapture: mergedCapture,
    },
  });

  return { result: mapAgentResultForClient(result), status: 200 as const };
}

// 7. Intelligent Agent Inquiry endpoint (Phase 3B - Step 4)
// USER INPUT -> CLNCH UNDERSTANDS -> INSPECTS CONTEXT -> NATURAL RESPONSE -> CONTEXTUAL ACTIONS -> ARTIFACTS
app.post('/api/agent/inquiry', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  try {
    const outcome = await runAuthenticatedInquiry({ auth, req });
    if ('error' in outcome) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    if (outcome.result?.timings) {
      res.setHeader('X-CLNCH-Timings', `total=${outcome.result.timings.totalMs}`);
    }
    res.json(outcome.result);
  } catch (err: unknown) {
    sendPaidEndpointError(res, err, 'AGENT_INQUIRY_FAILED', '[CLNCH Agent API] Inquiry execution failed:');
  }
});

app.post('/api/agent/inquiry/stream', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const writeEvent = (event: string, data: unknown) => {
    res.write(`event: ${event}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  writeEvent('ack', { status: 'received', message: 'Working on it.' });

  try {
    const outcome = await runAuthenticatedInquiry({
      auth,
      req,
      onProgress: (progress) => writeEvent('progress', progress),
      onToken: (token) => writeEvent('token', { token }),
    });
    if ('error' in outcome) {
      writeEvent('error', { error: outcome.error });
      res.end();
      return;
    }
    if (outcome.result?.timings) {
      res.setHeader('X-CLNCH-Timings', `total=${outcome.result.timings.totalMs}`);
    }
    writeEvent('result', outcome.result);
    res.end();
  } catch (err: unknown) {
    const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err));
    writeEvent('error', { error: safeMsg, code: 'AGENT_INQUIRY_FAILED' });
    res.end();
  }
});

app.get('/api/agent/jobs/:id', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  const { getHelperJob, processHelperJob } = await import('./server/perf/jobs.ts');
  const existing = await getHelperJob(auth.userId!, req.params.id);
  if (!existing) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  const job = existing.status === 'queued' ? await processHelperJob(auth.userId!, req.params.id) : existing;
  res.json({ job });
});

app.post('/api/agent/jobs/:id/run', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  const { processHelperJob } = await import('./server/perf/jobs.ts');
  const job = await processHelperJob(auth.userId!, req.params.id);
  if (!job) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  res.json({ job });
});

app.get('/api/agent/handoffs', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  const { listHandoffs } = await import('./server/agent/helpers/memory.ts');
  res.json({ handoffs: await listHandoffs(auth.userId!) });
});

app.post('/api/agent/handoffs/:id/cancel', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  const { updateHandoffStatus } = await import('./server/agent/helpers/memory.ts');
  const updated = await updateHandoffStatus(auth.userId!, req.params.id, 'canceled');
  if (!updated) {
    res.status(404).json({ error: 'Handoff not found.' });
    return;
  }
  res.json({ handoff: updated });
});

app.post('/api/agent/stories', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  if (req.body?.confirm !== true) {
    res.status(400).json({ error: 'Stories are saved only after you confirm them.', saved: false });
    return;
  }
  const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
  const title = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
  if (!reason || !title) {
    res.status(400).json({ error: 'title and reason are required.', saved: false });
    return;
  }
  try {
    const { upsertStory } = await import('./server/agent/helpers/memory.ts');
    const story = await upsertStory(auth.userId!, {
      title,
      situation: typeof req.body?.situation === 'string' ? req.body.situation : null,
      task: typeof req.body?.task === 'string' ? req.body.task : null,
      action: typeof req.body?.action === 'string' ? req.body.action : null,
      result: typeof req.body?.result === 'string' ? req.body.result : null,
      confirm: true,
      user_reason: reason,
    });
    res.json({ saved: true, story });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Could not save story.', saved: false });
  }
});

// 7a. Contextual Suggestions Control endpoint (deterministic, zero LLM calls)
const composioStatusCache = new Map<string, { status: ComposioStatusResult; cachedAt: number }>();

app.post('/api/agent/suggestions', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const {
    messages,
    targetMessage,
    opportunityContext,
    contentUnderstanding,
    assessment,
    artifacts,
    checklistItems,
    preparedAction,
    includeProfileContext,
    taskMode,
    activeResearchTask,
    outstandingQuestions,
  } = req.body || {};

  try {
    const userId = auth.userId!;
    const webHealth = await getWebHealthSnapshotAsync();

    let composioStatus: ComposioStatusResult | null = null;
    if (getComposioApiKey()) {
      const cached = composioStatusCache.get(userId);
      if (cached && Date.now() - cached.cachedAt < 30_000) {
        composioStatus = cached.status;
      } else {
        composioStatus = await Promise.race([
          getComposioStatus(undefined, userId),
          new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
        ]);
        if (composioStatus) {
          composioStatusCache.set(userId, { status: composioStatus, cachedAt: Date.now() });
        }
      }
    }

    const capabilities = evaluateCapabilityStatus({
      registry: agentRegistry,
      webHealth,
      geminiReady: isGeminiAvailable(),
      composioStatus,
      authenticated: true,
      includeProfileContext: includeProfileContext !== false,
      userProfile: auth.userProfile,
    });

    const responsePayload = buildContextualSuggestions({
      messages: Array.isArray(messages) ? messages : [],
      targetMessage:
        targetMessage && typeof targetMessage === 'object' ? targetMessage : undefined,
      opportunity:
        opportunityContext && typeof opportunityContext === 'object'
          ? opportunityContext
          : undefined,
      contentUnderstanding:
        contentUnderstanding && typeof contentUnderstanding === 'object'
          ? contentUnderstanding
          : undefined,
      assessment:
        assessment && typeof assessment === 'object' ? assessment : undefined,
      artifacts: Array.isArray(artifacts) ? artifacts : [],
      checklistItems: Array.isArray(checklistItems) ? checklistItems : [],
      preparedAction:
        preparedAction && typeof preparedAction === 'object' ? preparedAction : undefined,
      userProfile: auth.userProfile,
      includeProfileContext: includeProfileContext !== false,
      taskMode,
      activeResearchTask: Boolean(activeResearchTask),
      outstandingQuestions: Array.isArray(outstandingQuestions)
        ? outstandingQuestions.filter((q): q is string => typeof q === 'string')
        : undefined,
      capabilities,
    });

    res.json(responsePayload);
  } catch (err: unknown) {
    const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err));
    console.error('[CLNCH Agent API] Contextual suggestions failed:', safeMsg);
    res.status(500).json({ error: safeMsg });
  }
});

// 7b. Centralized Web Intelligence Retrieval & Alexandria Discovery endpoints
app.post('/api/web/retrieve', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const body = req.body || {};
  const {
    url,
    query,
    sessionId: bodySessionId,
    feature,
    intent,
    interactionGoal,
    requiresJavascript,
    requiresInteraction,
    allowFallback,
    maxResults,
    searchDepth,
    topic,
    includeDomains,
    excludeDomains,
    alexandriaTool,
  } = body;

  if (!url && !query && !alexandriaTool) {
    res.status(400).json({ error: 'A valid url, query, or alexandriaTool payload is required.' });
    return;
  }

  if (url) {
    const urlCheck = validateTargetUrl(String(url));
    if (!urlCheck.valid) {
      res.status(400).json({ error: urlCheck.error, code: urlCheck.code });
      return;
    }
  }

  if (interactionGoal) {
    const readOnlyCheck = assertReadOnlyBrowserGoal(String(interactionGoal), false);
    if (!readOnlyCheck.allowed) {
      res.status(400).json({ error: readOnlyCheck.reason, code: 'UNTRUSTED_ACTION_BLOCKED' });
      return;
    }
  }

  try {
    const userId = auth.userId!;
    const accountId = auth.accountId || userId;
    const sessionId = resolveSessionId(req, bodySessionId);

    // Explicitly sanitize alexandriaTool
    const sanitizedAlexandriaTool =
      alexandriaTool &&
      typeof alexandriaTool === 'object' &&
      typeof alexandriaTool.provider === 'string' &&
      typeof alexandriaTool.capability === 'string'
        ? {
            provider: alexandriaTool.provider.trim(),
            capability: alexandriaTool.capability.trim(),
            options:
              alexandriaTool.options && typeof alexandriaTool.options === 'object'
                ? (alexandriaTool.options as Record<string, unknown>)
                : undefined,
          }
        : undefined;

    const result = await routeWebIntelligence({
      url: typeof url === 'string' ? url.trim() : undefined,
      query: typeof query === 'string' ? query.trim() : undefined,
      userId,
      accountId,
      sessionId,
      feature: typeof feature === 'string' && feature.trim() ? feature.trim() : undefined,
      intent,
      interactionGoal: typeof interactionGoal === 'string' ? interactionGoal : undefined,
      requiresJavascript: Boolean(requiresJavascript),
      requiresInteraction: Boolean(requiresInteraction),
      allowFallback: allowFallback !== false,
      maxResults: typeof maxResults === 'number' ? maxResults : undefined,
      searchDepth,
      topic,
      includeDomains: Array.isArray(includeDomains) ? includeDomains : undefined,
      excludeDomains: Array.isArray(excludeDomains) ? excludeDomains : undefined,
      alexandriaTool: sanitizedAlexandriaTool,
      humanApprovedAction: false, // Server endpoint enforces read-only retrieval boundary
    });

    if (result.status === 'failed') {
      const code = result.error?.code;
      const status =
        code === 'INVALID_URL' ||
        code === 'SSRF_BLOCKED' ||
        code === 'INVALID_REQUEST' ||
        code === 'CONTRACT_VALIDATION_FAILED' ||
        code === 'UNTRUSTED_ACTION_BLOCKED'
          ? 400
          : code === 'QUOTA_EXCEEDED'
            ? 402
            : code === 'CONFIGURATION_ERROR'
              ? 500
              : code === 'MISSING_CREDENTIALS'
                ? 503
                : code === 'RATE_LIMIT'
                  ? 429
                  : code === 'TIMEOUT'
                    ? 504
                    : 502;
      res.status(status).json(result);
      return;
    }

    res.json(result);
  } catch (err: unknown) {
    sendPaidEndpointError(res, err, 'WEB_RETRIEVAL_FAILED', '[CLNCH Web] Retrieval failed:');
  }
});

app.post('/api/web/alexandria/discover', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const { query, toolDetail, limit, sessionId: bodySessionId } = req.body || {};
  if (!query || typeof query !== 'string' || !query.trim()) {
    res.status(400).json({ error: 'A non-empty query string is required to discover Alexandria tools.' });
    return;
  }

  try {
    const userId = auth.userId!;
    const accountId = auth.accountId || userId;
    const sessionId = resolveSessionId(req, bodySessionId);

    const discovery = await discoverAlexandriaTools(query.trim(), {
      toolDetail: toolDetail === 'compact' || toolDetail === 'summary' || toolDetail === 'full' ? toolDetail : 'full',
      limit: typeof limit === 'number' ? limit : 8,
      userId,
      accountId,
      sessionId,
    });

    if (!discovery.success) {
      const status =
        discovery.error?.code === 'MISSING_CREDENTIALS'
          ? 503
          : discovery.error?.code === 'QUOTA_EXCEEDED'
            ? 402
            : discovery.error?.code === 'RATE_LIMIT'
              ? 429
              : 502;
      res.status(status).json(discovery);
      return;
    }

    res.json(discovery);
  } catch (err: unknown) {
    sendPaidEndpointError(res, err, 'ALEXANDRIA_DISCOVERY_FAILED', '[CLNCH Web] Alexandria discovery failed:', {
      success: false,
      tools: [],
    });
  }
});

// 7c. Authenticated User-Scoped Usage Endpoints (strictly own usage only)
app.get('/api/usage/me', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  try {
    const summary = await sharedUsageLedgerStore.getUserUsageSummary(
      auth.userId!,
      auth.accountId || auth.userId!
    );
    res.json(summary);
  } catch (err: unknown) {
    const status = err instanceof UsageStoreUnavailableError ? 503 : 500;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/usage/feedback', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const { traceId, name, value, comment } = req.body || {};
  if (!traceId || typeof traceId !== 'string' || !traceId.trim()) {
    res.status(400).json({ error: 'Valid traceId string is required.' });
    return;
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    res.status(400).json({ error: 'Numeric feedback value is required.' });
    return;
  }

  const outcome = await posthogTelemetry.submitUserFeedback({
    userId: auth.userId,
    traceId: traceId.trim(),
    name: typeof name === 'string' && name.trim() ? name.trim() : 'user_feedback',
    value,
    comment: typeof comment === 'string' ? comment : undefined,
  });

  res.json(outcome);
});

// 7d. Operator-Restricted Admin Usage Intelligence Endpoints
app.get('/api/admin/access', publicMetadataLimiter, async (req: Request, res: Response): Promise<void> => {
  const auth = await resolveUserProfile(req.headers.authorization);
  res.json({
    authenticated: Boolean(auth.userId),
    isAdmin: auth.isAdmin,
  });
});

function parseAnalyticsFilterFromQuery(query: Request['query']): UsageAnalyticsFilter {
  const presetRaw = typeof query.preset === 'string' ? query.preset : '30d';
  const preset: TimeRangePreset =
    presetRaw === 'today' || presetRaw === '7d' || presetRaw === '30d' || presetRaw === 'month' || presetRaw === 'custom'
      ? presetRaw
      : '30d';
  const billingRaw = typeof query.billingStatus === 'string' ? query.billingStatus : undefined;
  const billingStatus: UsageBillingStatus | undefined =
    billingRaw === 'confirmed' ||
    billingRaw === 'estimated' ||
    billingRaw === 'unavailable' ||
    billingRaw === 'provider_error' ||
    billingRaw === 'discovery_free'
      ? billingRaw
      : undefined;

  return {
    preset,
    startDate: typeof query.startDate === 'string' ? query.startDate : undefined,
    endDate: typeof query.endDate === 'string' ? query.endDate : undefined,
    provider: typeof query.provider === 'string' && query.provider !== 'all' ? query.provider : undefined,
    userId: typeof query.userId === 'string' && query.userId.trim() ? query.userId.trim() : undefined,
    accountId: typeof query.accountId === 'string' && query.accountId.trim() ? query.accountId.trim() : undefined,
    feature: typeof query.feature === 'string' && query.feature !== 'all' ? query.feature : undefined,
    billingStatus,
  };
}

app.get('/api/admin/usage/overview', async (req: Request, res: Response): Promise<void> => {
  const admin = await requireAdminOperator(req, res);
  if (!admin) return;

  try {
    const filter = parseAnalyticsFilterFromQuery(req.query);
    const analytics = await sharedUsageLedgerStore.getOverviewAnalytics(filter);
    res.json({
      ...analytics,
      posthogHealth: posthogTelemetry.getHealth(),
    });
  } catch (err: unknown) {
    const status = err instanceof UsageStoreUnavailableError ? 503 : 500;
    res.status(status).json({
      error: err instanceof Error ? err.message : String(err),
      code: err instanceof UsageStoreUnavailableError ? err.code : 'ADMIN_OVERVIEW_FAILED',
    });
  }
});

app.get('/api/admin/usage/events', async (req: Request, res: Response): Promise<void> => {
  const admin = await requireAdminOperator(req, res);
  if (!admin) return;

  try {
    const filter = parseAnalyticsFilterFromQuery(req.query);
    const rawLimit = Number(req.query.limit);
    const limit = Number.isFinite(rawLimit) ? Math.min(Math.max(Math.trunc(rawLimit), 1), 500) : 200;
    const events = await sharedUsageLedgerStore.listEvents(filter, limit);
    res.json({ events });
  } catch (err: unknown) {
    const status = err instanceof UsageStoreUnavailableError ? 503 : 500;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/admin/pricing', async (req: Request, res: Response): Promise<void> => {
  const admin = await requireAdminOperator(req, res);
  if (!admin) return;

  const { provider, capabilityOrModel, unitType, unitPriceUsd, outputUnitPriceUsd, cachedUnitPriceUsd, notes } =
    req.body || {};

  if (!provider || typeof provider !== 'string' || !capabilityOrModel || typeof capabilityOrModel !== 'string') {
    res.status(400).json({ error: 'provider and capabilityOrModel are required.' });
    return;
  }

  const validUnitTypes = ['per_1m_tokens', 'per_credit', 'per_request', 'per_step'];
  if (!validUnitTypes.includes(unitType)) {
    res.status(400).json({ error: `unitType must be one of ${validUnitTypes.join(', ')}` });
    return;
  }

  if (unitPriceUsd !== null && (typeof unitPriceUsd !== 'number' || !Number.isFinite(unitPriceUsd) || unitPriceUsd < 0)) {
    res.status(400).json({ error: 'unitPriceUsd must be null or a non-negative finite number.' });
    return;
  }

  try {
    const saved = await sharedUsageLedgerStore.upsertPricingConfig({
      provider: provider.trim(),
      capabilityOrModel: capabilityOrModel.trim(),
      unitType,
      unitPriceUsd,
      outputUnitPriceUsd: typeof outputUnitPriceUsd === 'number' && Number.isFinite(outputUnitPriceUsd) ? outputUnitPriceUsd : null,
      cachedUnitPriceUsd: typeof cachedUnitPriceUsd === 'number' && Number.isFinite(cachedUnitPriceUsd) ? cachedUnitPriceUsd : null,
      notes: typeof notes === 'string' ? notes.trim() : undefined,
      updatedBy: admin.email || admin.userId,
    });
    res.json({ success: true, config: saved });
  } catch (err: unknown) {
    const status = err instanceof UsageStoreUnavailableError ? 503 : 500;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/admin/alerts/rules', async (req: Request, res: Response): Promise<void> => {
  const admin = await requireAdminOperator(req, res);
  if (!admin) return;

  const { id, ruleType, name, enabled, thresholdValue, windowHours, provider, accountId, cooldownMinutes } =
    req.body || {};

  const validRuleTypes: CostAlertRuleType[] = [
    'monthly_spend_threshold',
    'provider_spike',
    'account_spend_threshold',
    'repeated_provider_errors',
    'cost_divergence',
  ];

  if (!validRuleTypes.includes(ruleType)) {
    res.status(400).json({ error: 'Valid ruleType is required.' });
    return;
  }
  if (typeof thresholdValue !== 'number' || !Number.isFinite(thresholdValue) || thresholdValue < 0) {
    res.status(400).json({ error: 'thresholdValue must be a non-negative number.' });
    return;
  }

  try {
    const rule = await sharedUsageLedgerStore.upsertAlertRule({
      id: typeof id === 'string' && id.trim() ? id.trim() : `rule_${ruleType}_${Date.now()}`,
      ruleType,
      name: typeof name === 'string' && name.trim() ? name.trim() : ruleType,
      enabled: typeof enabled === 'boolean' ? enabled : true,
      thresholdValue,
      windowHours: typeof windowHours === 'number' && Number.isFinite(windowHours) ? Math.max(1, windowHours) : 24,
      provider: typeof provider === 'string' && provider.trim() ? provider.trim() : undefined,
      accountId: typeof accountId === 'string' && accountId.trim() ? accountId.trim() : undefined,
      cooldownMinutes:
        typeof cooldownMinutes === 'number' && Number.isFinite(cooldownMinutes) ? Math.max(1, cooldownMinutes) : 60,
      updatedBy: admin.email || admin.userId,
      updatedAt: new Date().toISOString(),
    });
    res.json({ success: true, rule });
  } catch (err: unknown) {
    const status = err instanceof UsageStoreUnavailableError ? 503 : 500;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/admin/alerts/:id/ack', async (req: Request, res: Response): Promise<void> => {
  const admin = await requireAdminOperator(req, res);
  if (!admin) return;

  try {
    const alert = await sharedUsageLedgerStore.acknowledgeAlert(
      req.params.id,
      admin.email || admin.userId || 'admin'
    );
    if (!alert) {
      res.status(404).json({ error: 'Alert not found.' });
      return;
    }
    res.json({ success: true, alert });
  } catch (err: unknown) {
    const status = err instanceof UsageStoreUnavailableError ? 503 : 500;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/admin/reconcile', async (req: Request, res: Response): Promise<void> => {
  const admin = await requireAdminOperator(req, res);
  if (!admin) return;

  const { provider, periodStart, periodEnd, providerReportedUsage, providerConfirmedBilledUsd, notes } = req.body || {};

  if (!provider || typeof provider !== 'string' || !periodStart || !periodEnd) {
    res.status(400).json({ error: 'provider, periodStart, and periodEnd are required.' });
    return;
  }

  if (
    typeof providerConfirmedBilledUsd !== 'number' ||
    !Number.isFinite(providerConfirmedBilledUsd) ||
    providerConfirmedBilledUsd < 0
  ) {
    res.status(400).json({ error: 'providerConfirmedBilledUsd must be a non-negative finite number.' });
    return;
  }

  try {
    const { reconciliation, alertGenerated } = await sharedUsageLedgerStore.reconcileProviderBilling({
      provider: provider.trim(),
      periodStart: String(periodStart),
      periodEnd: String(periodEnd),
      providerReportedUsage:
        providerReportedUsage && typeof providerReportedUsage === 'object' ? providerReportedUsage : {},
      providerConfirmedBilledUsd,
      notes: typeof notes === 'string' ? notes.trim() : undefined,
      createdBy: admin.email || admin.userId,
    });
    res.json({ success: true, reconciliation, alertGenerated });
  } catch (err: unknown) {
    const status = err instanceof UsageStoreUnavailableError ? 503 : 500;
    res.status(status).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// 8. Composio & MCP Integration endpoints
app.get('/api/composio/status', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;
  const status = await getComposioStatus(undefined, auth.userId);
  res.json(status);
});

app.get('/api/composio/apps', publicMetadataLimiter, (_req: Request, res: Response): void => {
  res.json({
    apps: [
      { id: 'googlecalendar', name: 'Google Calendar', category: 'Calendar & Scheduling', icon: 'calendar', description: 'Find free slots, check conflicts, and sync deadline events.' },
      { id: 'gmail', name: 'Gmail', category: 'Communication', icon: 'mail', description: 'Search emails for status updates, decisions, and interview invites.' },
      { id: 'github', name: 'GitHub', category: 'Developer Tools', icon: 'github', description: 'Create issues, review pull requests, and track open-source projects.' },
      { id: 'notion', name: 'Notion', category: 'Productivity', icon: 'file-text', description: 'Sync research notes, pages, and structured application databases.' },
      { id: 'linear', name: 'Linear', category: 'Project Management', icon: 'check-square', description: 'File tracking tickets and sync priority application tasks.' },
      { id: 'slack', name: 'Slack', category: 'Team & Community', icon: 'message-circle', description: 'Send updates and monitor opportunity community channels.' },
      { id: 'googledocs', name: 'Google Docs', category: 'Productivity', icon: 'file-text', description: 'Search Docs, read content, and prepare application drafts.' },
      { id: 'linkedin', name: 'LinkedIn', category: 'Professional Network', icon: 'linkedin', description: 'Reference profile context and prepare outreach drafts.' },
    ],
  });
});

app.post('/api/composio/connect', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const { appName, redirectUrl } = req.body || {};

  if (!appName || typeof appName !== 'string') {
    res.status(400).json({ error: 'appName string is required.' });
    return;
  }

  let validatedRedirectUrl: string | undefined;
  if (redirectUrl !== undefined && redirectUrl !== null && String(redirectUrl).trim() !== '') {
    const rawRedirect = String(redirectUrl).trim();
    try {
      const parsed = new URL(rawRedirect);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        res.status(400).json({ error: 'redirectUrl must use http:// or https://.' });
        return;
      }
      validatedRedirectUrl = parsed.href;
    } catch {
      res.status(400).json({ error: 'redirectUrl must be a valid http(s) URL.' });
      return;
    }
  }

  const result = await initiateAppConnection({
    appName,
    redirectUrl: validatedRedirectUrl,
    userId: auth.userId!,
  });

  if (result.error) {
    res.status(400).json({ error: result.error });
    return;
  }

  res.json(result);
});

app.post('/api/composio/execute', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const { actionName, parameters } = req.body || {};

  if (!actionName || typeof actionName !== 'string') {
    res.status(400).json({ error: 'actionName is required.' });
    return;
  }

  const result = await executeComposioAction({
    actionName,
    parameters: parameters || {},
    userId: auth.userId!,
  });

  if (!result.success) {
    res.status(500).json({ error: result.error });
    return;
  }

  res.json(result);
});

app.post('/api/composio/disconnect', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const { connectionId } = req.body || {};

  if (!connectionId || typeof connectionId !== 'string' || !connectionId.trim()) {
    res.status(400).json({ error: 'connectionId is required.' });
    return;
  }

  const trimmedId = connectionId.trim();
  const status = await getComposioStatus(undefined, auth.userId!);
  if (!status.configured && status.status === 'unconfigured') {
    res.status(503).json({ success: false, error: 'Composio integration is not configured.' });
    return;
  }
  if (!status.connectedAccounts.some((acc) => acc.id === trimmedId)) {
    res.status(404).json({
      success: false,
      error: 'Connected account not found for the authenticated user.',
    });
    return;
  }

  const result = await disconnectConnectedAccount({
    connectionId: trimmedId,
  });

  res.json(result);
});

// Verify custom AI provider API key without storing or logging the secret
app.post('/api/ai/providers/verify', verifyAiKeyLimiter, async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const { provider, apiKey } = req.body || {};
  const normalizedProvider = typeof provider === 'string' ? provider.trim().toLowerCase() : '';
  const key = typeof apiKey === 'string' ? apiKey.trim() : '';

  if (!key || key.length < 8) {
    res.status(400).json({ valid: false, message: 'Please enter a valid API key.' });
    return;
  }

  try {
    let verifyRes: globalThis.Response;
    if (normalizedProvider === 'openai') {
      verifyRes = await fetch('https://api.openai.com/v1/models', {
        redirect: 'manual',
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(8000),
      });
    } else if (normalizedProvider === 'anthropic') {
      verifyRes = await fetch('https://api.anthropic.com/v1/models', {
        redirect: 'manual',
        headers: {
          'x-api-key': key,
          'anthropic-version': '2023-06-01',
        },
        signal: AbortSignal.timeout(8000),
      });
    } else if (normalizedProvider === 'openrouter') {
      verifyRes = await fetch('https://openrouter.ai/api/v1/auth/key', {
        redirect: 'manual',
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(8000),
      });
    } else if (normalizedProvider === 'gemini') {
      verifyRes = await fetch('https://generativelanguage.googleapis.com/v1beta/models', {
        redirect: 'manual',
        headers: { 'x-goog-api-key': key },
        signal: AbortSignal.timeout(8000),
      });
    } else {
      res.status(400).json({ valid: false, message: 'Unsupported AI provider.' });
      return;
    }

    if (verifyRes.ok) {
      res.json({ valid: true, message: 'API key verified.' });
      return;
    }
    if (verifyRes.status === 401 || verifyRes.status === 403) {
      res.status(400).json({ valid: false, message: 'Invalid or unauthorized API key.' });
      return;
    }
    res.status(400).json({ valid: false, message: `Provider returned HTTP ${verifyRes.status}.` });
  } catch (err: unknown) {
    res.status(502).json({
      valid: false,
      message: redactSecrets(err instanceof Error ? err.message : 'Unable to reach provider API.'),
    });
  }
});

// Custom Connector endpoints (MCP and REST — authenticated, user-scoped in Supabase)
function formatCustomConnectorAuthError(auth: ResolvedAuthContext, action: string): { status: number; error: string } {
  if (auth.authFailureReason === 'supabase_unconfigured') {
    return { status: 503, error: 'Authentication service is not configured on this deployment.' };
  }
  if (auth.authFailureReason === 'invalid_or_expired_token') {
    return { status: 401, error: `Your session expired. Please sign in again to ${action} custom connectors.` };
  }
  return { status: 401, error: `Authentication required to ${action} custom connectors.` };
}

app.get('/api/connectors/custom', async (req: Request, res: Response): Promise<void> => {
  const auth = await resolveUserProfile(req.headers.authorization);
  if (!auth.userId) {
    const authErr = formatCustomConnectorAuthError(auth, 'view');
    res.status(authErr.status).json({ error: authErr.error });
    return;
  }

  try {
    const connectors = await getCustomConnectors(auth.userId);
    res.json({ connectors });
  } catch (err: unknown) {
    const status = err instanceof CustomConnectorStoreError ? err.statusCode : 500;
    const code = err instanceof CustomConnectorStoreError ? err.code : 'CONNECTORS_LIST_FAILED';
    const safeMsg = redactSecrets(err instanceof Error ? err.message : 'Failed to list connectors.');
    res.status(status).json({ error: safeMsg, code });
  }
});

app.post('/api/connectors/custom/test', async (req: Request, res: Response): Promise<void> => {
  const auth = await resolveUserProfile(req.headers.authorization);
  if (!auth.userId) {
    const authErr = formatCustomConnectorAuthError(auth, 'test');
    res.status(authErr.status).json({ error: authErr.error });
    return;
  }

  const { endpointUrl, type, authMethod, credential } = req.body || {};
  const validTypes = new Set<CustomConnectorType>(['mcp_sse', 'mcp_stdio', 'rest_api']);
  const validAuth = new Set<CustomConnectorAuthMethod>(['bearer', 'api_key_header', 'basic', 'none']);

  const resolvedType: CustomConnectorType = validTypes.has(type) ? type : 'mcp_sse';
  const resolvedAuth: CustomConnectorAuthMethod = validAuth.has(authMethod) ? authMethod : 'none';

  const testResult = await testCustomConnectorEndpoint({
    endpointUrl,
    type: resolvedType,
    authMethod: resolvedAuth,
    credential: typeof credential === 'string' ? credential : undefined,
  });

  res.status(testResult.success ? 200 : 400).json(testResult);
});

app.post('/api/connectors/custom', async (req: Request, res: Response): Promise<void> => {
  const auth = await resolveUserProfile(req.headers.authorization);
  if (!auth.userId) {
    const authErr = formatCustomConnectorAuthError(auth, 'save');
    res.status(authErr.status).json({ error: authErr.error });
    return;
  }

  const { name, type, endpointUrl, authMethod, credential, description, discoveredTools } = req.body || {};

  if (!name || typeof name !== 'string' || !name.trim() || !endpointUrl || typeof endpointUrl !== 'string') {
    res.status(400).json({ error: 'Connector name and endpointUrl are required.' });
    return;
  }

  const validTypes = new Set<CustomConnectorType>(['mcp_sse', 'mcp_stdio', 'rest_api']);
  const validAuth = new Set<CustomConnectorAuthMethod>(['bearer', 'api_key_header', 'basic', 'none']);
  const resolvedType: CustomConnectorType = validTypes.has(type) ? type : 'mcp_sse';
  const resolvedAuth: CustomConnectorAuthMethod = validAuth.has(authMethod) ? authMethod : 'none';

  const trimmedCred = typeof credential === 'string' ? credential.trim() : '';
  const credentialMasked = trimmedCred
    ? trimmedCred.length > 5
      ? `${trimmedCred.slice(0, 3)}••••${trimmedCred.slice(-2)}`
      : '••••••'
    : undefined;

  try {
    const saved = await saveCustomConnector(auth.userId, {
      name: name.trim(),
      type: resolvedType,
      endpointUrl: endpointUrl.trim(),
      authMethod: resolvedAuth,
      credentialMasked,
      description: typeof description === 'string' && description.trim() ? description.trim() : undefined,
      status: 'connected',
      lastTestedAt: new Date().toISOString(),
      discoveredTools: Array.isArray(discoveredTools) ? discoveredTools : undefined,
    });

    res.json({ success: true, connector: saved });
  } catch (err: unknown) {
    const status = err instanceof CustomConnectorStoreError ? err.statusCode : 500;
    const code = err instanceof CustomConnectorStoreError ? err.code : 'CONNECTOR_SAVE_FAILED';
    const safeMsg = redactSecrets(err instanceof Error ? err.message : 'Failed to save connector.');
    res.status(status).json({ error: safeMsg, code });
  }
});

app.delete('/api/connectors/custom/:id', async (req: Request, res: Response): Promise<void> => {
  const auth = await resolveUserProfile(req.headers.authorization);
  if (!auth.userId) {
    const authErr = formatCustomConnectorAuthError(auth, 'delete');
    res.status(authErr.status).json({ error: authErr.error });
    return;
  }

  try {
    const { id } = req.params;
    const deleted = await deleteCustomConnector(auth.userId, id);
    if (!deleted) {
      res.status(404).json({ success: false, error: 'Custom connector not found.' });
      return;
    }
    res.json({ success: true });
  } catch (err: unknown) {
    const status = err instanceof CustomConnectorStoreError ? err.statusCode : 500;
    const code = err instanceof CustomConnectorStoreError ? err.code : 'CONNECTOR_DELETE_FAILED';
    const safeMsg = redactSecrets(err instanceof Error ? err.message : 'Failed to delete connector.');
    res.status(status).json({ success: false, error: safeMsg, code });
  }
});

// ============================================================
// Opportunity Memory & WhatsApp Cloud API Routes
// ============================================================

function getMemorySupabaseClient(authHeader?: string): ServerSupabaseClient {
  if (supabaseClientOverrideForTesting !== undefined) {
    return supabaseClientOverrideForTesting;
  }
  if (hasServerServiceRoleSupabase()) {
    return getPrivilegedSupabaseClient();
  }
  if (!isProductionDeployment() && authHeader?.startsWith('Bearer ')) {
    const token = authHeader.replace('Bearer ', '').trim();
    if (token && token !== 'placeholder-anon-key') {
      return createUserScopedSupabaseClient(token);
    }
  }
  return null;
}

function maskPhoneLast4(phone: string | undefined | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  return `••••${digits.slice(-4)}`;
}

// 1. Meta WhatsApp Webhook Verification (GET challenge)
app.get('/api/whatsapp/webhook', (req: Request, res: Response): void => {
  const mode = typeof req.query['hub.mode'] === 'string' ? req.query['hub.mode'] : '';
  const token = typeof req.query['hub.verify_token'] === 'string' ? req.query['hub.verify_token'] : '';
  const challenge = typeof req.query['hub.challenge'] === 'string' ? req.query['hub.challenge'] : '';
  const expected = process.env.WHATSAPP_VERIFY_TOKEN?.trim() || '';

  if (!expected) {
    res.status(503).json({ error: 'WhatsApp webhook verification is not configured.' });
    return;
  }

  const tokenBuf = Buffer.from(token);
  const expectedBuf = Buffer.from(expected);
  const tokenMatches =
    tokenBuf.length === expectedBuf.length &&
    tokenBuf.length > 0 &&
    crypto.timingSafeEqual(tokenBuf, expectedBuf);

  if (mode === 'subscribe' && tokenMatches && challenge) {
    res.status(200).type('text/plain').send(challenge);
    return;
  }

  res.status(403).json({ error: 'Webhook verification failed.' });
});

// 2. Meta WhatsApp Incoming Webhook (POST signed events)
app.post('/api/whatsapp/webhook', async (req: Request, res: Response): Promise<void> => {
  const config = getWhatsAppConfigStatus();
  if (!config.signatureVerificationConfigured) {
    res.status(503).json({ error: 'WHATSAPP_APP_SECRET is not configured.' });
    return;
  }

  const rawBody = (req as Request & { rawBody?: Buffer }).rawBody;
  const signature = req.header('x-hub-signature-256');
  const sigCheck = verifyMetaWebhookSignature(rawBody, signature);
  if (!sigCheck.valid) {
    res.status(403).json({ error: sigCheck.reason || 'Invalid webhook signature.' });
    return;
  }

  const incomingMessages = extractIncomingWhatsAppMessages(req.body);
  if (incomingMessages.length === 0) {
    res.status(200).json({ received: true, processed: 0 });
    return;
  }

  const privilegedDb =
    supabaseClientOverrideForTesting !== undefined
      ? supabaseClientOverrideForTesting
      : hasServerServiceRoleSupabase()
      ? getPrivilegedSupabaseClient()
      : null;

  let processed = 0;
  const outcomes: Array<{ id: string; status: string }> = [];

  for (const msg of incomingMessages) {
    const result = await processIncomingWhatsAppMessage(msg, {
      supabase: privilegedDb,
      scrapeUrlFn: async (targetUrl: string) => {
        const urlCheck = validateTargetUrl(targetUrl);
        if (!urlCheck.valid || !urlCheck.normalizedUrl) {
          throw new Error('Blocked or invalid URL');
        }
        const scraped = await scrapeUrl(urlCheck.normalizedUrl, {
          feature: 'web_retrieval',
          timeoutMs: 15_000,
        });
        const imgProv = extractOpportunityImageProvenance(scraped.metadata);
        const extracted = await extractOpportunityFromContent(
          urlCheck.normalizedUrl,
          scraped.markdown,
          scraped.metadata,
          undefined,
          { feature: 'ai_extraction' }
        );
        return {
          title: extracted.title || imgProv.sourceTitle,
          organization: extracted.organization,
          category: extracted.category,
          description: extracted.description,
          award_value: extracted.award_value || undefined,
          eligibility: extracted.eligibility_regions?.length
            ? extracted.eligibility_regions.join(', ')
            : undefined,
          requirements: extracted.requirements,
          deadline: extracted.deadline || undefined,
          deadline_text: extracted.deadline_text || extracted.deadline || undefined,
          location: extracted.location || undefined,
          image_url: imgProv.imageUrl,
          image_origin: imgProv.imageOrigin,
        };
      },
      sendOutgoingFn: config.messagingConfigured ? sendMetaWhatsAppMessage : undefined,
    });
    if (result.status === 'processed') processed += 1;
    outcomes.push({ id: msg.id, status: result.status });
  }

  res.status(200).json({
    received: true,
    processed,
    deliveryConfigured: config.messagingConfigured,
    outcomes,
  });
});

// 3. Authenticated WhatsApp connection status (real config + caller's own link only)
app.get('/api/whatsapp/status', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const config = getWhatsAppConfigStatus();
  const db = getMemorySupabaseClient(req.headers.authorization);
  let linked = false;
  let phoneMasked: string | null = null;
  let verifiedAt: string | null = null;

  if (db) {
    const { data } = await db
      .from('whatsapp_links')
      .select('whatsapp_phone_e164, verified_at')
      .eq('user_id', auth.userId!)
      .maybeSingle();
    if (data?.whatsapp_phone_e164) {
      linked = true;
      phoneMasked = maskPhoneLast4(data.whatsapp_phone_e164 as string);
      verifiedAt = (data.verified_at as string | null) || null;
    }
  }

  res.json({
    ...config,
    userLink: {
      linked,
      phoneMasked,
      verifiedAt,
    },
  });
});

// 4. Authenticated WhatsApp phone number link (strict ownership, rejects numbers owned by another user)
app.post('/api/whatsapp/link', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const rawPhone = typeof req.body?.phone === 'string' ? req.body.phone : '';
  const phoneE164 = normalizePhoneE164(rawPhone);
  if (!phoneE164) {
    res.status(400).json({ error: 'Enter a valid WhatsApp phone number including country code (e.g. +233...).' });
    return;
  }

  const db = getMemorySupabaseClient(req.headers.authorization);
  if (!db) {
    res.status(503).json({ error: 'Database connection is unavailable.' });
    return;
  }

  const { data: existing } = await db
    .from('whatsapp_links')
    .select('id, user_id')
    .eq('whatsapp_phone_e164', phoneE164)
    .maybeSingle();

  if (existing?.user_id && existing.user_id !== auth.userId) {
    res.status(409).json({ error: 'That WhatsApp number is already linked to another CLNCH account.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const { error } = await db
    .from('whatsapp_links')
    .upsert(
      {
        user_id: auth.userId!,
        whatsapp_phone_e164: phoneE164,
        verified_at: nowIso,
        updated_at: nowIso,
      },
      { onConflict: 'user_id' }
    );

  if (error) {
    res.status(500).json({ error: redactSecrets(error.message || 'Could not save WhatsApp link.') });
    return;
  }

  res.json({
    linked: true,
    phoneMasked: maskPhoneLast4(phoneE164),
    verifiedAt: nowIso,
  });
});

// 5. Authenticated owner-scoped memory update (preserves immutable original_capture_note)
const ALLOWED_VERIFICATION_STATUSES = new Set([
  'source_captured',
  'details_extracted',
  'user_confirmed',
  'needs_checking',
  'verified',
]);
const ALLOWED_MEMORY_STATES = new Set([
  'saved',
  'needs_checking',
  'ready_to_apply',
  'in_progress',
  'submitted',
  'archived',
]);

app.patch('/api/opportunities/:id/memory', async (req: Request, res: Response): Promise<void> => {
  const auth = await requireAuthenticatedUser(req, res);
  if (!auth) return;

  const opportunityId = req.params.id?.trim();
  if (!opportunityId) {
    res.status(400).json({ error: 'Opportunity ID is required.' });
    return;
  }

  const db = getMemorySupabaseClient(req.headers.authorization);
  if (!db) {
    res.status(503).json({ error: 'Database connection is unavailable.' });
    return;
  }

  const { data: existing, error: fetchError } = await db
    .from('opportunities')
    .select('id, user_id, original_capture_note, user_notes')
    .eq('id', opportunityId)
    .eq('user_id', auth.userId!)
    .maybeSingle();

  if (fetchError) {
    res.status(500).json({ error: redactSecrets(fetchError.message || 'Failed to load opportunity.') });
    return;
  }
  if (!existing) {
    res.status(404).json({ error: 'Opportunity not found.' });
    return;
  }

  const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  let editedNote: string | null = null;

  if (typeof body.user_notes === 'string' || typeof body.userNotes === 'string') {
    const noteValue = (typeof body.user_notes === 'string' ? body.user_notes : (body.userNotes as string)).trim();
    patch.user_notes = noteValue || null;
    editedNote = noteValue;
    // Never overwrite original_capture_note — it remains the immutable capture record.
  }

  const rawVerification = body.verification_status ?? body.verificationStatus;
  if (typeof rawVerification === 'string' && ALLOWED_VERIFICATION_STATUSES.has(rawVerification)) {
    patch.verification_status = rawVerification;
  }

  const rawMemoryState = body.memory_state ?? body.memoryState;
  if (typeof rawMemoryState === 'string' && ALLOWED_MEMORY_STATES.has(rawMemoryState)) {
    patch.memory_state = rawMemoryState;
  }

  if (body.user_corrections !== undefined && typeof body.user_corrections === 'object' && body.user_corrections !== null) {
    patch.user_corrections = body.user_corrections;
  }

  const rawImageUrl = body.image_url ?? body.imageUrl;
  if (typeof rawImageUrl === 'string') {
    if (!rawImageUrl.trim()) {
      patch.image_url = null;
    } else {
      const safeImage = sanitizeSafeHttpUrl(rawImageUrl);
      if (!safeImage) {
        res.status(400).json({ error: 'image_url must be a valid http or https URL.' });
        return;
      }
      patch.image_url = safeImage;
    }
  }

  const { data: updated, error: updateError } = await db
    .from('opportunities')
    .update(patch)
    .eq('id', opportunityId)
    .eq('user_id', auth.userId!)
    .select()
    .single();

  if (updateError) {
    res.status(500).json({ error: redactSecrets(updateError.message || 'Failed to update opportunity memory.') });
    return;
  }

  if (editedNote !== null) {
    await db.from('opportunity_capture_events').insert({
      opportunity_id: opportunityId,
      user_id: auth.userId!,
      channel: 'web',
      event_type: 'note_edited',
      note_snapshot: editedNote || null,
    });
  }

  if (patch.verification_status === 'user_confirmed' || patch.verification_status === 'verified') {
    const reason = typeof updated.user_reason === 'string' && updated.user_reason.trim()
      ? updated.user_reason.trim()
      : (typeof updated.original_capture_note === 'string' ? updated.original_capture_note.trim() : '');
    const content = [
      updated.title,
      updated.organization,
      updated.user_notes,
      updated.original_capture_note,
    ].filter((value) => typeof value === 'string' && value.trim()).join('\n');
    if (reason && content) {
      await rememberConfirmedAction({
        confirmed: true,
        userId: auth.userId!,
        content,
        reason,
        source: typeof updated.source_url_normalized === 'string' ? updated.source_url_normalized : 'opportunity-memory',
        supabaseTable: 'opportunities',
        supabaseId: opportunityId,
      }).catch(() => undefined);
    }
  }

  res.json({
    opportunity: updated,
    originalCaptureNotePreserved: existing.original_capture_note ?? null,
  });
});

// Structured global JSON error handler (prevents raw stack trace exposure)
app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  const errObj = err as { status?: number; type?: string; message?: string };
  if (err instanceof SyntaxError || errObj?.type === 'entity.parse.failed') {
    res.status(400).json({ error: 'Invalid JSON request body.', code: 'INVALID_JSON' });
    return;
  }
  if (errObj?.type === 'entity.too.large' || errObj?.status === 413) {
    res.status(413).json({ error: 'Request payload exceeds size limit.', code: 'PAYLOAD_TOO_LARGE' });
    return;
  }

  const safeMsg = redactSecrets(err instanceof Error ? err.message : String(err));
  console.error(
    JSON.stringify({
      ts: new Date().toISOString(),
      component: 'clnch-api',
      method: req.method,
      path: req.path,
      message: safeMsg,
    })
  );
  res.status(typeof errObj?.status === 'number' && errObj.status >= 400 && errObj.status < 600 ? errObj.status : 500).json({
    error: 'An internal server error occurred.',
    code: 'INTERNAL_SERVER_ERROR',
  });
});

// Start Express server and mount Vite (when running outside serverless environments)
async function start() {
  if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
    const viteModuleName = 'vite';
    const { createServer: createViteServer } = await import(/* @vite-ignore */ viteModuleName);
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else if (!process.env.VERCEL) {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  posthogTelemetry.init();

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CLNCH full-stack server running on http://0.0.0.0:${PORT}`);
    emitPostHogLog('INFO', 'server_started', {
      port: PORT,
      runtime: 'express',
    });
  });

  const handleShutdown = () => {
    void Promise.all([posthogTelemetry.shutdown(), shutdownPostHogLogs()]).finally(() => {
      process.exit(0);
    });
  };
  process.once('SIGTERM', handleShutdown);
  process.once('SIGINT', handleShutdown);
}

const isServerlessRuntime = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const disableAutoStart = process.env.CLNCH_NO_LISTEN === 'true';
if (isServerlessRuntime) {
  posthogTelemetry.init();
} else if (!disableAutoStart) {
  start().catch((err) => {
    console.error('Failed to start CLNCH server:', err);
  });
}

export { app, posthogTelemetry };
export default app;
