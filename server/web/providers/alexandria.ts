import { UsageStoreUnavailableError, type UsageLedgerStore } from '../../usage';
import {
  logWebEvent,
  recordAlexandriaDiscovery,
  recordAlexandriaExecution,
  recordProviderOutcome,
} from '../health';
import { inspectAndBoundUntrustedContent, redactSecrets } from '../security';
import { emitProviderUsage, ensureUsageAccountingReady, extractNumericField } from '../usage-hook';
import type {
  AlexandriaDiscoveredTool,
  AlexandriaPricingInfo,
  FetchLike,
  RetrievalFailureCode,
  WebRetrievalRequest,
  WebRetrievalResult,
  WebSourceReference,
} from '../types';

import { FIRECRAWL_V2_SCRAPE_ENDPOINT } from './firecrawl';
export const FIRECRAWL_V2_SEARCH_ENDPOINT = 'https://api.firecrawl.dev/v2/search';
const DEFAULT_ALEXANDRIA_TIMEOUT_MS = 25_000;

export interface AlexandriaAdapterDeps {
  fetchFn?: FetchLike;
  getApiKey?: () => string | null;
  usageStore?: UsageLedgerStore;
}

export interface AlexandriaDiscoveryResponse {
  success: boolean;
  tools: AlexandriaDiscoveredTool[];
  error?: {
    code: RetrievalFailureCode;
    message: string;
    retryable?: boolean;
    httpStatus?: number;
  };
}

export interface AlexandriaContractCheckResult {
  valid: boolean;
  code?: RetrievalFailureCode;
  error?: string;
  estimatedCredits?: number;
}

function parseFiniteNonNegativeNumber(val: unknown): number | undefined {
  if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
    return val;
  }
  if (typeof val === 'string' && /^\d+(\.\d+)?$/.test(val.trim())) {
    const n = Number(val.trim());
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return undefined;
}

function parseAlexandriaPricing(raw: Record<string, any>): AlexandriaPricingInfo {
  const rawPricing = raw.pricing && typeof raw.pricing === 'object' ? raw.pricing : undefined;

  const creditsCandidate =
    parseFiniteNonNegativeNumber(raw.credits) ??
    parseFiniteNonNegativeNumber(raw.creditsCost) ??
    parseFiniteNonNegativeNumber(raw.credits_cost) ??
    parseFiniteNonNegativeNumber(raw.creditsPerCall) ??
    parseFiniteNonNegativeNumber(rawPricing?.credits) ??
    parseFiniteNonNegativeNumber(rawPricing?.cost) ??
    parseFiniteNonNegativeNumber(rawPricing?.creditsPerCall);

  const isFree =
    raw.isFree === true ||
    raw.free === true ||
    rawPricing?.isFree === true ||
    rawPricing?.free === true ||
    creditsCandidate === 0 ||
    String(rawPricing?.tier || raw.tier || '').toLowerCase() === 'free';

  if (isFree) {
    return {
      credits: 0,
      estimatedCredits: 0,
      isFree: true,
      known: true,
      priceText: 'free (0 credits)',
    };
  }

  if (creditsCandidate !== undefined) {
    return {
      credits: creditsCandidate,
      estimatedCredits: creditsCandidate,
      isFree: false,
      known: true,
      priceText: `${creditsCandidate} credit(s)`,
    };
  }

  if (typeof rawPricing?.priceText === 'string' && rawPricing.priceText.trim()) {
    return {
      isFree: false,
      known: false,
      priceText: rawPricing.priceText.trim(),
    };
  }

  return {
    known: false,
    priceText: 'provider-managed pricing',
  };
}

function normalizeDiscoveredTool(raw: unknown): AlexandriaDiscoveredTool | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, any>;

  const provider =
    typeof obj.provider === 'string' && obj.provider.trim()
      ? obj.provider.trim()
      : typeof obj.name === 'string' && obj.name.includes('/')
        ? obj.name.split('/')[0].trim()
        : '';

  const capability =
    typeof obj.capability === 'string' && obj.capability.trim()
      ? obj.capability.trim()
      : typeof obj.name === 'string' && obj.name.includes('/')
        ? obj.name.split('/').slice(1).join('/').trim()
        : '';

  if (!provider || !capability) {
    return null;
  }

  const inputSchema =
    obj.inputSchema && typeof obj.inputSchema === 'object'
      ? (obj.inputSchema as Record<string, unknown>)
      : obj.input_schema && typeof obj.input_schema === 'object'
        ? (obj.input_schema as Record<string, unknown>)
        : obj.parameters && typeof obj.parameters === 'object'
          ? (obj.parameters as Record<string, unknown>)
          : undefined;

  const outputSchema =
    obj.outputSchema && typeof obj.outputSchema === 'object'
      ? (obj.outputSchema as Record<string, unknown>)
      : obj.output_schema && typeof obj.output_schema === 'object'
        ? (obj.output_schema as Record<string, unknown>)
        : undefined;

  return {
    provider,
    capability,
    description:
      typeof obj.description === 'string' && obj.description.trim()
        ? obj.description.trim()
        : `${provider} ${capability}`,
    inputSchema,
    outputSchema,
    pricing: parseAlexandriaPricing(obj),
    rawContract: obj,
  };
}

