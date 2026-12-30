import { UsageStoreUnavailableError, type UsageLedgerStore } from '../../usage';
import { inspectAndBoundUntrustedContent, redactSecrets } from '../security';
import { logWebEvent, recordProviderOutcome } from '../health';
import { emitProviderUsage, ensureUsageAccountingReady, extractNumericField } from '../usage-hook';
import type {
  FetchLike,
  RetrievalFailureCode,
  WebProviderAdapter,
  WebRetrievalRequest,
  WebRetrievalResult,
  WebSourceReference,
} from '../types';

export const EXA_SEARCH_ENDPOINT = 'https://api.exa.ai/search';
const DEFAULT_EXA_TIMEOUT_MS = 18_000;

export interface ExaAdapterDeps {
  fetchFn?: FetchLike;
  getApiKey?: () => string | null;
  usageStore?: UsageLedgerStore;
}

export class ExaDiscoveryAdapter implements WebProviderAdapter {
  public readonly id = 'exa' as const;
  public readonly capability = 'discovery' as const;
  private readonly fetchFn: FetchLike;
  private readonly getApiKey: () => string | null;
  private readonly usageStore?: UsageLedgerStore;

  constructor(deps?: ExaAdapterDeps) {
    this.fetchFn = deps?.fetchFn ?? fetch;
    this.getApiKey = deps?.getApiKey ?? (() => process.env.EXA_API_KEY?.trim() || null);
    this.usageStore = deps?.usageStore;
  }

  public isConfigured(): boolean {
    return Boolean(this.getApiKey());
  }

