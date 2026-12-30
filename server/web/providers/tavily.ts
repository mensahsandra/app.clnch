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

export const TAVILY_SEARCH_ENDPOINT = 'https://api.tavily.com/search';
const DEFAULT_TAVILY_TIMEOUT_MS = 18_000;

export interface TavilyAdapterDeps {
  fetchFn?: FetchLike;
  getApiKey?: () => string | null;
  usageStore?: UsageLedgerStore;
}

function classifyHttpError(status: number, message: string): {
  code: RetrievalFailureCode;
  retryable: boolean;
} {
  if (status === 402 || /insufficient credits|payment required|quota exceeded/i.test(message)) {
    return { code: 'QUOTA_EXCEEDED', retryable: false };
  }
  if (status === 401 || status === 403) return { code: 'AUTH_ERROR', retryable: false };
  if (status === 429) return { code: 'RATE_LIMIT', retryable: false };
  if (status === 400 || status === 422) return { code: 'INVALID_REQUEST', retryable: false };
  if (status === 408 || status === 504) return { code: 'TIMEOUT', retryable: true };
  if (status >= 500) return { code: 'PROVIDER_UNAVAILABLE', retryable: true };
  if (/timeout|aborted/i.test(message)) return { code: 'TIMEOUT', retryable: true };
  return { code: 'PROVIDER_UNAVAILABLE', retryable: false };
}

export class TavilyDiscoveryAdapter implements WebProviderAdapter {
  public readonly id = 'tavily' as const;
  public readonly capability = 'discovery' as const;
  private readonly fetchFn: FetchLike;
  private readonly getApiKey: () => string | null;
  private readonly usageStore?: UsageLedgerStore;

