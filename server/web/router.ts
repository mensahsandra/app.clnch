import type { UsageLedgerStore } from '../usage';
import { ensureUsageAccountingReady } from './usage-hook';
import {
  getWebIntelligenceHealth,
  logWebEvent,
  recordProviderOutcome,
} from './health';
import { AlexandriaService } from './providers/alexandria';
import { ExaDiscoveryAdapter } from './providers/exa';
import { FirecrawlV2Adapter, type FirecrawlAdapterDeps } from './providers/firecrawl';
import { JinaReaderAdapter } from './providers/jina';
import { TavilyDiscoveryAdapter } from './providers/tavily';
import { TinyFishInteractionAdapter } from './providers/tinyfish';
import { assertReadOnlyBrowserGoal, validateTargetUrl } from './security';
import type {
  AlexandriaDiscoveredTool,
  FetchLike,
  RetrievalFailureCode,
  WebCapability,
  WebIntelligenceHealthSnapshot,
  WebProviderId,
  WebRetrievalRequest,
  WebRetrievalResult,
} from './types';

export interface WebRetrievalRouterDeps {
  fetchFn?: FetchLike;
  keys?: {
    firecrawl?: string | null;
    tinyfish?: string | null;
    tavily?: string | null;
    exa?: string | null;
    enableJina?: boolean;
  };
  dnsLookupFn?: FirecrawlAdapterDeps['dnsLookupFn'];
  usageStore?: UsageLedgerStore;
  retryDelayMs?: number;
}

export type ResolvedIntent =
  | 'url_extraction'
  | 'browser_interaction'
  | 'web_discovery'
  | 'semantic_discovery'
  | 'specialized_data';

const RETRYABLE_FAILURE_CODES = new Set<string>(['TIMEOUT', 'PROVIDER_UNAVAILABLE']);

const NON_FALLBACK_FAILURE_CODES = new Set<string>([
  'INVALID_URL',
  'SSRF_BLOCKED',
  'INVALID_REQUEST',
  'AUTH_ERROR',
  'QUOTA_EXCEEDED',
  'CONFIGURATION_ERROR',
  'CONTRACT_VALIDATION_FAILED',
  'UNTRUSTED_ACTION_BLOCKED',
]);

const SPECIALIZED_DATA_QUERY_PATTERN =
  /\b(alexandria|sec filing|10-k|10-q|patent|patents|arxiv|github repo|crunchbase|company financials|clinical trial|clinical trials|structured registry)\b/i;

export class WebRetrievalRouter {
  private readonly firecrawl: FirecrawlV2Adapter;
  private readonly tinyfish: TinyFishInteractionAdapter;
  private readonly tavily: TavilyDiscoveryAdapter;
  private readonly exa: ExaDiscoveryAdapter;
  private readonly jina: JinaReaderAdapter;
  private readonly alexandria: AlexandriaService;
  private readonly usageStore?: UsageLedgerStore;
  private readonly retryDelayMs: number;

  constructor(deps?: WebRetrievalRouterDeps) {
    const fetchFn = deps?.fetchFn;
    const keys = deps?.keys;
    const usageStore = deps?.usageStore;
    this.usageStore = usageStore;

    this.firecrawl = new FirecrawlV2Adapter({
      fetchFn,
      getApiKey: keys && 'firecrawl' in keys ? () => keys.firecrawl ?? null : undefined,
      dnsLookupFn: deps?.dnsLookupFn,
      usageStore,
    });
    this.tinyfish = new TinyFishInteractionAdapter({
      fetchFn,
      getApiKey: keys && 'tinyfish' in keys ? () => keys.tinyfish ?? null : undefined,
      dnsLookupFn: deps?.dnsLookupFn,
      usageStore,
    });
    this.tavily = new TavilyDiscoveryAdapter({
      fetchFn,
      getApiKey: keys && 'tavily' in keys ? () => keys.tavily ?? null : undefined,
      usageStore,
    });
    this.exa = new ExaDiscoveryAdapter({
      fetchFn,
      getApiKey: keys && 'exa' in keys ? () => keys.exa ?? null : undefined,
      usageStore,
    });
    this.jina = new JinaReaderAdapter({
      fetchFn,
      isEnabled: keys && 'enableJina' in keys ? () => Boolean(keys.enableJina) : undefined,
      usageStore,
    });
    this.alexandria = new AlexandriaService({
      fetchFn,
      getApiKey: keys && 'firecrawl' in keys ? () => keys.firecrawl ?? null : undefined,
      usageStore,
    });

    this.retryDelayMs = deps?.retryDelayMs ?? 350;
  }

