export function extractFirstUrl(text: string): string | undefined {
  const match = text.match(/\bhttps?:\/\/[^\s<>"']+/i);
  return match?.[0];
}

export function looksLikeUrlOnly(content: string): boolean {
  return /^https?:\/\/\S+$/i.test(content.trim());
}

export function normalizeOpportunityUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    parsed.hash = '';
    parsed.hostname = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (parsed.pathname.endsWith('/') && parsed.pathname !== '/') {
      parsed.pathname = parsed.pathname.slice(0, -1);
    }
    return parsed.toString();
  } catch {
    return url.trim().toLowerCase();
  }
}

export function redditJsonUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
    if (!['reddit.com', 'old.reddit.com', 'np.reddit.com'].includes(host)) return null;
    if (!/\/comments\//.test(parsed.pathname)) return null;
    parsed.hostname = 'old.reddit.com';
    parsed.search = '';
    parsed.hash = '';
    const path = parsed.pathname.endsWith('.json') ? parsed.pathname : `${parsed.pathname.replace(/\/$/, '')}.json`;
    parsed.pathname = path;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isXPostUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    return host === 'x.com' || host === 'twitter.com' || host === 'mobile.twitter.com';
  } catch {
    return false;
  }
}

export function textFromRedditJson(raw: string): string | null {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || !parsed[0] || typeof parsed[0] !== 'object') return null;
    const listing = parsed[0] as { data?: { children?: Array<{ data?: Record<string, unknown> }> } };
    const post = listing.data?.children?.[0]?.data;
    if (!post) return null;
    const title = typeof post.title === 'string' ? post.title : '';
    const body = typeof post.selftext === 'string' ? post.selftext : '';
    const link = typeof post.url === 'string' ? post.url : '';
    const text = [title, body, link].filter(Boolean).join('\n\n').trim();
    return text || null;
  } catch {
    return null;
  }
}
