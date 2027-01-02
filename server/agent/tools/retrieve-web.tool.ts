import { UsageStoreUnavailableError } from '../../usage';
import { readLinkCache, writeLinkCache } from '../../perf/link-cache.ts';
import {
  webRouter,
  validateTargetUrl,
  assertReadOnlyBrowserGoal,
  type WebRetrievalResult,
  type WebSourceReference,
  type RetrievalProvenance,
  type RetrievalRoutingMetadata,
} from '../../web';
import type { ToolDefinition, ToolResult, AgentContext } from '../types';

export interface RetrieveWebInput {
  url?: string;
  query?: string;
  mode?:
    | 'auto'
    | 'url_extraction'
    | 'web_discovery'
    | 'semantic_discovery'
    | 'specialized_data'
    | 'browser_interaction';
  interactionGoal?: string;
  requiresJavascript?: boolean;
  requiresInteraction?: boolean;
  alexandriaTool?: {
    provider: string;
    capability: string;
    options?: Record<string, unknown>;
  };
}

export interface RetrieveWebOutput {
  url: string;
  title?: string;
  description?: string;
  siteName?: string;
  markdown: string;
  contentLength: number;
  source: string;
  provider: string;
  capability: string;
  status: 'success' | 'partial';
  sources?: WebSourceReference[];
  provenance?: RetrievalProvenance;
  routing?: RetrievalRoutingMetadata;
  usageAttribution?: WebRetrievalResult['usageAttribution'];
  retrievalResult: WebRetrievalResult;
}

export const retrieveWebTool: ToolDefinition<RetrieveWebInput, RetrieveWebOutput> = {
  name: 'retrieve_web',
  description:
    'Retrieves web content, conducts web discovery, or inspects specialized connectors via the centralized CLNCH Web Intelligence Router (Firecrawl v2, Alexandria, Tavily, TinyFish, Exa).',
  schema: {
    fields: {
      url: {
        type: 'string',
        description: 'Valid public HTTP/HTTPS URL to retrieve or interact with (read-only).',
        required: false,
      },
      query: {
        type: 'string',
        description: 'Research or discovery query when searching across the web or Alexandria.',
        required: false,
      },
      mode: {
        type: 'string',
        description:
          'Routing mode: auto, url_extraction, web_discovery, semantic_discovery, specialized_data, or browser_interaction.',
        required: false,
      },
      interactionGoal: {
        type: 'string',
        description: 'Read-only extraction instruction for dynamic/browser-rendered pages.',
        required: false,
      },
      requiresJavascript: {
        type: 'boolean',
        description: 'Whether the target page requires JS rendering wait.',
        required: false,
      },
      requiresInteraction: {
        type: 'boolean',
        description: 'Whether interactive read-only browser rendering (TinyFish) is needed.',
        required: false,
      },
      alexandriaTool: {
        type: 'object',
        description: 'Optional inspected Firecrawl Alexandria tool descriptor and validated options.',
        required: false,
      },
    },
  },
  security: {
    requiresAuth: false,
    isMutation: false,
    requiresApproval: false,
  },
  validate(input: RetrieveWebInput) {
    const hasUrl = typeof input.url === 'string' && input.url.trim().length > 0;
    const hasQuery = typeof input.query === 'string' && input.query.trim().length > 0;
    const hasAlexandria = Boolean(input.alexandriaTool?.provider && input.alexandriaTool?.capability);

    if (!hasUrl && !hasQuery && !hasAlexandria) {
      return {
        valid: false,
        error: 'A valid HTTP/HTTPS URL, search query, or Alexandria tool specification is required.',
      };
    }

    if (hasUrl) {
      const check = validateTargetUrl(input.url!);
      if (!check.valid) {
        return { valid: false, error: check.error || 'Invalid or unsafe target URL.' };
      }
    }

    if (input.interactionGoal) {
      const readOnlyCheck = assertReadOnlyBrowserGoal(input.interactionGoal, false);
      if (!readOnlyCheck.allowed) {
        return { valid: false, error: readOnlyCheck.reason };
      }
    }

    return { valid: true };
  },
  async execute(input: RetrieveWebInput, _context: AgentContext): Promise<ToolResult<RetrieveWebOutput>> {
    try {
      const sanitizedAlexandriaTool = input.alexandriaTool
        ? {
            provider: String(input.alexandriaTool.provider),
            capability: String(input.alexandriaTool.capability),
            options:
              input.alexandriaTool.options && typeof input.alexandriaTool.options === 'object'
                ? input.alexandriaTool.options
                : undefined,
          }
        : undefined;

      if (input.url && _context.userId) {
        const cached = await readLinkCache(_context.userId, input.url.trim());
        if (cached) {
          return {
            success: true,
            data: {
              url: cached.url,
              title: cached.title,
              markdown: cached.markdown,
              contentLength: cached.markdown.length,
              source: 'cache',
              provider: 'cache',
              capability: 'retrieval',
              status: 'success',
              retrievalResult: {
                url: cached.url,
                content: cached.markdown,
                title: cached.title,
                provider: 'firecrawl',
                capability: 'retrieval',
                status: 'success',
                retrievedAt: cached.fetchedAt,
              },
            },
            metadata: { cacheHit: true },
          };
        }
      }

      const result = await webRouter.retrieve({
        url: input.url?.trim(),
        query: input.query?.trim(),
        userId: _context.userId || 'anonymous',
        accountId: _context.accountId || _context.userId || 'anonymous',
        sessionId: _context.sessionId,
        feature: 'agent_orchestration',
        intent: input.mode ?? 'auto',
        interactionGoal: input.interactionGoal,
        requiresJavascript: input.requiresJavascript,
        requiresInteraction: input.requiresInteraction,
        alexandriaTool: sanitizedAlexandriaTool,
        timeoutMs: 8_000,
        maxRetries: 0,
      });

      if (result.status === 'failed' || (!result.content && (!result.sources || result.sources.length === 0))) {
        return {
          success: false,
          error: result.error?.message || 'Web intelligence retrieval returned no usable content.',
          metadata: {
            provider: result.provider,
            capability: result.capability,
            errorCode: result.error?.code,
            routing: result.routing,
            usageAttribution: result.usageAttribution,
          },
        };
      }

      if (input.url && _context.userId && result.content) {
        await writeLinkCache({
          userId: _context.userId,
          url: input.url.trim(),
          title: result.title,
          markdown: result.content,
        });
      }

      return {
        success: true,
        data: {
          url: result.url || input.url?.trim() || '',
          title: result.title || (result.metadata?.title as string | undefined),
          description: result.description || (result.metadata?.description as string | undefined),
          siteName: result.metadata?.ogSiteName as string | undefined,
          markdown: result.content,
          contentLength: result.content.length,
          source: result.provider,
          provider: result.provider,
          capability: result.capability,
          status: result.status === 'partial' ? 'partial' : 'success',
          sources: result.sources,
          provenance: result.provenance,
          routing: result.routing,
          usageAttribution: result.usageAttribution,
          retrievalResult: result,
        },
        metadata: {
          source: result.provider,
          capability: result.capability,
          subCapability: result.subCapability,
          routing: result.routing,
          provenance: result.provenance,
          usageAttribution: result.usageAttribution,
        },
      };
    } catch (err: unknown) {
      if (err instanceof UsageStoreUnavailableError) {
        throw err;
      }
      const message = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        error: message,
      };
    }
  },
};
