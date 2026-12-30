import {
  webRouter,
  getWebIntelligenceHealth,
  getWebIntelligenceHealthAsync,
  type AlexandriaDiscoveredTool,
  type WebIntelligenceHealthSnapshot,
  type WebRetrievalRequest,
  type WebRetrievalResult,
} from './web';

export interface ScrapeResult {
  markdown: string;
  metadata: {
    title?: string;
    description?: string;
    ogSiteName?: string;
  };
  source: 'firecrawl' | 'tinyfish' | 'fallback';
  retrievalResult?: WebRetrievalResult;
}

export class WebRetrievalErrorWithCode extends Error {
  public readonly code: string;
  public readonly httpStatus?: number;
  public readonly result?: WebRetrievalResult;

  constructor(message: string, code: string, httpStatus?: number, result?: WebRetrievalResult) {
    super(message);
    this.name = 'WebRetrievalErrorWithCode';
    this.code = code;
    this.httpStatus = httpStatus;
    this.result = result;
  }
}

export function getFirecrawlApiKey(): string | null {
  return process.env.FIRECRAWL_API_KEY?.trim() || null;
}

/**
 * Backward-compatible single-URL extraction facade backed by the centralized
 * CLNCH WebRetrievalRouter (Firecrawl v2 primary + bounded TinyFish fallback).
 */
export async function scrapeUrl(
  url: string,
  options?: Pick<
    WebRetrievalRequest,
    | 'requiresJavascript'
    | 'requiresInteraction'
    | 'interactionGoal'
    | 'allowFallback'
    | 'timeoutMs'
    | 'userId'
    | 'accountId'
    | 'sessionId'
    | 'feature'
    | 'requestId'
  >
): Promise<ScrapeResult> {
  const result = await webRouter.retrieve({
    url,
    userId: options?.userId,
    accountId: options?.accountId,
    sessionId: options?.sessionId,
    feature: options?.feature || 'web_retrieval',
    requestId: options?.requestId,
    intent: options?.requiresInteraction || options?.interactionGoal ? 'browser_interaction' : 'url_extraction',
    requiresJavascript: options?.requiresJavascript,
    requiresInteraction: options?.requiresInteraction,
    interactionGoal: options?.interactionGoal,
    allowFallback: options?.allowFallback ?? true,
    timeoutMs: options?.timeoutMs,
  });

  if (result.status === 'failed' || !result.content) {
    const code = result.error?.code || 'PROVIDER_UNAVAILABLE';
    const message =
      result.error?.message ||
      'Web content could not be retrieved from the target URL.';
    throw new WebRetrievalErrorWithCode(
      `Web extraction failed (${code}): ${message}`,
      code,
      result.error?.httpStatus,
      result
    );
  }

  return {
    markdown: result.content,
    metadata: {
      title: result.title || (result.metadata?.title as string | undefined),
      description: result.description || (result.metadata?.description as string | undefined),
      ogSiteName: result.metadata?.ogSiteName as string | undefined,
    },
    source: result.provider === 'firecrawl' ? 'firecrawl' : result.provider === 'tinyfish' ? 'tinyfish' : 'fallback',
    retrievalResult: result,
  };
}

export async function routeWebIntelligence(request: WebRetrievalRequest): Promise<WebRetrievalResult> {
  return webRouter.retrieve(request);
}

export async function discoverWeb(
  query: string,
  options?: {
    semantic?: boolean;
    maxResults?: number;
    searchDepth?: 'basic' | 'advanced';
    topic?: 'general' | 'news' | 'finance';
    includeDomains?: string[];
    excludeDomains?: string[];
    userId?: string;
    accountId?: string;
    sessionId?: string;
    feature?: string;
    requestId?: string;
  }
): Promise<WebRetrievalResult> {
  return webRouter.retrieve({
    query,
    userId: options?.userId,
    accountId: options?.accountId,
    sessionId: options?.sessionId,
    feature: options?.feature || 'web_research',
    requestId: options?.requestId,
    intent: options?.semantic ? 'semantic_discovery' : 'web_discovery',
    maxResults: options?.maxResults,
    searchDepth: options?.searchDepth,
    topic: options?.topic,
    includeDomains: options?.includeDomains,
    excludeDomains: options?.excludeDomains,
  });
}

export async function discoverAlexandriaTools(
  query: string,
  options?: {
    toolDetail?: 'compact' | 'summary' | 'full';
    limit?: number;
    userId?: string;
    accountId?: string;
    sessionId?: string;
    feature?: string;
    requestId?: string;
  }
): Promise<{
  success: boolean;
  tools: AlexandriaDiscoveredTool[];
  error?: { code: string; message: string };
}> {
  return webRouter.discoverAlexandriaTools(query, options);
}

export async function queryAlexandria(request: WebRetrievalRequest): Promise<WebRetrievalResult> {
  return webRouter.retrieve({
    ...request,
    intent: 'specialized_data',
  });
}

export function getWebHealthSnapshot(): WebIntelligenceHealthSnapshot {
  return getWebIntelligenceHealth();
}

export async function getWebHealthSnapshotAsync(): Promise<WebIntelligenceHealthSnapshot> {
  return getWebIntelligenceHealthAsync();
}
