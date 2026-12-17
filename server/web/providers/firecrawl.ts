import { UsageStoreUnavailableError, type UsageLedgerStore } from '../../usage';
import {
  inspectAndBoundUntrustedContent,
  redactSecrets,
  validateTargetUrl,
  verifyPublicDnsResolution,
} from '../security';
import { logWebEvent, recordProviderOutcome } from '../health';
import { emitProviderUsage, ensureUsageAccountingReady, extractNumericField } from '../usage-hook';
import type {
  FetchLike,
  RetrievalFailureCode,
  WebProviderAdapter,
  WebRetrievalRequest,
  WebRetrievalResult,
} from '../types';

export const FIRECRAWL_V2_SCRAPE_ENDPOINT = 'https://api.firecrawl.dev/v2/scrape';
const DEFAULT_FIRECRAWL_TIMEOUT_MS = 25_000;

export interface FirecrawlAdapterDeps {
  fetchFn?: FetchLike;
  getApiKey?: () => string | null;
  dnsLookupFn?: Parameters<typeof verifyPublicDnsResolution>[1];
  usageStore?: UsageLedgerStore;
}

function classifyHttpFailure(status: number, message: string): {
  code: RetrievalFailureCode;
  retryable: boolean;
} {
  if (status === 402 || /insufficient credits|payment required|quota exceeded/i.test(message)) {
    return { code: 'QUOTA_EXCEEDED', retryable: false };
  }
  if (status === 401 || status === 403) {
    return { code: 'AUTH_ERROR', retryable: false };
  }
  if (status === 429) {
    return { code: 'RATE_LIMIT', retryable: false };
  }
  if (status === 400 || status === 422) {
    return { code: 'INVALID_REQUEST', retryable: false };
  }
  if (status === 408 || status === 504) {
    return { code: 'TIMEOUT', retryable: true };
  }
  if (status >= 500) {
    return { code: 'PROVIDER_UNAVAILABLE', retryable: true };
  }
  if (/timeout|timed out/i.test(message)) {
    return { code: 'TIMEOUT', retryable: true };
  }
  return { code: 'PROVIDER_UNAVAILABLE', retryable: false };
}

export class FirecrawlV2Adapter implements WebProviderAdapter {
  public readonly id = 'firecrawl' as const;
  public readonly capability = 'retrieval' as const;
  private readonly fetchFn: FetchLike;
  private readonly getApiKey: () => string | null;
  private readonly dnsLookupOptions?: Parameters<typeof verifyPublicDnsResolution>[1];
  private readonly usageStore?: UsageLedgerStore;