  public classifyIntent(request: WebRetrievalRequest): {
    intent: ResolvedIntent;
    capability: WebCapability;
    reason: string;
  } {
    if (request.alexandriaTool || request.intent === 'specialized_data') {
      return {
        intent: 'specialized_data',
        capability: 'retrieval',
        reason: 'Specialized structured data requested via Firecrawl Alexandria contract discovery.',
      };
    }

    if (
      request.intent === 'browser_interaction' ||
      (Boolean(request.url) && (Boolean(request.requiresInteraction) || Boolean(request.interactionGoal)))
    ) {
      return {
        intent: 'browser_interaction',
        capability: 'interaction',
        reason: 'Dynamic or interactive browser-rendered page retrieval requested via TinyFish.',
      };
    }

    if (request.intent === 'url_extraction' || (Boolean(request.url) && !request.query)) {
      return {
        intent: 'url_extraction',
        capability: 'retrieval',
        reason: 'Primary single-URL content extraction routed to Firecrawl v2.',
      };
    }

    if (request.intent === 'semantic_discovery') {
      return {
        intent: 'semantic_discovery',
        capability: 'discovery',
        reason: 'Semantic discovery requested.',
      };
    }

    if (request.intent === 'web_discovery') {
      return {
        intent: 'web_discovery',
        capability: 'discovery',
        reason: 'General web discovery routed to Tavily.',
      };
    }

    if (request.query && SPECIALIZED_DATA_QUERY_PATTERN.test(request.query) && this.alexandria.isConfigured()) {
      return {
        intent: 'specialized_data',
        capability: 'retrieval',
        reason: 'Query matched specialized structured connector domain; inspecting Firecrawl Alexandria.',
      };
    }

    if (request.url) {
      return {
        intent: 'url_extraction',
        capability: 'retrieval',
        reason: 'URL target present; prioritizing Firecrawl v2 content extraction.',
      };
    }

    return {
      intent: 'web_discovery',
      capability: 'discovery',
      reason: 'Open-ended research query routed to Tavily web discovery.',
    };
  }