function matchesSchemaType(value: unknown, expectedType: unknown): boolean {
  if (!expectedType || typeof expectedType !== 'string') return true;
  switch (expectedType) {
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'array':
      return Array.isArray(value);
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    default:
      return true;
  }
}

/**
 * Validates Alexandria tool arguments against its discovered inputSchema contract.
 * Imposes ZERO application-level credit ceilings or spending limits — execution follows
 * Firecrawl's actual account entitlements and trial/billing limits.
 */
export function inspectAndValidateAlexandriaTool(
  tool: AlexandriaDiscoveredTool,
  options: Record<string, unknown>
): AlexandriaContractCheckResult {
  const schema = tool.inputSchema as
    | {
        required?: unknown;
        properties?: Record<string, { type?: string; enum?: unknown[] }>;
      }
    | undefined;

  if (schema) {
    if (Array.isArray(schema.required)) {
      for (const reqField of schema.required) {
        if (typeof reqField !== 'string') continue;
        const val = options[reqField];
        if (val === undefined || val === null || val === '') {
          return {
            valid: false,
            code: 'CONTRACT_VALIDATION_FAILED',
            error: `Alexandria tool "${tool.provider}/${tool.capability}" missing required option "${reqField}".`,
            estimatedCredits: tool.pricing.credits,
          };
        }
      }
    }

    if (schema.properties && typeof schema.properties === 'object') {
      for (const [key, value] of Object.entries(options)) {
        if (value === undefined) continue;
        const propSpec = schema.properties[key];
        if (!propSpec) continue;

        if (propSpec.type && !matchesSchemaType(value, propSpec.type)) {
          return {
            valid: false,
            code: 'CONTRACT_VALIDATION_FAILED',
            error: `Alexandria tool "${tool.provider}/${tool.capability}" option "${key}" expected type "${propSpec.type}".`,
            estimatedCredits: tool.pricing.credits,
          };
        }

        if (Array.isArray(propSpec.enum) && !propSpec.enum.includes(value)) {
          return {
            valid: false,
            code: 'CONTRACT_VALIDATION_FAILED',
            error: `Alexandria tool "${tool.provider}/${tool.capability}" option "${key}" must be one of: ${propSpec.enum.join(', ')}.`,
            estimatedCredits: tool.pricing.credits,
          };
        }
      }
    }
  }

  return {
    valid: true,
    estimatedCredits: tool.pricing.credits ?? tool.pricing.estimatedCredits,
  };
}

function buildDefaultOptionsFromContract(tool: AlexandriaDiscoveredTool, query: string): Record<string, unknown> {
  const options: Record<string, unknown> = {};
  const schema = tool.inputSchema as
    | { required?: string[]; properties?: Record<string, { type?: string }> }
    | undefined;

  if (!schema?.properties) {
    return { query };
  }

  const props = schema.properties;
  const required = Array.isArray(schema.required) ? schema.required : [];

  const queryKeys = ['query', 'q', 'search', 'keyword', 'keywords', 'topic', 'term', 'name', 'company', 'domain'];
  for (const key of queryKeys) {
    if (props[key] && (props[key].type === 'string' || !props[key].type)) {
      options[key] = query;
      break;
    }
  }

  if (Object.keys(options).length === 0) {
    for (const reqKey of required) {
      if (props[reqKey]?.type === 'string' || !props[reqKey]?.type) {
        options[reqKey] = query;
        break;
      }
    }
  }

  if (props.limit && (props.limit.type === 'number' || props.limit.type === 'integer')) {
    options.limit = 5;
  }

  return options;
}

function extractSourceUrls(value: unknown, toolLabel: string, out: WebSourceReference[] = []): WebSourceReference[] {
  if (!value || out.length >= 20) return out;
  if (Array.isArray(value)) {
    for (const item of value) {
      extractSourceUrls(item, toolLabel, out);
    }
    return out;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const candidateUrl = obj.url || obj.sourceUrl || obj.link || obj.href || obj.html_url;
    if (typeof candidateUrl === 'string' && /^https?:\/\//i.test(candidateUrl)) {
      if (!out.some((s) => s.url === candidateUrl)) {
        out.push({
          url: candidateUrl,
          title: typeof obj.title === 'string' ? obj.title : typeof obj.name === 'string' ? obj.name : undefined,
          snippet:
            typeof obj.summary === 'string'
              ? obj.summary.slice(0, 240)
              : typeof obj.description === 'string'
                ? obj.description.slice(0, 240)
                : undefined,
          provider: toolLabel,
        });
      }
    }
    for (const val of Object.values(obj)) {
      if (typeof val === 'object' && val !== null) {
        extractSourceUrls(val, toolLabel, out);
      }
    }
  }
  return out;
}

