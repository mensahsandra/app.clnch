import { UsageStoreUnavailableError, type UsageLedgerStore } from '../../usage';
import {
  inspectAndBoundUntrustedContent,
  redactSecrets,
  validateTargetUrl,
  verifyPublicDnsResolution,
} from '../security';
import { recordProviderOutcome } from '../health';
import { emitProviderUsage, ensureUsageAccountingReady } from '../usage-hook';
import type {
  FetchLike,
  WebProviderAdapter,
  WebRetrievalRequest,
  WebRetrievalResult,
} from '../types';

/**
 * Optional, disabled-by-default Jina Reader adapter demonstrating CLNCH's
 * extensible provider adapter interface (`WebProviderAdapter`).
 * Only activates when `ENABLE_JINA_READER=true` is explicitly configured.
 */
export class JinaReaderAdapter implements WebProviderAdapter {
  public readonly id = 'jina' as const;
  public readonly capability = 'retrieval' as const;
  private readonly fetchFn: FetchLike;
  private readonly isEnabled: () => boolean;
  private readonly usageStore?: UsageLedgerStore;

  constructor(deps?: { fetchFn?: FetchLike; isEnabled?: () => boolean; usageStore?: UsageLedgerStore }) {
    this.fetchFn = deps?.fetchFn ?? fetch;
    this.isEnabled = deps?.isEnabled ?? (() => process.env.ENABLE_JINA_READER === 'true');
    this.usageStore = deps?.usageStore;
  }

  public isConfigured(): boolean {
    return this.isEnabled();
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

    if (!this.isConfigured()) {
      return {
        url: rawUrl,
        content: '',
        provider: 'jina',
        capability: 'retrieval',
        subCapability: 'url_extraction',
        status: 'failed',
        retrievedAt,
        error: {
          code: 'MISSING_CREDENTIALS',
          message: 'Optional Jina Reader adapter is disabled (ENABLE_JINA_READER !== "true").',
          retryable: false,
        },
      };
    }

    const check = validateTargetUrl(rawUrl);
    if (!check.valid || !check.normalizedUrl || !check.parsedUrl) {
      return {
        url: rawUrl,
        content: '',
        provider: 'jina',
        capability: 'retrieval',
        subCapability: 'url_extraction',
        status: 'failed',
        retrievedAt,
        error: {
          code: check.code || 'INVALID_URL',
          message: check.error || 'Invalid URL.',
          retryable: false,
        },
      };
    }

    const dnsCheck = await verifyPublicDnsResolution(check.parsedUrl.hostname);
    if (!dnsCheck.safe) {
      return {
        url: check.normalizedUrl,
        content: '',
        provider: 'jina',
        capability: 'retrieval',
        subCapability: 'url_extraction',
        status: 'failed',
        retrievedAt,
        error: {
          code: 'SSRF_BLOCKED',
          message: dnsCheck.error || 'SSRF protection blocked host.',
          retryable: false,
        },
      };
    }

    await ensureUsageAccountingReady(this.usageStore);

    try {
      const response = await this.fetchFn(`https://r.jina.ai/${check.normalizedUrl}`, {
        method: 'GET',
        headers: {
          Accept: 'text/plain',
          ...(process.env.JINA_API_KEY ? { Authorization: `Bearer ${process.env.JINA_API_KEY}` } : {}),
        },
        signal: AbortSignal.timeout(request.timeoutMs ?? 20_000),
      });

      const durationMs = Date.now() - startedAt;
      const text = await response.text();
      if (!response.ok || text.trim().length < 40) {
        const errorCode = response.ok ? 'INSUFFICIENT_CONTENT' : 'PROVIDER_UNAVAILABLE';
        recordProviderOutcome({
          provider: 'jina',
          status: 'failed',
          durationMs,
          errorCode,
        });
        const usageAttribution = await emitProviderUsage({
          usageStore: this.usageStore,
          requestId: request.requestId,
          userId: request.userId,
          accountId: request.accountId,
          sessionId: request.sessionId,
          feature,
          provider: 'jina',
          providerCapability: 'url_extraction',
          endpoint: 'r.jina.ai',
          operation: 'url_extraction',
          startedAtMs: startedAt,
          status: 'failed',
          retryCount,
          errorCode,
          errorMessage: `Jina Reader returned HTTP ${response.status}`,
        });
        return {
          url: check.normalizedUrl,
          content: '',
          provider: 'jina',
          capability: 'retrieval',
          subCapability: 'url_extraction',
          status: 'failed',
          retrievedAt,
          usageAttribution,
          error: {
            code: errorCode,
            message: `Jina Reader returned HTTP ${response.status}`,
            retryable: response.status >= 500,
            httpStatus: response.status,
          },
        };
      }

      const inspected = inspectAndBoundUntrustedContent(text);
      recordProviderOutcome({ provider: 'jina', status: 'success', durationMs });
      const usageAttribution = await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: request.requestId,
        userId: request.userId,
        accountId: request.accountId,
        sessionId: request.sessionId,
        feature,
        provider: 'jina',
        providerCapability: 'url_extraction',
        endpoint: 'r.jina.ai',
        operation: 'url_extraction',
        startedAtMs: startedAt,
        status: 'success',
        retryCount,
      });
      return {
        url: check.normalizedUrl,
        content: inspected.content,
        contentType: 'text/markdown',
        provider: 'jina',
        capability: 'retrieval',
        subCapability: 'url_extraction',
        status: 'success',
        retrievedAt,
        usageAttribution,
        sources: [{ url: check.normalizedUrl, snippet: inspected.content.slice(0, 280), provider: 'jina' }],
        provenance: {
          origin: 'provider_extraction',
          retrievedFromUrl: check.normalizedUrl,
          retrievedAt,
          provider: 'jina',
          capability: 'retrieval',
          subCapability: 'url_extraction',
          usageAttribution,
          sourceVerified: true,
          untrustedInputTagged: true,
        },
      };
    } catch (err: unknown) {
      if (err instanceof UsageStoreUnavailableError) {
        throw err;
      }
      const durationMs = Date.now() - startedAt;
      const message = redactSecrets(err instanceof Error ? err.message : String(err));
      recordProviderOutcome({ provider: 'jina', status: 'failed', durationMs, errorCode: 'PROVIDER_UNAVAILABLE' });
      const usageAttribution = await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: request.requestId,
        userId: request.userId,
        accountId: request.accountId,
        sessionId: request.sessionId,
        feature,
        provider: 'jina',
        providerCapability: 'url_extraction',
        endpoint: 'r.jina.ai',
        operation: 'url_extraction',
        startedAtMs: startedAt,
        status: 'failed',
        retryCount,
        errorCode: 'PROVIDER_UNAVAILABLE',
        errorMessage: message,
      });
      return {
        url: check.normalizedUrl,
        content: '',
        provider: 'jina',
        capability: 'retrieval',
        subCapability: 'url_extraction',
        status: 'failed',
        retrievedAt,
        usageAttribution,
        error: { code: 'PROVIDER_UNAVAILABLE', message, retryable: true },
      };
    }
  }
}