  private async runWithBoundedRetry(
    execFn: (attempt: number) => Promise<WebRetrievalResult>,
    maxRetries: number
  ): Promise<{ result: WebRetrievalResult; retriesAttempted: number }> {
    let retriesAttempted = 0;
    let result = await execFn(0);

    while (
      result.status === 'failed' &&
      retriesAttempted < maxRetries &&
      result.error?.code &&
      RETRYABLE_FAILURE_CODES.has(result.error.code)
    ) {
      retriesAttempted += 1;
      if (this.retryDelayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.retryDelayMs * retriesAttempted));
      }
      result = await execFn(retriesAttempted);
    }

    return { result, retriesAttempted };
  }

  public async discoverAlexandriaTools(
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
  ): Promise<{
    success: boolean;
    tools: AlexandriaDiscoveredTool[];
    error?: { code: RetrievalFailureCode; message: string; retryable?: boolean };
  }> {
    return this.alexandria.discoverTools(query, options);
  }

  public async executeAlexandriaTool(params: {
    tool: AlexandriaDiscoveredTool;
    options?: Record<string, unknown>;
    userId?: string;
    accountId?: string;
    sessionId?: string;
    feature?: string;
    requestId?: string;
    timeoutMs?: number;
  }): Promise<WebRetrievalResult> {
    await ensureUsageAccountingReady(this.usageStore);
    return this.alexandria.executeTool(params);
  }

  public getHealth(): WebIntelligenceHealthSnapshot {
    return getWebIntelligenceHealth();
  }

  public async retrieve(request: WebRetrievalRequest): Promise<WebRetrievalResult> {
    const startedAt = Date.now();
    const allowFallback = request.allowFallback !== false;
    const maxRetries = Math.min(2, Math.max(0, request.maxRetries ?? 1));
    const requestId =
      request.requestId || `wreq_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const enrichedRequest: WebRetrievalRequest = {
      ...request,
      requestId,
      userId: request.userId || 'anonymous',
      accountId: request.accountId || request.userId || 'anonymous',
      sessionId: request.sessionId || `session_${Date.now()}`,
    };

    // Pre-validate URL if provided before any provider routing
    if (enrichedRequest.url) {
      const urlCheck = validateTargetUrl(enrichedRequest.url);
      if (!urlCheck.valid) {
        return {
          url: enrichedRequest.url,
          content: '',
          provider: 'firecrawl',
          capability: 'retrieval',
          status: 'failed',
          retrievedAt: new Date().toISOString(),
          routing: {
            selectedProvider: 'firecrawl',
            attemptedProviders: [],
            fallbackUsed: false,
            reason: 'Rejected URL during central security validation.',
            durationMs: Date.now() - startedAt,
            retriesAttempted: 0,
          },
          error: {
            code: urlCheck.code || 'INVALID_URL',
            message: urlCheck.error || 'Invalid URL provided.',
            retryable: false,
          },
        };
      }
    }

    await ensureUsageAccountingReady(this.usageStore);

    const classification = this.classifyIntent(enrichedRequest);
    const attemptedProviders: WebProviderId[] = [];
    let totalRetries = 0;

    // Route 1: Single-URL extraction (Firecrawl v2 primary -> optional bounded TinyFish fallback)
    if (classification.intent === 'url_extraction') {
      const reqWithFeature = { ...enrichedRequest, feature: enrichedRequest.feature || 'web_retrieval' };
      attemptedProviders.push('firecrawl');
      const primary = await this.runWithBoundedRetry(
        (attempt) => this.firecrawl.execute(reqWithFeature, { retryCount: attempt }),
        maxRetries
      );
      totalRetries += primary.retriesAttempted;

      if (primary.result.status !== 'failed') {
        return {
          ...primary.result,
          routing: {
            selectedProvider: 'firecrawl',
            attemptedProviders,
            fallbackUsed: false,
            reason: classification.reason,
            durationMs: Date.now() - startedAt,
            retriesAttempted: totalRetries,
          },
        };
      }

      const failCode = primary.result.error?.code || 'UNKNOWN_ERROR';
      const canFallback =
        allowFallback &&
        !NON_FALLBACK_FAILURE_CODES.has(failCode) &&
        this.tinyfish.isConfigured() &&
        assertReadOnlyBrowserGoal(
          reqWithFeature.interactionGoal || '',
          Boolean(reqWithFeature.humanApprovedAction)
        ).allowed;

      if (canFallback) {
        attemptedProviders.push('tinyfish');
        const fallbackRes = await this.tinyfish.execute({
          ...reqWithFeature,
          feature: enrichedRequest.feature || 'browser_interaction',
          interactionGoal:
            reqWithFeature.interactionGoal ||
            'Extract all visible page content, main headings, eligibility criteria, deadlines, and summary text.',
        });

        if (fallbackRes.status !== 'failed') {
          recordProviderOutcome({
            provider: 'tinyfish',
            status: fallbackRes.status,
            durationMs: Date.now() - startedAt,
            usedAsFallback: true,
          });
          logWebEvent({
            level: 'info',
            stage: 'router_fallback',
            provider: 'tinyfish',
            capability: 'interaction',
            status: fallbackRes.status,
            fallbackUsed: true,
            message: `Recovered URL extraction via TinyFish after Firecrawl ${failCode}`,
          });

          const existingNotes = fallbackRes.provenance?.limitations || [];
          return {
            ...fallbackRes,
            provenance: fallbackRes.provenance
              ? {
                  ...fallbackRes.provenance,
                  limitations: [
                    `Primary Firecrawl extraction failed (${failCode}); retrieved via TinyFish read-only browser fallback.`,
                    ...existingNotes,
                  ],
                }
              : undefined,
            routing: {
              selectedProvider: 'tinyfish',
              attemptedProviders,
              fallbackUsed: true,
              reason: `Fallback to TinyFish after Firecrawl ${failCode}.`,
              durationMs: Date.now() - startedAt,
              retriesAttempted: totalRetries,
            },
          };
        }
      }

      // Optional extensible Jina fallback ONLY when explicitly opted in via ENABLE_JINA_READER=true
      if (allowFallback && !NON_FALLBACK_FAILURE_CODES.has(failCode) && this.jina.isConfigured()) {
        attemptedProviders.push('jina');
        const jinaRes = await this.jina.execute(reqWithFeature);
        if (jinaRes.status !== 'failed') {
          return {
            ...jinaRes,
            routing: {
              selectedProvider: 'jina',
              attemptedProviders,
              fallbackUsed: true,
              reason: `Fallback to optional Jina Reader after ${failCode}.`,
              durationMs: Date.now() - startedAt,
              retriesAttempted: totalRetries,
            },
          };
        }
      }

      return {
        ...primary.result,
        routing: {
          selectedProvider: 'firecrawl',
          attemptedProviders,
          fallbackUsed: attemptedProviders.length > 1,
          reason: classification.reason,
          durationMs: Date.now() - startedAt,
          retriesAttempted: totalRetries,
        },
      };
    }

    // Route 2: Interactive read-only browser retrieval (TinyFish primary)
    if (classification.intent === 'browser_interaction') {
      const reqWithFeature = { ...enrichedRequest, feature: enrichedRequest.feature || 'browser_interaction' };
      attemptedProviders.push('tinyfish');
      const primary = await this.runWithBoundedRetry(
        (attempt) => this.tinyfish.execute(reqWithFeature, { retryCount: attempt }),
        maxRetries
      );
      totalRetries += primary.retriesAttempted;

      if (primary.result.status !== 'failed') {
        return {
          ...primary.result,
          routing: {
            selectedProvider: 'tinyfish',
            attemptedProviders,
            fallbackUsed: false,
            reason: classification.reason,
            durationMs: Date.now() - startedAt,
            retriesAttempted: totalRetries,
          },
        };
      }

      const failCode = primary.result.error?.code || 'UNKNOWN_ERROR';
      if (allowFallback && !NON_FALLBACK_FAILURE_CODES.has(failCode) && this.firecrawl.isConfigured()) {
        attemptedProviders.push('firecrawl');
        const fcFallback = await this.firecrawl.execute({
          ...reqWithFeature,
          feature: enrichedRequest.feature || 'web_retrieval',
        });
        if (fcFallback.status !== 'failed') {
          return {
            ...fcFallback,
            routing: {
              selectedProvider: 'firecrawl',
              attemptedProviders,
              fallbackUsed: true,
              reason: `Fallback to Firecrawl v2 static retrieval after TinyFish ${failCode}.`,
              durationMs: Date.now() - startedAt,
              retriesAttempted: totalRetries,
            },
          };
        }
      }

      return {
        ...primary.result,
        routing: {
          selectedProvider: 'tinyfish',
          attemptedProviders,
          fallbackUsed: attemptedProviders.length > 1,
          reason: classification.reason,
          durationMs: Date.now() - startedAt,
          retriesAttempted: totalRetries,
        },
      };
    }

    // Route 3: Firecrawl Alexandria specialized discovery + contract inspection + unrestricted execution
    if (classification.intent === 'specialized_data') {
      const reqWithFeature = { ...enrichedRequest, feature: enrichedRequest.feature || 'alexandria_research' };
      attemptedProviders.push('firecrawl');
      const alexResult = await this.alexandria.discoverAndExecute(reqWithFeature);

      if (alexResult.status === 'success') {
        return {
          ...alexResult,
          routing: {
            selectedProvider: 'firecrawl',
            attemptedProviders,
            fallbackUsed: false,
            reason: classification.reason,
            durationMs: Date.now() - startedAt,
            retriesAttempted: 0,
          },
        };
      }

      const failCode = alexResult.error?.code || 'UNKNOWN_ERROR';
      const canFallbackToSearch =
        allowFallback &&
        Boolean(reqWithFeature.query?.trim()) &&
        !NON_FALLBACK_FAILURE_CODES.has(failCode) &&
        this.tavily.isConfigured();

      if (canFallbackToSearch) {
        attemptedProviders.push('tavily');
        const tavilyRes = await this.tavily.execute({
          ...reqWithFeature,
          feature: enrichedRequest.feature || 'web_research',
        });
        if (tavilyRes.status !== 'failed') {
          recordProviderOutcome({
            provider: 'tavily',
            status: tavilyRes.status,
            durationMs: Date.now() - startedAt,
            usedAsFallback: true,
          });
          const notes = tavilyRes.provenance?.limitations || [];
          return {
            ...tavilyRes,
            provenance: tavilyRes.provenance
              ? {
                  ...tavilyRes.provenance,
                  limitations: [
                    'No matching Alexandria specialized connector returned data; fell back to Tavily web discovery.',
                    ...notes,
                  ],
                }
              : undefined,
            routing: {
              selectedProvider: 'tavily',
              attemptedProviders,
              fallbackUsed: true,
              reason: `Alexandria discovery/execution returned ${failCode}; fell back to Tavily web discovery.`,
              durationMs: Date.now() - startedAt,
              retriesAttempted: 0,
            },
          };
        }
      }

      return {
        ...alexResult,
        routing: {
          selectedProvider: 'firecrawl',
          attemptedProviders,
          fallbackUsed: attemptedProviders.length > 1,
          reason: classification.reason,
          durationMs: Date.now() - startedAt,
          retriesAttempted: 0,
        },
      };
    }

    // Route 4: Semantic Discovery (Exa if configured, else Tavily)
    if (classification.intent === 'semantic_discovery') {
      const reqWithFeature = { ...enrichedRequest, feature: enrichedRequest.feature || 'web_research' };
      if (this.exa.isConfigured()) {
        attemptedProviders.push('exa');
        const exaRes = await this.runWithBoundedRetry(
          (attempt) => this.exa.execute(reqWithFeature, { retryCount: attempt }),
          maxRetries
        );
        totalRetries += exaRes.retriesAttempted;

        if (exaRes.result.status !== 'failed') {
          return {
            ...exaRes.result,
            routing: {
              selectedProvider: 'exa',
              attemptedProviders,
              fallbackUsed: false,
              reason: classification.reason,
              durationMs: Date.now() - startedAt,
              retriesAttempted: totalRetries,
            },
          };
        }

        const failCode = exaRes.result.error?.code || 'UNKNOWN_ERROR';
        if (!allowFallback || NON_FALLBACK_FAILURE_CODES.has(failCode) || !this.tavily.isConfigured()) {
          return {
            ...exaRes.result,
            routing: {
              selectedProvider: 'exa',
              attemptedProviders,
              fallbackUsed: false,
              reason: classification.reason,
              durationMs: Date.now() - startedAt,
              retriesAttempted: totalRetries,
            },
          };
        }

        attemptedProviders.push('tavily');
        const tavilyFallback = await this.tavily.execute(reqWithFeature);
        return {
          ...tavilyFallback,
          routing: {
            selectedProvider: 'tavily',
            attemptedProviders,
            fallbackUsed: true,
            reason: `Fell back to Tavily after Exa ${failCode}.`,
            durationMs: Date.now() - startedAt,
            retriesAttempted: totalRetries,
          },
        };
      }

      attemptedProviders.push('tavily');
      const tavilyRes = await this.runWithBoundedRetry(
        (attempt) => this.tavily.execute(reqWithFeature, { retryCount: attempt }),
        maxRetries
      );
      return {
        ...tavilyRes.result,
        routing: {
          selectedProvider: 'tavily',
          attemptedProviders,
          fallbackUsed: false,
          reason: 'Exa unconfigured; routed semantic discovery cleanly to Tavily.',
          durationMs: Date.now() - startedAt,
          retriesAttempted: tavilyRes.retriesAttempted,
        },
      };
    }

    // Route 5: General Web Discovery (Tavily primary)
    const reqWithFeature = { ...enrichedRequest, feature: enrichedRequest.feature || 'web_research' };
    attemptedProviders.push('tavily');
    const tavilyRes = await this.runWithBoundedRetry(
      (attempt) => this.tavily.execute(reqWithFeature, { retryCount: attempt }),
      maxRetries
    );
    totalRetries += tavilyRes.retriesAttempted;

    if (tavilyRes.result.status !== 'failed') {
      return {
        ...tavilyRes.result,
        routing: {
          selectedProvider: 'tavily',
          attemptedProviders,
          fallbackUsed: false,
          reason: classification.reason,
          durationMs: Date.now() - startedAt,
          retriesAttempted: totalRetries,
        },
      };
    }

    const tavilyFailCode = tavilyRes.result.error?.code || 'UNKNOWN_ERROR';
    if (allowFallback && !NON_FALLBACK_FAILURE_CODES.has(tavilyFailCode) && this.exa.isConfigured()) {
      attemptedProviders.push('exa');
      const exaFallback = await this.exa.execute(reqWithFeature);
      if (exaFallback.status !== 'failed') {
        return {
          ...exaFallback,
          routing: {
            selectedProvider: 'exa',
            attemptedProviders,
            fallbackUsed: true,
            reason: `Fell back to Exa after Tavily ${tavilyFailCode}.`,
            durationMs: Date.now() - startedAt,
            retriesAttempted: totalRetries,
          },
        };
      }
    }

    return {
      ...tavilyRes.result,
      routing: {
        selectedProvider: 'tavily',
        attemptedProviders,
        fallbackUsed: attemptedProviders.length > 1,
        reason: classification.reason,
        durationMs: Date.now() - startedAt,
        retriesAttempted: totalRetries,
      },
    };
  }
}

export function createWebRetrievalRouter(deps?: WebRetrievalRouterDeps): WebRetrievalRouter {
  return new WebRetrievalRouter(deps);
}

export const webRouter = new WebRetrievalRouter();