  public async execute(
    request: WebRetrievalRequest,
    meta?: { retryCount?: number }
  ): Promise<WebRetrievalResult> {
    const startedAt = Date.now();
    const retrievedAt = new Date().toISOString();
    const query = request.query?.trim() || '';
    const feature = request.feature || 'web_research';
    const retryCount = meta?.retryCount ?? 0;

    if (!query) {
      return {
        url: '',
        content: '',
        provider: 'exa',
        capability: 'discovery',
        subCapability: 'semantic_discovery',
        status: 'failed',
        retrievedAt,
        error: {
          code: 'INVALID_REQUEST',
          message: 'A search query is required for Exa semantic discovery.',
          retryable: false,
        },
      };
    }

    const apiKey = this.getApiKey();
    if (!apiKey) {
      const durationMs = Date.now() - startedAt;
      recordProviderOutcome({
        provider: 'exa',
        status: 'failed',
        durationMs,
        errorCode: 'MISSING_CREDENTIALS',
      });
      return {
        url: '',
        content: '',
        provider: 'exa',
        capability: 'discovery',
        subCapability: 'semantic_discovery',
        status: 'failed',
        retrievedAt,
        error: {
          code: 'MISSING_CREDENTIALS',
          message: 'EXA_API_KEY is not configured (optional provider).',
          retryable: false,
        },
      };
    }

    const timeoutMs = request.timeoutMs ?? DEFAULT_EXA_TIMEOUT_MS;
    const numResults = Math.min(10, Math.max(1, request.maxResults ?? 5));

    await ensureUsageAccountingReady(this.usageStore);

    try {
      const body: Record<string, unknown> = {
        query,
        type: 'auto',
        numResults,
        contents: {
          highlights: true,
          text: false,
        },
      };
      if (Array.isArray(request.includeDomains) && request.includeDomains.length > 0) {
        body.includeDomains = request.includeDomains;
      }
      if (Array.isArray(request.excludeDomains) && request.excludeDomains.length > 0) {
        body.excludeDomains = request.excludeDomains;
      }

      const response = await this.fetchFn(EXA_SEARCH_ENDPOINT, {
        method: 'POST',
        headers: {
          'x-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });

      const payload: Record<string, any> = await response.json().catch(() => ({}));
      const durationMs = Date.now() - startedAt;
      const reportedCostUsd = extractNumericField(payload, ['costDollars.total', 'costUsd', 'cost_usd']);

      if (!response.ok) {
        const message = redactSecrets(
          payload?.error || payload?.message || `Exa search failed with HTTP ${response.status}`
        );
        const code: RetrievalFailureCode =
          response.status === 402
            ? 'QUOTA_EXCEEDED'
            : response.status === 401 || response.status === 403
              ? 'AUTH_ERROR'
              : response.status === 429
                ? 'RATE_LIMIT'
                : response.status >= 500
                  ? 'PROVIDER_UNAVAILABLE'
                  : 'INVALID_REQUEST';

        recordProviderOutcome({ provider: 'exa', status: 'failed', durationMs, errorCode: code });
        const usageAttribution = await emitProviderUsage({
          usageStore: this.usageStore,
          requestId: request.requestId,
          userId: request.userId,
          accountId: request.accountId,
          sessionId: request.sessionId,
          feature,
          provider: 'exa',
          providerCapability: 'semantic_discovery',
          endpoint: '/search',
          operation: 'semantic_discovery',
          startedAtMs: startedAt,
          status: 'failed',
          retryCount,
          providerReportedCostUsd: reportedCostUsd ?? null,
          errorCode: code,
          errorMessage: String(message),
        });
        return {
          url: '',
          content: '',
          provider: 'exa',
          capability: 'discovery',
          subCapability: 'semantic_discovery',
          status: 'failed',
          retrievedAt,
          usageAttribution,
          error: {
            code,
            message: String(message),
            retryable: code === 'PROVIDER_UNAVAILABLE',
            httpStatus: response.status,
          },
        };
      }

      const rawResults = Array.isArray(payload?.results) ? payload.results : [];
      const sources: WebSourceReference[] = rawResults
        .filter((r: any) => r && typeof r.url === 'string')
        .map((r: any) => ({
          url: String(r.url),
          title: typeof r.title === 'string' ? r.title : undefined,
          snippet: Array.isArray(r.highlights)
            ? r.highlights.join(' ... ').slice(0, 350)
            : typeof r.text === 'string'
              ? r.text.slice(0, 350)
              : undefined,
          publishedDate: typeof r.publishedDate === 'string' ? r.publishedDate : undefined,
          score: typeof r.score === 'number' ? r.score : undefined,
          provider: 'exa',
        }));

      if (sources.length === 0) {
        recordProviderOutcome({ provider: 'exa', status: 'partial', durationMs });
        const usageAttribution = await emitProviderUsage({
          usageStore: this.usageStore,
          requestId: request.requestId,
          userId: request.userId,
          accountId: request.accountId,
          sessionId: request.sessionId,
          feature,
          provider: 'exa',
          providerCapability: 'semantic_discovery',
          endpoint: '/search',
          operation: 'semantic_discovery',
          startedAtMs: startedAt,
          status: 'partial',
          retryCount,
          nativeUsageUnits: { requests: 1, resultsCount: 0 },
          providerReportedCostUsd: reportedCostUsd ?? null,
        });
        return {
          url: '',
          title: `Semantic Discovery: ${query}`,
          content: '',
          provider: 'exa',
          capability: 'discovery',
          subCapability: 'semantic_discovery',
          status: 'partial',
          retrievedAt,
          usageAttribution,
          sources: [],
          provenance: {
            origin: 'provider_extraction',
            retrievedAt,
            provider: 'exa',
            capability: 'discovery',
            subCapability: 'semantic_discovery',
            usageAttribution,
            sourceVerified: false,
            limitations: ['Exa returned zero semantic matches for this query.'],
          },
        };
      }

      const formatted = sources
        .map((s, idx) => `[${idx + 1}] ${s.title || s.url}\nURL: ${s.url}${s.snippet ? `\nHighlights: ${s.snippet}` : ''}`)
        .join('\n\n');

      const inspected = inspectAndBoundUntrustedContent(formatted);
      recordProviderOutcome({ provider: 'exa', status: 'success', durationMs });
      const usageAttribution = await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: request.requestId,
        userId: request.userId,
        accountId: request.accountId,
        sessionId: request.sessionId,
        feature,
        provider: 'exa',
        providerCapability: 'semantic_discovery',
        endpoint: '/search',
        operation: 'semantic_discovery',
        startedAtMs: startedAt,
        status: 'success',
        retryCount,
        nativeUsageUnits: { requests: 1, resultsCount: sources.length },
        providerReportedCostUsd: reportedCostUsd ?? null,
      });

      logWebEvent({
        level: 'info',
        stage: 'provider_execute',
        provider: 'exa',
        capability: 'discovery',
        status: 'success',
        durationMs,
        message: `Exa discovered ${sources.length} semantic sources`,
      });

      return {
        url: sources[0].url,
        title: `Semantic Discovery: ${query}`,
        content: inspected.content,
        contentType: 'text/markdown',
        provider: 'exa',
        capability: 'discovery',
        subCapability: 'semantic_discovery',
        status: 'success',
        retrievedAt,
        usageAttribution,
        metadata: {
          query,
          requestId: payload?.requestId,
          resolvedSearchType: payload?.resolvedSearchType,
          resultCount: sources.length,
        },
        sources,
        provenance: {
          origin: 'provider_extraction',
          retrievedFromUrl: sources[0].url,
          retrievedAt,
          provider: 'exa',
          capability: 'discovery',
          subCapability: 'semantic_discovery',
          usageAttribution,
          sourceVerified: true,
          untrustedInputTagged: true,
          promptInjectionSignals:
            inspected.promptInjectionSignals.length > 0 ? inspected.promptInjectionSignals : undefined,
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
      recordProviderOutcome({ provider: 'exa', status: 'failed', durationMs, errorCode: code });
      const usageAttribution = await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: request.requestId,
        userId: request.userId,
        accountId: request.accountId,
        sessionId: request.sessionId,
        feature,
        provider: 'exa',
        providerCapability: 'semantic_discovery',
        endpoint: '/search',
        operation: 'semantic_discovery',
        startedAtMs: startedAt,
        status: 'failed',
        retryCount,
        errorCode: code,
        errorMessage: safeMessage,
      });
      return {
        url: '',
        content: '',
        provider: 'exa',
        capability: 'discovery',
        subCapability: 'semantic_discovery',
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
}
