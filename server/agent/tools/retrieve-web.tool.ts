import { scrapeUrl, type ScrapeResult } from '../../web-intelligence';
import type { ToolDefinition, ToolResult, AgentContext } from '../types';

export interface RetrieveWebInput {
  url: string;
}

export interface RetrieveWebOutput {
  url: string;
  title?: string;
  description?: string;
  siteName?: string;
  markdown: string;
  contentLength: number;
  source: string;
  status: 'success';
}

export const retrieveWebTool: ToolDefinition<RetrieveWebInput, RetrieveWebOutput> = {
  name: 'retrieve_web',
  description:
    'Retrieves clean markdown webpage content and metadata from a target URL via Firecrawl web intelligence.',
  schema: {
    fields: {
      url: {
        type: 'string',
        description: 'The valid HTTP/HTTPS URL of the opportunity or webpage to retrieve.',
        required: true,
      },
    },
  },
  security: {
    requiresAuth: false,
    isMutation: false,
    requiresApproval: false,
  },
  validate(input: RetrieveWebInput) {
    if (!input.url || typeof input.url !== 'string') {
      return { valid: false, error: 'A valid URL string is required.' };
    }
    try {
      const parsed = new URL(input.url.trim());
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { valid: false, error: 'URL must use http or https protocol.' };
      }
    } catch {
      return { valid: false, error: 'Invalid URL format provided.' };
    }
    return { valid: true };
  },
  async execute(input: RetrieveWebInput, _context: AgentContext): Promise<ToolResult<RetrieveWebOutput>> {
    try {
      const url = input.url.trim();
      const scraped: ScrapeResult = await scrapeUrl(url);

      return {
        success: true,
        data: {
          url,
          title: scraped.metadata.title,
          description: scraped.metadata.description,
          siteName: scraped.metadata.ogSiteName,
          markdown: scraped.markdown,
          contentLength: scraped.markdown.length,
          source: scraped.source,
          status: 'success',
        },
        metadata: {
          source: scraped.source,
        },
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        error: message,
      };
    }
  },
};
