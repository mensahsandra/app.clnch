export interface ScrapeResult {
  markdown: string;
  metadata: {
    title?: string;
    description?: string;
    ogSiteName?: string;
  };
  source: 'firecrawl' | 'fallback';
}

export function getFirecrawlApiKey(): string | null {
  return process.env.FIRECRAWL_API_KEY?.trim() || null;
}

export async function scrapeUrl(url: string): Promise<ScrapeResult> {
  const apiKey = getFirecrawlApiKey();

  if (!apiKey) {
    throw new Error(
      'Web extraction provider is unconfigured: FIRECRAWL_API_KEY is not set in server environment.'
    );
  }

  // Use Firecrawl v1 scrape endpoint
  try {
    const response = await fetch('https://api.firecrawl.dev/v1/scrape', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        url,
        formats: ['markdown'],
      }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
      const errMsg =
        data.error || data.message || `Firecrawl request failed with status ${response.status}`;
      throw new Error(`Firecrawl API error: ${errMsg}`);
    }

    const payload = data.data || data;
    const markdown = payload.markdown || '';

    if (!markdown || markdown.trim().length < 40) {
      throw new Error(
        'The target webpage returned empty or insufficient content. It may be behind an authentication wall or require client-side execution.'
      );
    }

    return {
      markdown: markdown.trim(),
      metadata: {
        title: payload.metadata?.title || undefined,
        description: payload.metadata?.description || undefined,
        ogSiteName: payload.metadata?.ogSiteName || undefined,
      },
      source: 'firecrawl',
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    // As per specification: If Firecrawl is unavailable, do not silently treat a fallback as equivalent.
    // Return a clear error identifying the Firecrawl failure.
    throw new Error(`Web extraction failed via Firecrawl: ${message}`);
  }
}