  constructor(deps?: FirecrawlAdapterDeps) {
    this.fetchFn = deps?.fetchFn ?? fetch;
    this.getApiKey = deps?.getApiKey ?? (() => process.env.FIRECRAWL_API_KEY?.trim() || null);
    this.dnsLookupOptions = deps?.dnsLookupFn;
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
    const rawUrl = request.url?.trim() || '';
    const feature = request.feature || 'web_retrieval';
    const retryCount = meta?.retryCount ?? 0;

    const urlCheck = validateTargetUrl(rawUrl);
    if (!urlCheck.valid || !urlCheck.normalizedUrl || !urlCheck.parsedUrl) {
      const durationMs = Date.now() - startedAt;
      const code = urlCheck.code || 'INVALID_URL';
      recordProviderOutcome({ provider: 'firecrawl', status: 'failed', durationMs, errorCode: code });
      return {
        url: rawUrl,
        content: '',
        provider: 'firecrawl',
        capability: 'retrieval',
        subCapability: 'url_extraction',
        status: 'failed',
        retrievedAt,
        error: {
          code,
          message: urlCheck.error || 'Invalid URL provided.',
          retryable: false,
        },
      };
    }

    const dnsCheck = await verifyPublicDnsResolution(urlCheck.parsedUrl.hostname, this.dnsLookupOptions);
    if (!dnsCheck.safe) {
      const durationMs = Date.now() - startedAt;
      recordProviderOutcome({
        provider: 'firecrawl',
        status: 'failed',
        durationMs,
        errorCode: 'SSRF_BLOCKED',
      });
      return {
        url: urlCheck.normalizedUrl,
        content: '',
        provider: 'firecrawl',
        capability: 'retrieval',
        subCapability: 'url_extraction',
        status: 'failed',
        retrievedAt,
        error: {
          code: 'SSRF_BLOCKED',
          message: dnsCheck.error || 'Target host resolved to a restricted internal IP range.',
          retryable: false,
        },
      };
    }

    const apiKey = this.getApiKey();
    if (!apiKey) {
      const durationMs = Date.now() - startedAt;
      recordProviderOutcome({
        provider: 'firecrawl',
        status: 'failed',
        durationMs,
        errorCode: 'MISSING_CREDENTIALS',
      });
      return {
        url: urlCheck.normalizedUrl,
        content: '',
        provider: 'firecrawl',
        capability: 'retrieval',
        subCapability: 'url_extraction',
        status: 'failed',
        retrievedAt,
        error: {
          code: 'MISSING_CREDENTIALS',
          message: 'FIRECRAWL_API_KEY is not configured in the server environment.',
          retryable: false,
        },
      };
    }

    const timeoutMs = request.timeoutMs ?? DEFAULT_FIRECRAWL_TIMEOUT_MS;
    const host = urlCheck.parsedUrl.hostname;

    await ensureUsageAccountingReady(this.usageStore);

    try {
      const requestBody: Record<string, unknown> = {
        url: urlCheck.normalizedUrl,
        formats: ['markdown'],
        onlyMainContent: true,
      };
      if (request.requiresJavascript) {
        requestBody.waitFor = 1500;
      }

      const response = await this.fetchFn(FIRECRAWL_V2_SCRAPE_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(timeoutMs),
      });

      const payload: Record<string, any> = await response.json().catch(() => ({}));
      const durationMs = Date.now() - startedAt;
      const reportedCredits = extractNumericField(payload, [
        'creditsUsed',
        'credits_used',
        'creditsCost',
        'credits_cost',
        'data.metadata.creditsUsed',
        'data.creditsUsed',
      ]);
      const reportedCostUsd = extractNumericField(payload, [
        'costUsd',
        'cost_usd',
        'data.costUsd',
      ]);

      if (!response.ok || payload?.success === false) {
        const rawMessage =
          payload?.error ||
          payload?.message ||
          `Firecrawl v2 scrape failed with HTTP ${response.status}`;
        const safeMessage = redactSecrets(String(rawMessage));
        const classified = classifyHttpFailure(response.status, safeMessage);

        recordProviderOutcome({
          provider: 'firecrawl',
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
          provider: 'firecrawl',
          providerCapability: 'url_extraction',
          endpoint: '/v2/scrape',
          operation: 'url_extraction',
          startedAtMs: startedAt,
          status: 'failed',
          retryCount,
          nativeUsageUnits: {
            requests: 1,
            credits: reportedCredits,
            confirmedCredits: reportedCredits ?? null,
          },
          providerReportedCostUsd: reportedCostUsd ?? null,
          errorCode: classified.code,
          errorMessage: safeMessage,
          metadata: { host, httpStatus: response.status },
        });

        logWebEvent({
          level: 'warn',
          stage: 'provider_execute',
          provider: 'firecrawl',
          capability: 'retrieval',
          status: 'failed',
          durationMs,
          host,
          userId: request.userId,
          accountId: request.accountId,
          sessionId: request.sessionId,
          failureCode: classified.code,
          message: safeMessage,
        });

        return {
          url: urlCheck.normalizedUrl,
          content: '',
          provider: 'firecrawl',
          capability: 'retrieval',
          subCapability: 'url_extraction',
          status: 'failed',
          retrievedAt,
          usageAttribution,
          error: {
            code: classified.code,
            message: safeMessage,
            retryable: classified.retryable,
            httpStatus: response.status,
          },
        };
      }

      const data = payload?.data && typeof payload.data === 'object' ? payload.data : payload;
      const metaObj = (data?.metadata && typeof data.metadata === 'object' ? data.metadata : {}) as Record<
        string,
        any
      >;
      const pageStatusCode = typeof metaObj.statusCode === 'number' ? metaObj.statusCode : 200;
      const creditsForMeter = reportedCredits ?? 1;

      if (pageStatusCode >= 400) {
        const blocked = pageStatusCode === 401 || pageStatusCode === 403 || pageStatusCode === 407 || pageStatusCode === 451;
        const code: RetrievalFailureCode = blocked ? 'BLOCKED_PAGE' : 'PROVIDER_UNAVAILABLE';
        const message = blocked
          ? `Target webpage returned HTTP ${pageStatusCode} (access restricted or bot-protected).`
          : `Target webpage returned HTTP ${pageStatusCode}.`;

        recordProviderOutcome({ provider: 'firecrawl', status: 'failed', durationMs, errorCode: code });
        const usageAttribution = await emitProviderUsage({
          usageStore: this.usageStore,
          requestId: request.requestId,
          userId: request.userId,
          accountId: request.accountId,
          sessionId: request.sessionId,
          feature,
          provider: 'firecrawl',
          providerCapability: 'url_extraction',
          endpoint: '/v2/scrape',
          operation: 'url_extraction',
          startedAtMs: startedAt,
          status: 'failed',
          retryCount,
          nativeUsageUnits: {
            requests: 1,
            credits: creditsForMeter,
            confirmedCredits: reportedCredits ?? null,
          },
          providerReportedCostUsd: reportedCostUsd ?? null,
          errorCode: code,
          errorMessage: message,
          metadata: { host, pageStatusCode },
        });
        return {
          url: metaObj.sourceURL || urlCheck.normalizedUrl,
          title: metaObj.title || undefined,
          description: metaObj.description || undefined,
          content: '',
          provider: 'firecrawl',
          capability: 'retrieval',
          subCapability: 'url_extraction',
          status: 'failed',
          retrievedAt,
          usageAttribution,
          metadata: {
            ogSiteName: metaObj.ogSiteName,
            sourceURL: metaObj.sourceURL,
            statusCode: pageStatusCode,
          },
          error: {
            code,
            message,
            retryable: !blocked && pageStatusCode >= 500,
            httpStatus: pageStatusCode,
          },
        };
      }

      const rawMarkdown = typeof data?.markdown === 'string' ? data.markdown.trim() : '';
      if (!rawMarkdown || rawMarkdown.length < 40) {
        recordProviderOutcome({
          provider: 'firecrawl',
          status: 'failed',
          durationMs,
          errorCode: 'INSUFFICIENT_CONTENT',
        });
        const usageAttribution = await emitProviderUsage({
          usageStore: this.usageStore,
          requestId: request.requestId,
          userId: request.userId,
          accountId: request.accountId,
          sessionId: request.sessionId,
          feature,
          provider: 'firecrawl',
          providerCapability: 'url_extraction',
          endpoint: '/v2/scrape',
          operation: 'url_extraction',
          startedAtMs: startedAt,
          status: 'failed',
          retryCount,
          nativeUsageUnits: {
            requests: 1,
            credits: creditsForMeter,
            confirmedCredits: reportedCredits ?? null,
          },
          providerReportedCostUsd: reportedCostUsd ?? null,
          errorCode: 'INSUFFICIENT_CONTENT',
          errorMessage: 'Target webpage returned empty or insufficient readable content.',
          metadata: { host },
        });
        return {
          url: metaObj.sourceURL || urlCheck.normalizedUrl,
          title: metaObj.title || undefined,
          description: metaObj.description || undefined,
          content: '',
          provider: 'firecrawl',
          capability: 'retrieval',
          subCapability: 'url_extraction',
          status: 'failed',
          retrievedAt,
          usageAttribution,
          metadata: {
            ogSiteName: metaObj.ogSiteName,
            sourceURL: metaObj.sourceURL,
            statusCode: pageStatusCode,
          },
          error: {
            code: 'INSUFFICIENT_CONTENT',
            message:
              'Target webpage returned empty or insufficient readable content; it may require client-side rendering or authentication.',
            retryable: false,
          },
        };
      }

      const inspected = inspectAndBoundUntrustedContent(rawMarkdown);
      const isPartial = inspected.content.length < 150 || inspected.truncated;
      const status: WebRetrievalResult['status'] = isPartial ? 'partial' : 'success';
      const limitations: string[] = [];
      if (inspected.content.length < 150) {
        limitations.push('Retrieved only a short content excerpt; full page details may require browser interaction.');
      }
      if (inspected.truncated) {
        limitations.push('Page content exceeded server size cap and was safely truncated.');
      }
      if (data?.warning) {
        limitations.push(String(data.warning));
      }

      recordProviderOutcome({ provider: 'firecrawl', status, durationMs });
      const usageAttribution = await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: request.requestId,
        userId: request.userId,
        accountId: request.accountId,
        sessionId: request.sessionId,
        feature,
        provider: 'firecrawl',
        providerCapability: 'url_extraction',
        endpoint: '/v2/scrape',
        operation: 'url_extraction',
        startedAtMs: startedAt,
        status,
        retryCount,
        nativeUsageUnits: {
          requests: 1,
          credits: creditsForMeter,
          confirmedCredits: reportedCredits ?? null,
        },
        providerReportedCostUsd: reportedCostUsd ?? null,
        metadata: { host, chars: inspected.content.length },
      });

      logWebEvent({
        level: 'info',
        stage: 'provider_execute',
        provider: 'firecrawl',
        capability: 'retrieval',
        status,
        durationMs,
        host,
        userId: request.userId,
        accountId: request.accountId,
        sessionId: request.sessionId,
        billingStatus: usageAttribution?.billingStatus,
        message: `Retrieved ${inspected.content.length} chars from ${host}`,
      });

      const canonicalUrl = typeof metaObj.sourceURL === 'string' && metaObj.sourceURL ? metaObj.sourceURL : urlCheck.normalizedUrl;

      return {
        url: canonicalUrl,
        title: typeof metaObj.title === 'string' ? metaObj.title : undefined,
        description: typeof metaObj.description === 'string' ? metaObj.description : undefined,
        content: inspected.content,
        contentType: typeof metaObj.contentType === 'string' ? metaObj.contentType : 'text/markdown',
        provider: 'firecrawl',
        capability: 'retrieval',
        subCapability: 'url_extraction',
        status,
        retrievedAt,
        usageAttribution,
        metadata: {
          title: metaObj.title,
          description: metaObj.description,
          ogSiteName: metaObj.ogSiteName,
          language: metaObj.language,
          sourceURL: canonicalUrl,
          statusCode: pageStatusCode,
          apiVersion: 'v2',
          truncated: inspected.truncated,
          creditsUsed: reportedCredits,
        },
        sources: [
          {
            url: canonicalUrl,
            title: typeof metaObj.title === 'string' ? metaObj.title : undefined,
            snippet: inspected.content.slice(0, 280),
            provider: 'firecrawl',
          },
        ],
        provenance: {
          origin: 'direct_source',
          retrievedFromUrl: canonicalUrl,
          retrievedAt,
          provider: 'firecrawl',
          capability: 'retrieval',
          subCapability: 'url_extraction',
          usageAttribution,
          sourceVerified: true,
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
      const rawMessage = err instanceof Error ? err.message : String(err);
      const safeMessage = redactSecrets(rawMessage);
      const isTimeout =
        errName === 'TimeoutError' ||
        errName === 'AbortError' ||
        /timeout|aborted|ETIMEDOUT/i.test(safeMessage);

      const code: RetrievalFailureCode = isTimeout ? 'TIMEOUT' : 'PROVIDER_UNAVAILABLE';
      recordProviderOutcome({ provider: 'firecrawl', status: 'failed', durationMs, errorCode: code });
      const usageAttribution = await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: request.requestId,
        userId: request.userId,
        accountId: request.accountId,
        sessionId: request.sessionId,
        feature,
        provider: 'firecrawl',
        providerCapability: 'url_extraction',
        endpoint: '/v2/scrape',
        operation: 'url_extraction',
        startedAtMs: startedAt,
        status: 'failed',
        retryCount,
        errorCode: code,
        errorMessage: safeMessage,
        metadata: { host },
      });

      logWebEvent({
        level: 'warn',
        stage: 'provider_execute',
        provider: 'firecrawl',
        capability: 'retrieval',
        status: 'failed',
        durationMs,
        host,
        failureCode: code,
        message: safeMessage,
      });

      return {
        url: urlCheck.normalizedUrl,
        content: '',
        provider: 'firecrawl',
        capability: 'retrieval',
        subCapability: 'url_extraction',
        status: 'failed',
        retrievedAt,
        usageAttribution,
        error: {
          code,
          message: isTimeout
            ? `Firecrawl v2 request timed out after ${timeoutMs}ms.`
            : `Firecrawl v2 retrieval error: ${safeMessage}`,
          retryable: true,
        },
      };
    }
  }
}