  constructor(deps?: TavilyAdapterDeps) {
    this.fetchFn = deps?.fetchFn ?? fetch;
    this.getApiKey = deps?.getApiKey ?? (() => process.env.TAVILY_API_KEY?.trim() || null);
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
    const searchDepth: 'basic' | 'advanced' = request.searchDepth === 'advanced' ? 'advanced' : 'basic';

    if (!query) {
      return {
        url: '',
        content: '',
        provider: 'tavily',
        capability: 'discovery',
        subCapability: 'general_discovery',
        status: 'failed',
        retrievedAt,
        error: {
          code: 'INVALID_REQUEST',
          message: 'A search query is required for Tavily web discovery.',
          retryable: false,
        },
      };
    }

    const apiKey = this.getApiKey();
    if (!apiKey) {
      const durationMs = Date.now() - startedAt;
      recordProviderOutcome({
        provider: 'tavily',
        status: 'failed',
        durationMs,
        errorCode: 'MISSING_CREDENTIALS',
      });
      return {
        url: '',
        content: '',
        provider: 'tavily',
        capability: 'discovery',
        subCapability: 'general_discovery',
        status: 'failed',
        retrievedAt,
        error: {
          code: 'MISSING_CREDENTIALS',
          message: 'TAVILY_API_KEY is not configured in the server environment.',
          retryable: false,
        },
      };
    }

    const timeoutMs = request.timeoutMs ?? DEFAULT_TAVILY_TIMEOUT_MS;
    const maxResults = Math.min(10, Math.max(1, request.maxResults ?? 5));

    await ensureUsageAccountingReady(this.usageStore);

    try {
      const body: Record<string, unknown> = {
        query,
        search_depth: searchDepth,
        topic: request.topic ?? 'general',
        max_results: maxResults,
        include_answer: false,
        include_raw_content: false,
      };
      if (Array.isArray(request.includeDomains) && request.includeDomains.length > 0) {
        body.include_domains = request.includeDomains;
      }
      if (Array.isArray(request.excludeDomains) && request.excludeDomains.length > 0) {
        body.exclude_domains = request.excludeDomains;
      }

      const response = await this.fetchFn(TAVILY_SEARCH_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });

      const payload: Record<string, any> = await response.json().catch(() => ({}));
      const durationMs = Date.now() - startedAt;
      const reportedCredits = extractNumericField(payload, [
        'usage.credits',
        'credits',
        'credits_used',
        'creditsUsed',
      ]);
      const reportedCostUsd = extractNumericField(payload, ['costUsd', 'cost_usd', 'usage.cost_usd']);

      if (!response.ok) {
        const message = redactSecrets(
          payload?.detail?.error ||
            payload?.error ||
            payload?.message ||
            `Tavily search failed with HTTP ${response.status}`
        );
        const classified = classifyHttpError(response.status, String(message));
        recordProviderOutcome({
          provider: 'tavily',
          status: 'failed',
          durationMs,
          errorCode: classified.code,
        });
        const usageAttribution = await emitProviderUsage({
          usageStore: this.usageStore,
          requestId: request.requestId,
          userId: request.userId,
          accountId: request.accountId,
          sessionId: request.sessionId,
          feature,
          provider: 'tavily',
          providerCapability: 'general_discovery',
          endpoint: '/search',
          operation: 'general_discovery',
          startedAtMs: startedAt,
          status: 'failed',
          retryCount,
          nativeUsageUnits: {
            requests: 1,
            searchDepth,
            credits: reportedCredits,
            confirmedCredits: reportedCredits ?? null,
          },
          providerReportedCostUsd: reportedCostUsd ?? null,
          errorCode: classified.code,
          errorMessage: String(message),
          metadata: { httpStatus: response.status, searchDepth },
        });
        logWebEvent({
          level: 'warn',
          stage: 'provider_execute',
          provider: 'tavily',
          capability: 'discovery',
          status: 'failed',
          durationMs,
          failureCode: classified.code,
          message: String(message),
        });

        return {
          url: '',
          content: '',
          provider: 'tavily',
          capability: 'discovery',
          subCapability: 'general_discovery',
          status: 'failed',
          retrievedAt,
          usageAttribution,
          error: {
            code: classified.code,
            message: String(message),
            retryable: classified.retryable,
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
          snippet: typeof r.content === 'string' ? r.content : undefined,
          publishedDate: typeof r.published_date === 'string' ? r.published_date : undefined,
          score: typeof r.score === 'number' ? r.score : undefined,
          provider: 'tavily',
        }));

      const estimatedTavilyCredits = reportedCredits ?? (searchDepth === 'advanced' ? 2 : 1);

      if (sources.length === 0) {
        recordProviderOutcome({ provider: 'tavily', status: 'partial', durationMs });
        const usageAttribution = await emitProviderUsage({
          usageStore: this.usageStore,
          requestId: request.requestId,
          userId: request.userId,
          accountId: request.accountId,
          sessionId: request.sessionId,
          feature,
          provider: 'tavily',
          providerCapability: 'general_discovery',
          endpoint: '/search',
          operation: 'general_discovery',
          startedAtMs: startedAt,
          status: 'partial',
          retryCount,
          nativeUsageUnits: {
            requests: 1,
            searchDepth,
            credits: estimatedTavilyCredits,
            confirmedCredits: reportedCredits ?? null,
            resultsCount: 0,
          },
          providerReportedCostUsd: reportedCostUsd ?? null,
        });
        return {
          url: '',
          title: `Web Discovery: ${query}`,
          content: '',
          provider: 'tavily',
          capability: 'discovery',
          subCapability: 'general_discovery',
          status: 'partial',
          retrievedAt,
          usageAttribution,
          sources: [],
          metadata: {
            query,
            searchDepth,
            requestId: payload?.request_id,
            responseTime: payload?.response_time,
          },
          provenance: {
            origin: 'provider_extraction',
            retrievedAt,
            provider: 'tavily',
            capability: 'discovery',
            subCapability: 'general_discovery',
            usageAttribution,
            sourceVerified: false,
            limitations: ['Tavily returned zero matching sources for this query.'],
          },
        };
      }

      const formatted = sources
        .map((s, idx) => {
          const header = `[${idx + 1}] ${s.title || s.url}\nURL: ${s.url}`;
          const dateLine = s.publishedDate ? `\nPublished: ${s.publishedDate}` : '';
          const snippetLine = s.snippet ? `\nSnippet: ${s.snippet}` : '';
          return `${header}${dateLine}${snippetLine}`;
        })
        .join('\n\n');

      const inspected = inspectAndBoundUntrustedContent(formatted);
      recordProviderOutcome({ provider: 'tavily', status: 'success', durationMs });
      const usageAttribution = await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: request.requestId,
        userId: request.userId,
        accountId: request.accountId,
        sessionId: request.sessionId,
        feature,
        provider: 'tavily',
        providerCapability: 'general_discovery',
        endpoint: '/search',
        operation: 'general_discovery',
        startedAtMs: startedAt,
        status: 'success',
        retryCount,
        nativeUsageUnits: {
          requests: 1,
          searchDepth,
          credits: estimatedTavilyCredits,
          confirmedCredits: reportedCredits ?? null,
          resultsCount: sources.length,
        },
        providerReportedCostUsd: reportedCostUsd ?? null,
      });

      logWebEvent({
        level: 'info',
        stage: 'provider_execute',
        provider: 'tavily',
        capability: 'discovery',
        status: 'success',
        durationMs,
        userId: request.userId,
        accountId: request.accountId,
        sessionId: request.sessionId,
        billingStatus: usageAttribution?.billingStatus,
        message: `Tavily discovered ${sources.length} sources`,
      });

      return {
        url: sources[0].url,
        title: `Web Discovery: ${query}`,
        content: inspected.content,
        contentType: 'text/markdown',
        provider: 'tavily',
        capability: 'discovery',
        subCapability: 'general_discovery',
        status: 'success',
        retrievedAt,
        usageAttribution,
        metadata: {
          query,
          searchDepth,
          resultCount: sources.length,
          requestId: payload?.request_id,
          responseTime: payload?.response_time,
        },
        sources,
        provenance: {
          origin: 'provider_extraction',
          retrievedFromUrl: sources[0].url,
          retrievedAt,
          provider: 'tavily',
          capability: 'discovery',
          subCapability: 'general_discovery',
          usageAttribution,
          sourceVerified: true,
          untrustedInputTagged: true,
          promptInjectionSignals:
            inspected.promptInjectionSignals.length > 0 ? inspected.promptInjectionSignals : undefined,
          limitations: [
            'Search snippets returned by Tavily Web Discovery; deep verification requires primary-source retrieval.',
          ],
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
      recordProviderOutcome({ provider: 'tavily', status: 'failed', durationMs, errorCode: code });
      const usageAttribution = await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: request.requestId,
        userId: request.userId,
        accountId: request.accountId,
        sessionId: request.sessionId,
        feature,
        provider: 'tavily',
        providerCapability: 'general_discovery',
        endpoint: '/search',
        operation: 'general_discovery',
        startedAtMs: startedAt,
        status: 'failed',
        retryCount,
        nativeUsageUnits: { requests: 1, searchDepth },
        errorCode: code,
        errorMessage: safeMessage,
      });
      return {
        url: '',
        content: '',
        provider: 'tavily',
        capability: 'discovery',
        subCapability: 'general_discovery',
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
