import { UsageStoreUnavailableError, type UsageLedgerStore } from '../../usage';
import {
  assertReadOnlyBrowserGoal,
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

export const TINYFISH_RUN_ENDPOINT = 'https://agent.tinyfish.ai/v1/automation/run';
const DEFAULT_TINYFISH_TIMEOUT_MS = 45_000;

export interface TinyFishAdapterDeps {
  fetchFn?: FetchLike;
  getApiKey?: () => string | null;
  dnsLookupFn?: Parameters<typeof verifyPublicDnsResolution>[1];
  usageStore?: UsageLedgerStore;
}

function classifyTinyFishFailure(
  httpStatus: number,
  bodyStatus: string | undefined,
  errorObj: { code?: string; message?: string; category?: string } | null | undefined,
  fallbackMsg: string
): { code: RetrievalFailureCode; message: string; retryable: boolean } {
  const rawMsg = errorObj?.message || fallbackMsg;
  const safeMsg = redactSecrets(rawMsg);
  const rawCode = (errorObj?.code || '').toUpperCase();

  if (httpStatus === 402 || rawCode.includes('QUOTA') || /insufficient credits|payment required|quota/i.test(safeMsg)) {
    return { code: 'QUOTA_EXCEEDED', message: safeMsg, retryable: false };
  }
  if (httpStatus === 401 || httpStatus === 403 || rawCode.includes('AUTH') || rawCode.includes('UNAUTHORIZED')) {
    return { code: 'AUTH_ERROR', message: safeMsg, retryable: false };
  }
  if (httpStatus === 429 || rawCode.includes('RATE_LIMIT')) {
    return { code: 'RATE_LIMIT', message: safeMsg, retryable: false };
  }
  if (httpStatus === 400 || httpStatus === 422) {
    return { code: 'INVALID_REQUEST', message: safeMsg, retryable: false };
  }
  if (httpStatus === 408 || httpStatus === 504 || rawCode.includes('TIMEOUT') || /timeout/i.test(safeMsg)) {
    return { code: 'TIMEOUT', message: safeMsg, retryable: true };
  }
  if (rawCode.includes('BLOCKED') || rawCode.includes('CAPTCHA') || /captcha|forbidden|blocked/i.test(safeMsg)) {
    return { code: 'BLOCKED_PAGE', message: safeMsg, retryable: false };
  }
  if (bodyStatus === 'CANCELLED') {
    return { code: 'PROVIDER_UNAVAILABLE', message: safeMsg || 'TinyFish browser run was cancelled.', retryable: false };
  }
  if (httpStatus >= 500) {
    return { code: 'PROVIDER_UNAVAILABLE', message: safeMsg, retryable: true };
  }
  return { code: 'PROVIDER_UNAVAILABLE', message: safeMsg || 'TinyFish browser automation failed.', retryable: false };
}

export class TinyFishInteractionAdapter implements WebProviderAdapter {
  public readonly id = 'tinyfish' as const;
  public readonly capability = 'interaction' as const;
  private readonly fetchFn: FetchLike;
  private readonly getApiKey: () => string | null;
  private readonly dnsLookupOptions?: Parameters<typeof verifyPublicDnsResolution>[1];
  private readonly usageStore?: UsageLedgerStore;

  constructor(deps?: TinyFishAdapterDeps) {
    this.fetchFn = deps?.fetchFn ?? fetch;
    this.getApiKey = deps?.getApiKey ?? (() => process.env.TINYFISH_API_KEY?.trim() || null);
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
    const feature = request.feature || 'browser_interaction';
    const retryCount = meta?.retryCount ?? 0;

    const urlCheck = validateTargetUrl(rawUrl);
    if (!urlCheck.valid || !urlCheck.normalizedUrl || !urlCheck.parsedUrl) {
      const durationMs = Date.now() - startedAt;
      const code = urlCheck.code || 'INVALID_URL';
      recordProviderOutcome({ provider: 'tinyfish', status: 'failed', durationMs, errorCode: code });
      return {
        url: rawUrl,
        content: '',
        provider: 'tinyfish',
        capability: 'interaction',
        subCapability: 'browser_retrieval',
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
        provider: 'tinyfish',
        status: 'failed',
        durationMs,
        errorCode: 'SSRF_BLOCKED',
      });
      return {
        url: urlCheck.normalizedUrl,
        content: '',
        provider: 'tinyfish',
        capability: 'interaction',
        subCapability: 'browser_retrieval',
        status: 'failed',
        retrievedAt,
        error: {
          code: 'SSRF_BLOCKED',
          message: dnsCheck.error || 'Target host resolved to a restricted internal IP range.',
          retryable: false,
        },
      };
    }

    const rawGoal =
      request.interactionGoal?.trim() ||
      'Extract all visible page content, main headings, requirements, deadlines, and structured details.';

    const readOnlyCheck = assertReadOnlyBrowserGoal(rawGoal, Boolean(request.humanApprovedAction));
    if (!readOnlyCheck.allowed) {
      const durationMs = Date.now() - startedAt;
      recordProviderOutcome({
        provider: 'tinyfish',
        status: 'failed',
        durationMs,
        errorCode: 'UNTRUSTED_ACTION_BLOCKED',
      });
      return {
        url: urlCheck.normalizedUrl,
        content: '',
        provider: 'tinyfish',
        capability: 'interaction',
        subCapability: 'browser_retrieval',
        status: 'failed',
        retrievedAt,
        error: {
          code: 'UNTRUSTED_ACTION_BLOCKED',
          message: readOnlyCheck.reason || 'Mutating browser action blocked.',
          retryable: false,
        },
      };
    }

    const apiKey = this.getApiKey();
    if (!apiKey) {
      const durationMs = Date.now() - startedAt;
      recordProviderOutcome({
        provider: 'tinyfish',
        status: 'failed',
        durationMs,
        errorCode: 'MISSING_CREDENTIALS',
      });
      return {
        url: urlCheck.normalizedUrl,
        content: '',
        provider: 'tinyfish',
        capability: 'interaction',
        subCapability: 'browser_retrieval',
        status: 'failed',
        retrievedAt,
        error: {
          code: 'MISSING_CREDENTIALS',
          message: 'TINYFISH_API_KEY is not configured in the server environment.',
          retryable: false,
        },
      };
    }

    const timeoutMs = request.timeoutMs ?? DEFAULT_TINYFISH_TIMEOUT_MS;
    const boundedGoal = request.humanApprovedAction
      ? rawGoal
      : `READ-ONLY INFORMATION RETRIEVAL ONLY. Do NOT submit forms, log in, click purchase/submit buttons, or modify any state. Extract visible factual details cleanly: ${rawGoal}`;

    await ensureUsageAccountingReady(this.usageStore);

    try {
      const response = await this.fetchFn(TINYFISH_RUN_ENDPOINT, {
        method: 'POST',
        headers: {
          'X-API-Key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          url: urlCheck.normalizedUrl,
          goal: boundedGoal,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });

      const payload: Record<string, any> = await response.json().catch(() => ({}));
      const durationMs = Date.now() - startedAt;
      const bodyStatus = typeof payload?.status === 'string' ? payload.status.toUpperCase() : undefined;
      const numOfSteps = extractNumericField(payload, ['num_of_steps', 'numOfSteps', 'steps']);
      const reportedCredits = extractNumericField(payload, ['credits', 'creditsUsed', 'credits_used']);
      const reportedCostUsd = extractNumericField(payload, ['costUsd', 'cost_usd', 'billedUsd']);
      const runId = typeof payload?.run_id === 'string' ? payload.run_id : undefined;

      // TinyFish can return HTTP 200 with status: "FAILED" | "CANCELLED" and an error object
      if (!response.ok || bodyStatus === 'FAILED' || bodyStatus === 'CANCELLED' || payload?.error) {
        const classified = classifyTinyFishFailure(
          response.status,
          bodyStatus,
          payload?.error,
          payload?.message || `TinyFish request failed (HTTP ${response.status})`
        );

        recordProviderOutcome({
          provider: 'tinyfish',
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
          provider: 'tinyfish',
          providerCapability: 'browser_retrieval',
          endpoint: '/v1/automation/run',
          operation: 'browser_interaction',
          startedAtMs: startedAt,
          status: 'failed',
          retryCount,
          nativeUsageUnits: {
            requests: 1,
            steps: numOfSteps,
            credits: reportedCredits,
            confirmedCredits: reportedCredits ?? null,
            runId,
          },
          providerReportedCostUsd: reportedCostUsd ?? null,
          errorCode: classified.code,
          errorMessage: classified.message,
          metadata: { runId, bodyStatus, httpStatus: response.status },
        });

        logWebEvent({
          level: 'warn',
          stage: 'provider_execute',
          provider: 'tinyfish',
          capability: 'interaction',
          status: 'failed',
          durationMs,
          host: urlCheck.parsedUrl.hostname,
          failureCode: classified.code,
          message: classified.message,
        });

        return {
          url: urlCheck.normalizedUrl,
          content: '',
          provider: 'tinyfish',
          capability: 'interaction',
          subCapability: 'browser_retrieval',
          status: 'failed',
          retrievedAt,
          usageAttribution,
          metadata: {
            runId,
            tinyfishStatus: bodyStatus,
            numOfSteps,
          },
          error: {
            code: classified.code,
            message: classified.message,
            retryable: classified.retryable,
            httpStatus: response.status,
          },
        };
      }

      const rawResult = payload?.result ?? payload?.data;
      const rawText =
        typeof rawResult === 'string'
          ? rawResult.trim()
          : rawResult && typeof rawResult === 'object'
            ? JSON.stringify(rawResult, null, 2)
            : '';

      if (!rawText || rawText.length < 25) {
        recordProviderOutcome({
          provider: 'tinyfish',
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
          provider: 'tinyfish',
          providerCapability: 'browser_retrieval',
          endpoint: '/v1/automation/run',
          operation: 'browser_interaction',
          startedAtMs: startedAt,
          status: 'failed',
          retryCount,
          nativeUsageUnits: {
            requests: 1,
            steps: numOfSteps,
            credits: reportedCredits,
            confirmedCredits: reportedCredits ?? null,
            runId,
          },
          providerReportedCostUsd: reportedCostUsd ?? null,
          errorCode: 'INSUFFICIENT_CONTENT',
          errorMessage: 'TinyFish browser run completed without sufficient extractable content.',
        });
        return {
          url: urlCheck.normalizedUrl,
          content: '',
          provider: 'tinyfish',
          capability: 'interaction',
          subCapability: 'browser_retrieval',
          status: 'failed',
          retrievedAt,
          usageAttribution,
          metadata: {
            runId,
            tinyfishStatus: bodyStatus,
            numOfSteps,
          },
          error: {
            code: 'INSUFFICIENT_CONTENT',
            message: 'TinyFish browser run completed without sufficient extractable content.',
            retryable: false,
          },
        };
      }

      const inspected = inspectAndBoundUntrustedContent(rawText);
      const isPartial = inspected.content.length < 100 || inspected.truncated;
      const status: WebRetrievalResult['status'] = isPartial ? 'partial' : 'success';

      recordProviderOutcome({ provider: 'tinyfish', status, durationMs });
      const usageAttribution = await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: request.requestId,
        userId: request.userId,
        accountId: request.accountId,
        sessionId: request.sessionId,
        feature,
        provider: 'tinyfish',
        providerCapability: 'browser_retrieval',
        endpoint: '/v1/automation/run',
        operation: 'browser_interaction',
        startedAtMs: startedAt,
        status,
        retryCount,
        nativeUsageUnits: {
          requests: 1,
          steps: numOfSteps,
          credits: reportedCredits,
          confirmedCredits: reportedCredits ?? null,
          runId,
        },
        providerReportedCostUsd: reportedCostUsd ?? null,
        metadata: { runId, host: urlCheck.parsedUrl.hostname },
      });

      logWebEvent({
        level: 'info',
        stage: 'provider_execute',
        provider: 'tinyfish',
        capability: 'interaction',
        status,
        durationMs,
        host: urlCheck.parsedUrl.hostname,
        userId: request.userId,
        accountId: request.accountId,
        sessionId: request.sessionId,
        billingStatus: usageAttribution?.billingStatus,
        message: `TinyFish retrieved ${inspected.content.length} chars via read-only browser retrieval`,
      });

      const titleFromObj =
        rawResult && typeof rawResult === 'object' && typeof rawResult.title === 'string'
          ? rawResult.title
          : undefined;

      return {
        url: urlCheck.normalizedUrl,
        title: titleFromObj,
        content: inspected.content,
        contentType: typeof rawResult === 'object' ? 'application/json' : 'text/plain',
        provider: 'tinyfish',
        capability: 'interaction',
        subCapability: 'browser_retrieval',
        status,
        retrievedAt,
        usageAttribution,
        metadata: {
          runId,
          tinyfishStatus: bodyStatus || 'COMPLETED',
          numOfSteps,
          structuredResult: typeof rawResult === 'object' ? rawResult : undefined,
        },
        sources: [
          {
            url: urlCheck.normalizedUrl,
            title: titleFromObj,
            snippet: inspected.content.slice(0, 280),
            provider: 'tinyfish',
          },
        ],
        provenance: {
          origin: 'provider_extraction',
          retrievedFromUrl: urlCheck.normalizedUrl,
          retrievedAt,
          provider: 'tinyfish',
          capability: 'interaction',
          subCapability: 'browser_retrieval',
          usageAttribution,
          sourceVerified: true,
          untrustedInputTagged: true,
          promptInjectionSignals:
            inspected.promptInjectionSignals.length > 0 ? inspected.promptInjectionSignals : undefined,
          limitations: isPartial
            ? ['Interactive browser session returned partial or truncated output.']
            : undefined,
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
      recordProviderOutcome({ provider: 'tinyfish', status: 'failed', durationMs, errorCode: code });
      const usageAttribution = await emitProviderUsage({
        usageStore: this.usageStore,
        requestId: request.requestId,
        userId: request.userId,
        accountId: request.accountId,
        sessionId: request.sessionId,
        feature,
        provider: 'tinyfish',
        providerCapability: 'browser_retrieval',
        endpoint: '/v1/automation/run',
        operation: 'browser_interaction',
        startedAtMs: startedAt,
        status: 'failed',
        retryCount,
        errorCode: code,
        errorMessage: safeMessage,
      });
      return {
        url: urlCheck.normalizedUrl,
        content: '',
        provider: 'tinyfish',
        capability: 'interaction',
        subCapability: 'browser_retrieval',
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