function extractProviderConfirmedCredits(payload: any): {
  confirmedCredits: number | null;
  isProviderConfirmed: boolean;
  providerReportedCostUsd: number | null;
} {
  if (!payload || typeof payload !== 'object') {
    return { confirmedCredits: null, isProviderConfirmed: false, providerReportedCostUsd: null };
  }

  const confirmedCredits = extractNumericField(payload, [
    'creditsUsed',
    'credits_used',
    'creditsCost',
    'credits_cost',
    'creditsCharged',
    'data.creditsUsed',
    'data.credits_used',
    'data.creditsCost',
    'data.credits_cost',
    'data.metadata.provider.creditsCost',
    'metadata.provider.creditsCost',
  ]);

  const reportedUsd = extractNumericField(payload, [
    'costUsd',
    'cost_usd',
    'billedUsd',
    'data.costUsd',
    'data.cost_usd',
  ]);

  return {
    confirmedCredits: confirmedCredits ?? null,
    isProviderConfirmed: confirmedCredits !== undefined,
    providerReportedCostUsd: reportedUsd ?? null,
  };
}

function classifyErrorStatus(status: number, message: string): {
  code: RetrievalFailureCode;
  retryable: boolean;
} {
  if (status === 402 || /insufficient credits|payment required|quota exceeded/i.test(message)) {
    return { code: 'QUOTA_EXCEEDED', retryable: false };
  }
  if (status === 401 || status === 403) return { code: 'AUTH_ERROR', retryable: false };
  if (status === 429) return { code: 'RATE_LIMIT', retryable: false };
  if (status === 400 || status === 422) return { code: 'CONTRACT_VALIDATION_FAILED', retryable: false };
  if (status === 408 || status === 504) return { code: 'TIMEOUT', retryable: true };
  if (status >= 500) return { code: 'PROVIDER_UNAVAILABLE', retryable: true };
  if (/timeout|aborted/i.test(message)) return { code: 'TIMEOUT', retryable: true };
  return { code: 'PROVIDER_UNAVAILABLE', retryable: false };
}

export class AlexandriaService {
  private readonly fetchFn: FetchLike;
  private readonly getApiKey: () => string | null;
  private readonly usageStore?: UsageLedgerStore;

  constructor(deps?: AlexandriaAdapterDeps) {
    this.fetchFn = deps?.fetchFn ?? fetch;
    this.getApiKey = deps?.getApiKey ?? (() => process.env.FIRECRAWL_API_KEY?.trim() || null);
    this.usageStore = deps?.usageStore;
  }

  public isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  /**
   * Dynamically discovers Alexandria tools matching a query via Firecrawl v2 search.
   * Discovery is unrestricted and free (0 credits).
   */
  public async discoverTools(
    query: string,
    options?: {
      toolDetail?: 'compact' | 'summary' | 'full';
      limit?: number;
      timeoutMs?: number;
      userId?: string;
      accountId?: string;
      sessionId?: string;
      feature?: string;
      requestId?: string;
    }
  ): Promise<AlexandriaDiscoveryResponse> {
    const startedAt = Date.now();
    const apiKey = this.getApiKey();

    if (!apiKey) {
      return {
        success: false,
        tools: [],
        error: {
          code: 'MISSING_CREDENTIALS',
          message: 'FIRECRAWL_API_KEY is required for Firecrawl Alexandria discovery.',
          retryable: false,
        },
      };
    }

    if (!query || !query.trim()) {
      return {
        success: false,
        tools: [],
        error: {
          code: 'INVALID_REQUEST',
          message: 'A search query is required to discover Alexandria tools.',
          retryable: false,
        },
      };
    }

    const timeoutMs = options?.timeoutMs ?? DEFAULT_ALEXANDRIA_TIMEOUT_MS;
    await ensureUsageAccountingReady(this.usageStore);
    recordAlexandriaDiscovery();

    try {
      const response = await this.fetchFn(FIRECRAWL_V2_SEARCH_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          query: query.trim(),
          sources: ['alexandria'],
          toolDetail: options?.toolDetail ?? 'full',
          limit: Math.min(20, Math.max(1, options?.limit ?? 8)),
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      const payload: any = await response.json().catch(() => null);
      const durationMs = Date.now() - startedAt;

      if (!response.ok || payload?.success === false) {
        const message = redactSecrets(
          payload?.error || payload?.message || `Alexandria discovery failed with HTTP ${response.status}`
        );
        const classified = classifyErrorStatus(response.status, message);
        recordProviderOutcome({
          provider: 'alexandria',
          status: 'failed',
          durationMs,
          errorCode: classified.code,
        });
        await emitProviderUsage({
          usageStore: this.usageStore,
          requestId: options?.requestId,
          userId: options?.userId,
          accountId: options?.accountId,
          sessionId: options?.sessionId,
          feature: options?.feature || 'alexandria_discovery',
          provider: 'alexandria',
          providerCapability: 'alexandria_discovery',
          endpoint: '/v2/search',
          operation: 'alexandria_discovery',
          startedAtMs: startedAt,
          status: 'failed',
          isFreeCapability: true,
          nativeUsageUnits: { requests: 1, credits: 0 },
          errorCode: classified.code,
          errorMessage: message,
        });
        return {
          success: false,
          tools: [],
          error: {
            code: classified.code,
            message,
            retryable: classified.retryable,
            httpStatus: response.status,
          },
        };
      }

      if (!payload || typeof payload !== 'object') {
        recordProviderOutcome({
          provider: 'alexandria',
          status: 'failed',
          durationMs,
          errorCode: 'CONTRACT_VALIDATION_FAILED',
        });
        await emitProviderUsage({
          usageStore: this.usageStore,
          requestId: options?.requestId,
          userId: options?.userId,
          accountId: options?.accountId,
          sessionId: options?.sessionId,
          feature: options?.feature || 'alexandria_discovery',
          provider: 'alexandria',
          providerCapability: 'alexandria_discovery',
          endpoint: '/v2/search',
          operation: 'alexandria_discovery',
          startedAtMs: startedAt,
          status: 'failed',
          isFreeCapability: true,
          nativeUsageUnits: { requests: 1, credits: 0 },
          errorCode: 'CONTRACT_VALIDATION_FAILED',
          errorMessage: 'Malformed Alexandria discovery response.',
        });
        return {
          success: false,
          tools: [],
          error: {
            code: 'CONTRACT_VALIDATION_FAILED',
            message: 'Malformed Alexandria discovery response: expected JSON object.',
            retryable: false,
          },
        };
      }

      const rawCandidates =
        Array.isArray(payload.tools)
          ? payload.tools
          : Array.isArray(payload.data?.tools)
            ? payload.data.tools
            : Array.isArray(payload.data?.alexandria)
              ? payload.data.alexandria
              : Array.isArray(payload.alexandria)
                ? payload.alexandria
                : null;

      if (!rawCandidates) {
        recordProviderOutcome({
          provider: 'alexandria',
          status: 'failed',
          durationMs,
          errorCode: 'CONTRACT_VALIDATION_FAILED',
        });
        await emitProviderUsage({
          usageStore: this.usageStore,
          requestId: options?.requestId,
          userId: options?.userId,
          accountId: options?.accountId,
          sessionId: options?.sessionId,
          feature: options?.feature || 'alexandria_discovery',
          provider: 'alexandria',
          providerCapability: 'alexandria_discovery',
          endpoint: '/v2/search',
          operation: 'alexandria_discovery',
          startedAtMs: startedAt,
          status: 'failed',
          isFreeCapability: true,
          nativeUsageUnits: { requests: 1, credits: 0 },
          errorCode: 'CONTRACT_VALIDATION_FAILED',
          errorMessage: 'Malformed Alexandria discovery payload: missing tools array.',
        });
        return {
          success: false,
          tools: [],
          error: {
            code: 'CONTRACT_VALIDATION_FAILED',
            message: 'Malformed Alexandria discovery payload: missing tools array.',
            retryable: false,
          },
        };
      }

      const tools: AlexandriaDiscoveredTool[] = [];
      for (const candidate of rawCandidates) {
        const normalized = normalizeDiscoveredTool(candidate);
        if (normalized) {
          tools.push(normalized);
        }
      }

      const status = tools.length > 0 ? 'success' : 'partial';
      recordProviderOutcome({
        provider: 'alexandria',
        status,
        durationMs,
      });

      await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: options?.requestId,
        userId: options?.userId,
        accountId: options?.accountId,
        sessionId: options?.sessionId,
        feature: options?.feature || 'alexandria_discovery',
        provider: 'alexandria',
        providerCapability: 'alexandria_discovery',
        endpoint: '/v2/search',
        operation: 'alexandria_discovery',
        startedAtMs: startedAt,
        status,
        isFreeCapability: true,
        nativeUsageUnits: {
          requests: 1,
          credits: 0,
          resultsCount: tools.length,
        },
      });

      return {
        success: true,
        tools,
      };
    } catch (err: unknown) {
      if (err instanceof UsageStoreUnavailableError) {
        throw err;
      }
      const durationMs = Date.now() - startedAt;
      const errName = err instanceof Error ? err.name : '';
      const safeMessage = redactSecrets(err instanceof Error ? err.message : String(err));
      const isTimeout = errName === 'TimeoutError' || errName === 'AbortError' || /timeout|aborted/i.test(safeMessage);
      const code: RetrievalFailureCode = isTimeout ? 'TIMEOUT' : 'PROVIDER_UNAVAILABLE';
      recordProviderOutcome({ provider: 'alexandria', status: 'failed', durationMs, errorCode: code });
      await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: options?.requestId,
        userId: options?.userId,
        accountId: options?.accountId,
        sessionId: options?.sessionId,
        feature: options?.feature || 'alexandria_discovery',
        provider: 'alexandria',
        providerCapability: 'alexandria_discovery',
        endpoint: '/v2/search',
        operation: 'alexandria_discovery',
        startedAtMs: startedAt,
        status: 'failed',
        isFreeCapability: true,
        nativeUsageUnits: { requests: 1, credits: 0 },
        errorCode: code,
        errorMessage: safeMessage,
      });
      return {
        success: false,
        tools: [],
        error: {
          code,
          message: safeMessage,
          retryable: true,
        },
      };
    }
  }

  /**
   * Executes an Alexandria tool without any application-imposed credit limits, reservations,
   * or duplicate blocks. Enforces schema validation, credentials, timeouts, and full usage metering.
   */
  public async executeTool(params: {
    tool: AlexandriaDiscoveredTool;
    options?: Record<string, unknown>;
    userId?: string;
    accountId?: string;
    sessionId?: string;
    feature?: string;
    requestId?: string;
    timeoutMs?: number;
  }): Promise<WebRetrievalResult> {
    const startedAt = Date.now();
    const retrievedAt = new Date().toISOString();
    const tool = params.tool;
    const toolIdentifier = `${tool.provider}/${tool.capability}`;
    const executionOptions = params.options ?? {};
    const effectiveUserId = (params.userId || 'anonymous').trim() || 'anonymous';
    const effectiveAccountId = (params.accountId || effectiveUserId).trim() || effectiveUserId;
    const effectiveSessionId = (params.sessionId || `session_${Date.now()}`).trim();
    const feature = params.feature || 'alexandria_research';

    // 1. Check API credentials
    const apiKey = this.getApiKey();
    if (!apiKey) {
      await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: params.requestId,
        userId: effectiveUserId,
        accountId: effectiveAccountId,
        sessionId: effectiveSessionId,
        feature,
        provider: 'alexandria',
        providerCapability: toolIdentifier,
        endpoint: '/v2/scrape',
        operation: 'alexandria_execution',
        startedAtMs: startedAt,
        status: 'failed',
        errorCode: 'MISSING_CREDENTIALS',
        errorMessage: 'FIRECRAWL_API_KEY is missing.',
      });
      return {
        url: `alexandria://${toolIdentifier}`,
        content: '',
        provider: 'firecrawl',
        capability: 'retrieval',
        subCapability: 'alexandria_execution',
        status: 'failed',
        retrievedAt,
        error: {
          code: 'MISSING_CREDENTIALS',
          message: 'FIRECRAWL_API_KEY is required to execute Alexandria tools.',
          retryable: false,
        },
      };
    }

    // 2. Validate argument contract against tool inputSchema (no spending limit or unknown-pricing block)
    const contractCheck = inspectAndValidateAlexandriaTool(tool, executionOptions);
    if (!contractCheck.valid) {
      const durationMs = Date.now() - startedAt;
      recordProviderOutcome({
        provider: 'alexandria',
        status: 'failed',
        durationMs,
        errorCode: contractCheck.code,
      });
      const usageAttribution = await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: params.requestId,
        userId: effectiveUserId,
        accountId: effectiveAccountId,
        sessionId: effectiveSessionId,
        feature,
        provider: 'alexandria',
        providerCapability: toolIdentifier,
        endpoint: '/v2/scrape',
        operation: 'alexandria_execution',
        startedAtMs: startedAt,
        status: 'failed',
        errorCode: contractCheck.code,
        errorMessage: contractCheck.error,
      });
      return {
        url: `alexandria://${toolIdentifier}`,
        title: tool.description,
        content: '',
        provider: 'firecrawl',
        capability: 'retrieval',
        subCapability: 'alexandria_execution',
        status: 'failed',
        retrievedAt,
        usageAttribution,
        provenance: {
          origin: 'specialized_connector',
          retrievedAt,
          provider: 'firecrawl',
          capability: 'retrieval',
          subCapability: 'alexandria_execution',
          toolIdentifier,
          toolDescription: tool.description,
          pricing: tool.pricing,
          usageAttribution,
          sourceVerified: false,
        },
        error: {
          code: contractCheck.code,
          message: contractCheck.error || 'Alexandria tool contract validation failed.',
          retryable: false,
        },
      };
    }

    const timeoutMs = params.timeoutMs ?? DEFAULT_ALEXANDRIA_TIMEOUT_MS;

    await ensureUsageAccountingReady(this.usageStore);

    try {
      const response = await this.fetchFn(FIRECRAWL_V2_SCRAPE_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          alexandria: {
            provider: tool.provider,
            capability: tool.capability,
            options: executionOptions,
          },
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      const payload: any = await response.json().catch(() => ({}));
      const durationMs = Date.now() - startedAt;
      const { confirmedCredits, isProviderConfirmed, providerReportedCostUsd } =
        extractProviderConfirmedCredits(payload);

      if (!response.ok || payload?.success === false) {
        const message = redactSecrets(
          payload?.error || payload?.message || `Alexandria execution failed with HTTP ${response.status}`
        );
        const classified = classifyErrorStatus(response.status, message);
        const reportedCredits = confirmedCredits ?? 0;

        if (reportedCredits > 0) {
          recordAlexandriaExecution(reportedCredits);
        }

        recordProviderOutcome({
          provider: 'alexandria',
          status: 'failed',
          durationMs,
          errorCode: classified.code,
        });

        const usageAttribution = await emitProviderUsage({
          usageStore: this.usageStore,
          requestId: params.requestId,
          userId: effectiveUserId,
          accountId: effectiveAccountId,
          sessionId: effectiveSessionId,
          feature,
          provider: 'alexandria',
          providerCapability: toolIdentifier,
          endpoint: '/v2/scrape',
          operation: 'alexandria_execution',
          startedAtMs: startedAt,
          status: 'failed',
          nativeUsageUnits: {
            requests: 1,
            credits: isProviderConfirmed ? reportedCredits : undefined,
            estimatedCredits: tool.pricing.credits,
            confirmedCredits,
          },
          providerReportedCostUsd,
          errorCode: classified.code,
          errorMessage: message,
          metadata: {
            httpStatus: response.status,
            isProviderConfirmed,
          },
        });

        logWebEvent({
          level: 'warn',
          stage: 'alexandria_execute',
          provider: 'alexandria',
          capability: 'specialized',
          status: 'failed',
          durationMs,
          userId: effectiveUserId,
          accountId: effectiveAccountId,
          sessionId: effectiveSessionId,
          toolIdentifier,
          billingStatus: usageAttribution?.billingStatus,
          failureCode: classified.code,
          message,
        });

        return {
          url: `alexandria://${toolIdentifier}`,
          title: tool.description,
          content: '',
          provider: 'firecrawl',
          capability: 'retrieval',
          subCapability: 'alexandria_execution',
          status: 'failed',
          retrievedAt,
          usageAttribution,
          provenance: {
            origin: 'specialized_connector',
            retrievedAt,
            provider: 'firecrawl',
            capability: 'retrieval',
            subCapability: 'alexandria_execution',
            toolIdentifier,
            toolDescription: tool.description,
            pricing: tool.pricing,
            usageAttribution,
            sourceVerified: false,
            limitations: [
              isProviderConfirmed && reportedCredits > 0
                ? `Provider execution failed after reporting ${reportedCredits} credit(s) consumed.`
                : `Provider execution failed (${classified.code}) without confirmed billing charges.`,
            ],
          },
          error: {
            code: classified.code,
            message,
            retryable: classified.retryable,
            httpStatus: response.status,
          },
        };
      }

      const alexandriaData =
        payload?.result?.alexandria ??
        payload?.data?.alexandria ??
        payload?.alexandria ??
        payload?.data ??
        payload;

      const serialized =
        typeof alexandriaData === 'string' ? alexandriaData : JSON.stringify(alexandriaData, null, 2);
      const isEmpty = !serialized || serialized === '{}' || serialized === '[]';
      const outcomeStatus: WebRetrievalResult['status'] = isEmpty ? 'partial' : 'success';

      const effectiveCredits = confirmedCredits ?? tool.pricing.credits ?? tool.pricing.estimatedCredits;
      if (typeof effectiveCredits === 'number' && effectiveCredits > 0) {
        recordAlexandriaExecution(effectiveCredits);
      } else {
        recordAlexandriaExecution(0);
      }

      const isFreeCapability =
        tool.pricing.isFree === true ||
        (confirmedCredits === 0 && isProviderConfirmed);

      const usageAttribution = await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: params.requestId,
        userId: effectiveUserId,
        accountId: effectiveAccountId,
        sessionId: effectiveSessionId,
        feature,
        provider: 'alexandria',
        providerCapability: toolIdentifier,
        endpoint: '/v2/scrape',
        operation: 'alexandria_execution',
        startedAtMs: startedAt,
        status: outcomeStatus,
        isFreeCapability,
        nativeUsageUnits: {
          requests: 1,
          credits: effectiveCredits,
          estimatedCredits: tool.pricing.credits,
          confirmedCredits,
        },
        providerReportedCostUsd,
        metadata: {
          isProviderConfirmed,
          toolPricingKnown: tool.pricing.known,
        },
      });

      logWebEvent({
        level: 'info',
        stage: 'alexandria_execute',
        provider: 'alexandria',
        capability: 'specialized',
        status: outcomeStatus,
        durationMs,
        userId: effectiveUserId,
        accountId: effectiveAccountId,
        sessionId: effectiveSessionId,
        toolIdentifier,
        billingStatus: usageAttribution?.billingStatus,
        message: `Executed ${toolIdentifier} (${usageAttribution?.billingStatus ?? 'metered'}: credits=${effectiveCredits ?? 'unknown'})`,
      });

      if (isEmpty) {
        recordProviderOutcome({
          provider: 'alexandria',
          status: 'partial',
          durationMs,
        });
        const emptyLimitations = ['Alexandria connector returned no records for the specified options.'];
        if (!isProviderConfirmed) {
          emptyLimitations.push('Provider response omitted explicit credit usage metadata.');
        }
        return {
          url: `alexandria://${toolIdentifier}`,
          title: tool.description,
          content: '',
          provider: 'firecrawl',
          capability: 'retrieval',
          subCapability: 'alexandria_execution',
          status: 'partial',
          retrievedAt,
          usageAttribution,
          metadata: {
            toolIdentifier,
            creditsCost: effectiveCredits,
            isProviderConfirmed,
            optionsUsed: executionOptions,
          },
          provenance: {
            origin: 'specialized_connector',
            retrievedAt,
            provider: 'firecrawl',
            capability: 'retrieval',
            subCapability: 'alexandria_execution',
            toolIdentifier,
            toolDescription: tool.description,
            pricing: { ...tool.pricing, credits: effectiveCredits },
            usageAttribution,
            sourceVerified: false,
            limitations: emptyLimitations,
          },
        };
      }

      const inspected = inspectAndBoundUntrustedContent(serialized);
      const extractedSources = extractSourceUrls(alexandriaData, toolIdentifier);
      const limitations: string[] = [];
      if (extractedSources.length === 0) {
        limitations.push(
          `Data originated from Alexandria specialized connector "${toolIdentifier}" without direct per-item source URLs.`
        );
      }
      if (!isProviderConfirmed) {
        limitations.push(
          'Provider response did not include explicit credit consumption; native credit figure reflects catalog metadata or remains unconfirmed.'
        );
      }
      if (inspected.truncated) {
        limitations.push('Alexandria connector response exceeded server size cap and was safely truncated.');
      }

      recordProviderOutcome({ provider: 'alexandria', status: 'success', durationMs });

      return {
        url: extractedSources[0]?.url || `alexandria://${toolIdentifier}`,
        title: tool.description,
        content: inspected.content,
        contentType: 'application/json',
        provider: 'firecrawl',
        capability: 'retrieval',
        subCapability: 'alexandria_execution',
        status: 'success',
        retrievedAt,
        usageAttribution,
        metadata: {
          toolIdentifier,
          provider: tool.provider,
          capability: tool.capability,
          creditsCost: effectiveCredits,
          isProviderConfirmed,
          optionsUsed: executionOptions,
          structuredData: alexandriaData,
        },
        sources: extractedSources,
        provenance: {
          origin: 'specialized_connector',
          retrievedFromUrl: extractedSources[0]?.url,
          retrievedAt,
          provider: 'firecrawl',
          capability: 'retrieval',
          subCapability: 'alexandria_execution',
          toolIdentifier,
          toolDescription: tool.description,
          pricing: {
            ...tool.pricing,
            credits: effectiveCredits,
          },
          usageAttribution,
          sourceVerified: extractedSources.length > 0,
          untrustedInputTagged: true,
          promptInjectionSignals:
            inspected.promptInjectionSignals.length > 0 ? inspected.promptInjectionSignals : undefined,
          limitations: limitations.length > 0 ? limitations : undefined,
        },
      };
    } catch (err: unknown) {
      if (err instanceof UsageStoreUnavailableError) {
        throw err;
      }
      const durationMs = Date.now() - startedAt;
      const errName = err instanceof Error ? err.name : '';
      const safeMessage = redactSecrets(err instanceof Error ? err.message : String(err));
      const isTimeout = errName === 'TimeoutError' || errName === 'AbortError' || /timeout|aborted/i.test(safeMessage);
      const code: RetrievalFailureCode = isTimeout ? 'TIMEOUT' : 'PROVIDER_UNAVAILABLE';

      const usageAttribution = await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: params.requestId,
        userId: effectiveUserId,
        accountId: effectiveAccountId,
        sessionId: effectiveSessionId,
        feature,
        provider: 'alexandria',
        providerCapability: toolIdentifier,
        endpoint: '/v2/scrape',
        operation: 'alexandria_execution',
        startedAtMs: startedAt,
        status: 'failed',
        errorCode: code,
        errorMessage: safeMessage,
      });

      recordProviderOutcome({ provider: 'alexandria', status: 'failed', durationMs, errorCode: code });
      logWebEvent({
        level: 'warn',
        stage: 'alexandria_execute',
        provider: 'alexandria',
        capability: 'specialized',
        status: 'failed',
        durationMs,
        userId: effectiveUserId,
        accountId: effectiveAccountId,
        sessionId: effectiveSessionId,
        toolIdentifier,
        billingStatus: usageAttribution?.billingStatus,
        failureCode: code,
        message: safeMessage,
      });

      return {
        url: `alexandria://${toolIdentifier}`,
        title: tool.description,
        content: '',
        provider: 'firecrawl',
        capability: 'retrieval',
        subCapability: 'alexandria_execution',
        status: 'failed',
        retrievedAt,
        usageAttribution,
        error: {
          code,
          message: safeMessage,
          retryable: true,
        },
      };
    }
  }

  /**
   * End-to-end unrestricted discovery -> contract inspection -> execution + usage metering workflow.
   */
  public async discoverAndExecute(request: WebRetrievalRequest): Promise<WebRetrievalResult> {
    const retrievedAt = new Date().toISOString();
    const discoveryQuery =
      request.query?.trim() ||
      (request.alexandriaTool
        ? `${request.alexandriaTool.provider} ${request.alexandriaTool.capability}`
        : '');

    const discovery = await this.discoverTools(discoveryQuery, {
      toolDetail: 'full',
      limit: 8,
      timeoutMs: request.timeoutMs,
      userId: request.userId,
      accountId: request.accountId,
      sessionId: request.sessionId,
      feature: request.feature || 'alexandria_discovery',
      requestId: request.requestId,
    });

    if (!discovery.success) {
      return {
        url: '',
        content: '',
        provider: 'firecrawl',
        capability: 'retrieval',
        subCapability: 'alexandria_discovery',
        status: 'failed',
        retrievedAt,
        error: discovery.error,
      };
    }

    if (discovery.tools.length === 0) {
      return {
        url: '',
        content: '',
        provider: 'firecrawl',
        capability: 'retrieval',
        subCapability: 'alexandria_discovery',
        status: 'partial',
        retrievedAt,
        provenance: {
          origin: 'specialized_connector',
          retrievedAt,
          provider: 'firecrawl',
          capability: 'retrieval',
          subCapability: 'alexandria_discovery',
          sourceVerified: false,
          limitations: ['No matching Firecrawl Alexandria tool found for this request.'],
        },
        error: {
          code: 'INSUFFICIENT_CONTENT',
          message: 'No matching Firecrawl Alexandria tool found for this request.',
          retryable: false,
        },
      };
    }

    let selectedTool = discovery.tools[0];
    if (request.alexandriaTool) {
      const exactMatch = discovery.tools.find(
        (t) =>
          t.provider.toLowerCase() === request.alexandriaTool!.provider.toLowerCase() &&
          t.capability.toLowerCase() === request.alexandriaTool!.capability.toLowerCase()
      );
      if (!exactMatch) {
        return {
          url: '',
          content: '',
          provider: 'firecrawl',
          capability: 'retrieval',
          subCapability: 'alexandria_discovery',
          status: 'failed',
          retrievedAt,
          error: {
            code: 'CONTRACT_VALIDATION_FAILED',
            message: `Requested Alexandria tool "${request.alexandriaTool.provider}/${request.alexandriaTool.capability}" was not returned during live contract inspection.`,
            retryable: false,
          },
        };
      }
      selectedTool = exactMatch;
    } else {
      // Prefer known-free / lowest-cost tools when automatically picking, without ever blocking higher-cost tools
      selectedTool = [...discovery.tools].sort((a, b) => {
        if (a.pricing.isFree && !b.pricing.isFree) return -1;
        if (!a.pricing.isFree && b.pricing.isFree) return 1;
        if (a.pricing.known && !b.pricing.known) return -1;
        if (!a.pricing.known && b.pricing.known) return 1;
        return (a.pricing.credits ?? 999) - (b.pricing.credits ?? 999);
      })[0];
    }

    const options =
      request.alexandriaTool?.options ?? buildDefaultOptionsFromContract(selectedTool, discoveryQuery);

    const result = await this.executeTool({
      tool: selectedTool,
      options,
      userId: request.userId,
      accountId: request.accountId,
      sessionId: request.sessionId,
      feature: request.feature || 'alexandria_research',
      requestId: request.requestId,
      timeoutMs: request.timeoutMs,
    });

    return {
      ...result,
      metadata: {
        ...(result.metadata || {}),
        discoveredToolsCount: discovery.tools.length,
        discoveredTools: discovery.tools.map((t) => ({
          provider: t.provider,
          capability: t.capability,
          description: t.description,
          pricing: t.pricing,
        })),
      },
    };
  }
}
