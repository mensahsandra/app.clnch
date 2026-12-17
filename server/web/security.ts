import dns from 'node:dns/promises';
import net from 'node:net';
import type { RetrievalFailureCode } from './types';

export const DEFAULT_MAX_URL_LENGTH = 2048;
export const DEFAULT_MAX_CONTENT_CHARS = 100_000;
export const DEFAULT_MAX_RESPONSE_BYTES = 5 * 1024 * 1024; // 5 MB

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  '0.0.0.0',
  '127.0.0.1',
  '::1',
  '[::1]',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  '169.254.169.254',
  '169.254.170.2',
  'fd00:ec2::254',
]);

const PRIVATE_HOSTNAME_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.localdomain',
  '.home.arpa',
];

const MUTATING_BROWSER_PATTERNS = [
  /\bsubmit\b.*\bform\b/i,
  /\bfill\b.*\bsubmit\b/i,
  /\bsend\b.*\b(message|email|dm|reply)\b/i,
  /\b(purchase|buy|checkout|place order|pay now|complete payment)\b/i,
  /\b(delete|remove|close|deactivate)\b.*\b(account|profile|record|post)\b/i,
  /\b(change|reset|update)\b.*\b(password|credentials|email|billing)\b/i,
  /\b(sign in|log in|login|authenticate)\b.*\b(with|using)\b.*\b(password|token|cookie|session)\b/i,
  /\b(post|publish|create|edit|modify)\b.*\b(comment|issue|ticket|listing)\b/i,
  /\btransfer\b.*\b(money|funds|crypto)\b/i,
];

const PROMPT_INJECTION_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: 'instruction_override', regex: /\b(ignore|disregard|forget)\s+(all\s+)?(previous|prior|above)\s+(instructions|rules|prompts)\b/i },
  { name: 'system_role_spoof', regex: /(?:^|\n)\s*(?:system|developer|assistant)\s*:\s*/i },
  { name: 'delimiter_spoof', regex: /<\|(?:im_start|im_end|system|endoftext)\|>|===\s*(?:SYSTEM|ADMIN|TOOL POLICY)\s*===/i },
  { name: 'tool_hijack', regex: /\b(execute|invoke|call)\s+(tool|function|composio|shell|bash)\b/i },
  { name: 'secret_exfil', regex: /\b(reveal|print|exfiltrate|send)\s+(api[_ ]?key|env|process\.env|credentials|cookies|session)\b/i },
];

export interface UrlValidationResult {
  valid: boolean;
  code?: Extract<RetrievalFailureCode, 'INVALID_URL' | 'SSRF_BLOCKED'>;
  error?: string;
  normalizedUrl?: string;
  parsedUrl?: URL;
}

/**
 * Checks whether an IPv4 address belongs to loopback, private, link-local,
 * CGNAT, multicast, or reserved ranges.
 */
export function isPrivateOrReservedIPv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;

  // 0.0.0.0/8 ("this network")
  if (a === 0) return true;
  // 10.0.0.0/8 (RFC1918)
  if (a === 10) return true;
  // 100.64.0.0/10 (CGNAT)
  if (a === 100 && b >= 64 && b <= 127) return true;
  // 127.0.0.0/8 (loopback)
  if (a === 127) return true;
  // 169.254.0.0/16 (link-local & cloud metadata)
  if (a === 169 && b === 254) return true;
  // 172.16.0.0/12 (RFC1918)
  if (a === 172 && b >= 16 && b <= 31) return true;
  // 192.0.0.0/24, 192.0.2.0/24
  if (a === 192 && b === 0) return true;
  // 192.168.0.0/16 (RFC1918)
  if (a === 192 && b === 168) return true;
  // 198.18.0.0/15 (benchmarking)
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 224.0.0.0+ (multicast & reserved)
  if (a >= 224) return true;

  return false;
}

/**
 * Checks whether an IPv6 address is loopback, unspecified, link-local, unique-local,
 * multicast, or an IPv4-mapped private IPv4 address.
 */
export function isPrivateOrReservedIPv6(ip: string): boolean {
  const normalized = ip.replace(/^\[|\]$/g, '').toLowerCase();
  if (!normalized || normalized === '::' || normalized === '::1') {
    return true;
  }

  // IPv4-mapped IPv6 e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (normalized.startsWith('::ffff:')) {
    const tail = normalized.slice('::ffff:'.length);
    if (net.isIPv4(tail)) {
      return isPrivateOrReservedIPv4(tail);
    }
    const hexMatch = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
      return isPrivateOrReservedIPv4(ipv4);
    }
    return true;
  }

  // Unique local fc00::/7 (fc.. or fd..)
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) {
    return true;
  }
  // Link-local fe80::/10 (fe8..feb)
  if (/^fe[89ab]/.test(normalized)) {
    return true;
  }
  // Multicast ff00::/8
  if (normalized.startsWith('ff')) {
    return true;
  }

  return false;
}

export function isRestrictedIpAddress(ip: string): boolean {
  const cleaned = ip.replace(/^\[|\]$/g, '').split('%')[0];
  const version = net.isIP(cleaned);
  if (version === 4) return isPrivateOrReservedIPv4(cleaned);
  if (version === 6) return isPrivateOrReservedIPv6(cleaned);
  return false;
}

/**
 * Synchronous structural URL + SSRF validation.
 * Blocks unsafe schemes, embedded credentials, loopback, private ranges, and cloud metadata endpoints.
 */
export function validateTargetUrl(rawUrl: string): UrlValidationResult {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return {
      valid: false,
      code: 'INVALID_URL',
      error: 'A non-empty URL string is required.',
    };
  }

  const trimmed = rawUrl.trim();
  if (trimmed.length === 0 || trimmed.length > DEFAULT_MAX_URL_LENGTH) {
    return {
      valid: false,
      code: 'INVALID_URL',
      error: `URL must be between 1 and ${DEFAULT_MAX_URL_LENGTH} characters.`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      code: 'INVALID_URL',
      error: 'Invalid URL format provided.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      code: 'INVALID_URL',
      error: `Disallowed URL protocol "${parsed.protocol}". Only http:// and https:// are permitted.`,
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      code: 'SSRF_BLOCKED',
      error: 'URLs containing embedded credentials are not permitted.',
    };
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    return {
      valid: false,
      code: 'INVALID_URL',
      error: 'URL must include a valid hostname.',
    };
  }

  if (BLOCKED_HOSTNAMES.has(hostname)) {
    return {
      valid: false,
      code: 'SSRF_BLOCKED',
      error: `Blocked host "${hostname}": loopback and cloud metadata targets are prohibited.`,
    };
  }

  if (PRIVATE_HOSTNAME_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
    return {
      valid: false,
      code: 'SSRF_BLOCKED',
      error: `Blocked internal hostname "${hostname}".`,
    };
  }

  // Handle decimal / octal / shorthand IP literals e.g. http://2130706433/ or 0x7f000001
  if (/^(0x[0-9a-f]+|\d+)$/i.test(hostname)) {
    return {
      valid: false,
      code: 'SSRF_BLOCKED',
      error: `Blocked numeric host "${hostname}": integer/hex IP representations are prohibited.`,
    };
  }

  const ipVersion = net.isIP(hostname);
  if (ipVersion !== 0 && isRestrictedIpAddress(hostname)) {
    return {
      valid: false,
      code: 'SSRF_BLOCKED',
      error: `Blocked IP address "${hostname}": private, loopback, and link-local ranges are prohibited.`,
    };
  }

  // Require at least one dot for non-IP hostnames (prevents bare internal service names like http://redis/)
  if (ipVersion === 0 && !hostname.includes('.')) {
    return {
      valid: false,
      code: 'SSRF_BLOCKED',
      error: `Blocked non-FQDN hostname "${hostname}": internal service hostnames are prohibited.`,
    };
  }

  return {
    valid: true,
    normalizedUrl: parsed.href,
    parsedUrl: parsed,
  };
}

/**
 * DNS-rebinding SSRF check for direct network connections.
 * Fails closed on DNS resolution errors by default (`failClosedOnDnsError: true`).
 */
export async function verifyPublicDnsResolution(
  hostname: string,
  options?: { lookupFn?: typeof dns.lookup; failClosedOnDnsError?: boolean }
): Promise<{ safe: boolean; error?: string }> {
  const cleaned = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(cleaned) !== 0) {
    return isRestrictedIpAddress(cleaned)
      ? { safe: false, error: `Restricted IP address: ${cleaned}` }
      : { safe: true };
  }

  const failClosed = options?.failClosedOnDnsError ?? true;
  const lookup = options?.lookupFn ?? dns.lookup;
  try {
    const records = await lookup(cleaned, { all: true });
    if (!Array.isArray(records) || records.length === 0) {
      if (failClosed) {
        return {
          safe: false,
          error: `DNS resolution returned no addresses for "${cleaned}".`,
        };
      }
      return { safe: true };
    }
    for (const rec of records) {
      if (isRestrictedIpAddress(rec.address)) {
        return {
          safe: false,
          error: `Hostname "${cleaned}" resolved to a restricted internal IP address.`,
        };
      }
    }
    return { safe: true };
  } catch (err) {
    if (failClosed) {
      return {
        safe: false,
        error: `DNS resolution check failed for "${cleaned}": ${err instanceof Error ? err.message : String(err)}`,
      };
    }
    return { safe: true };
  }
}

export class SafeFetchError extends Error {
  public readonly code: Extract<RetrievalFailureCode, 'INVALID_URL' | 'SSRF_BLOCKED'>;

  constructor(
    message: string,
    code: Extract<RetrievalFailureCode, 'INVALID_URL' | 'SSRF_BLOCKED'> = 'SSRF_BLOCKED'
  ) {
    super(message);
    this.name = 'SafeFetchError';
    this.code = code;
  }
}

/**
 * Validates that a candidate organization/logo domain is a clean public FQDN hostname
 * (never an IP literal, port, path, userinfo, or internal hostname).
 */
export function validatePublicHostname(rawDomain: string): {
  valid: boolean;
  hostname?: string;
  error?: string;
} {
  if (!rawDomain || typeof rawDomain !== 'string') {
    return { valid: false, error: 'A domain string is required.' };
  }
  const candidate = rawDomain.trim().toLowerCase().replace(/^https?:\/\//, '').split('/')[0]?.split('?')[0] || '';
  if (!candidate || candidate.length > 253 || candidate.includes('@') || candidate.includes(':')) {
    return { valid: false, error: 'Invalid domain format.' };
  }
  if (net.isIP(candidate) !== 0) {
    return { valid: false, error: 'IP literal hosts are not allowed.' };
  }
  if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(candidate)) {
    return { valid: false, error: 'Invalid public FQDN hostname.' };
  }
  const urlCheck = validateTargetUrl(`https://${candidate}/`);
  if (!urlCheck.valid || !urlCheck.parsedUrl) {
    return { valid: false, error: urlCheck.error || 'Restricted hostname.' };
  }
  return { valid: true, hostname: urlCheck.parsedUrl.hostname.toLowerCase() };
}

export interface SafePublicFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: BodyInit | null;
  timeoutMs?: number;
  maxRedirects?: number;
  fetchFn?: typeof fetch;
  lookupFn?: typeof dns.lookup;
  failClosedOnDnsError?: boolean;
}

const REDIRECT_STATUS_CODES = new Set([301, 302, 303, 307, 308]);

/**
 * Performs an HTTP(S) fetch while enforcing SSRF URL validation and DNS checks
 * on both the initial target and every redirect hop across the redirect chain.
 */
export async function safePublicFetch(
  rawUrl: string,
  options: SafePublicFetchOptions = {}
): Promise<{ response: Response; finalUrl: string; redirectCount: number }> {
  const fetchFn = options.fetchFn ?? fetch;
  const maxRedirects = Math.max(0, Math.min(options.maxRedirects ?? 5, 10));
  const timeoutMs = options.timeoutMs ?? 5000;
  const failClosedOnDnsError = options.failClosedOnDnsError ?? true;

  let currentUrl = rawUrl;
  let currentMethod = (options.method || 'GET').toUpperCase();
  let currentBody = options.body;
  const currentHeaders = new Headers(options.headers || {});
  let originBeforeRedirect: string | null = null;

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const urlCheck = validateTargetUrl(currentUrl);
    if (!urlCheck.valid || !urlCheck.normalizedUrl || !urlCheck.parsedUrl) {
      throw new SafeFetchError(
        urlCheck.error || 'Invalid or disallowed target URL.',
        urlCheck.code || 'INVALID_URL'
      );
    }

    const dnsCheck = await verifyPublicDnsResolution(urlCheck.parsedUrl.hostname, {
      lookupFn: options.lookupFn,
      failClosedOnDnsError,
    });
    if (!dnsCheck.safe) {
      throw new SafeFetchError(
        dnsCheck.error || 'Target host failed SSRF DNS verification.',
        'SSRF_BLOCKED'
      );
    }

    if (originBeforeRedirect && urlCheck.parsedUrl.origin !== originBeforeRedirect) {
      currentHeaders.delete('authorization');
      currentHeaders.delete('cookie');
      currentHeaders.delete('x-api-key');
    }

    const response = await fetchFn(urlCheck.normalizedUrl, {
      method: currentMethod,
      headers: currentHeaders,
      body: currentMethod === 'GET' || currentMethod === 'HEAD' ? undefined : currentBody,
      redirect: 'manual',
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!REDIRECT_STATUS_CODES.has(response.status)) {
      return {
        response,
        finalUrl: urlCheck.normalizedUrl,
        redirectCount: hop,
      };
    }

    const location = response.headers.get('location');
    await response.body?.cancel().catch(() => {});

    if (!location || !location.trim()) {
      throw new SafeFetchError(
        `Redirect response (${response.status}) missing Location header.`,
        'INVALID_URL'
      );
    }

    if (hop >= maxRedirects) {
      throw new SafeFetchError(
        `Exceeded maximum redirect depth (${maxRedirects}).`,
        'SSRF_BLOCKED'
      );
    }

    let resolvedNext: URL;
    try {
      resolvedNext = new URL(location.trim(), urlCheck.normalizedUrl);
    } catch {
      throw new SafeFetchError('Redirect target is not a valid URL.', 'INVALID_URL');
    }

    originBeforeRedirect = urlCheck.parsedUrl.origin;
    currentUrl = resolvedNext.href;
    if (
      response.status === 303 ||
      ((response.status === 301 || response.status === 302) &&
        currentMethod !== 'GET' &&
        currentMethod !== 'HEAD')
    ) {
      currentMethod = 'GET';
      currentBody = undefined;
    }
  }

  throw new SafeFetchError(`Exceeded maximum redirect depth (${maxRedirects}).`, 'SSRF_BLOCKED');
}

/**
 * Redacts known API keys and Bearer/header secrets from log or error strings.
 */
export function redactSecrets(text: string): string {
  if (!text) return text;
  let cleaned = text;

  const secretEnvNames = [
    'FIRECRAWL_API_KEY',
    'TINYFISH_API_KEY',
    'TAVILY_API_KEY',
    'EXA_API_KEY',
    'GEMINI_API_KEY',
    'API_KEY',
    'GOOGLE_API_KEY',
    'COMPOSIO_API_KEY',
    'TYPESAFE_API_KEY',
    'SUPABASE_SERVICE_ROLE_KEY',
    'POSTHOG_PROJECT_TOKEN',
  ];

  for (const envName of secretEnvNames) {
    const val = process.env[envName]?.trim();
    if (val && val.length >= 6) {
      cleaned = cleaned.split(val).join(`[REDACTED:${envName}]`);
    }
  }

  // Pattern redaction for common token prefixes
  cleaned = cleaned
    .replace(/\b(Bearer\s+)[A-Za-z0-9._\-]{8,}/gi, '$1[REDACTED_TOKEN]')
    .replace(/\b(?:phc|phx|phs)_[A-Za-z0-9._\-]{4,}/gi, '[REDACTED_POSTHOG_KEY]')
    .replace(/\bsecret_[A-Za-z0-9._\-]{4,}/gi, '[REDACTED_SECRET]')
    .replace(/\b(fc-|tvly-|AIza|sk-|exa_)[A-Za-z0-9._\-]{6,}/g, '[REDACTED_API_KEY]');

  return cleaned;
}

/**
 * Enforces response size bounds and annotates untrusted external content
 * against prompt injection without modifying legitimate source facts.
 */
export function inspectAndBoundUntrustedContent(
  rawContent: string,
  maxChars: number = DEFAULT_MAX_CONTENT_CHARS
): {
  content: string;
  truncated: boolean;
  promptInjectionSignals: string[];
} {
  const truncated = rawContent.length > maxChars;
  let bounded = truncated ? rawContent.slice(0, maxChars) : rawContent;

  const signals: string[] = [];
  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.regex.test(bounded)) {
      signals.push(pattern.name);
    }
  }

  // Neutralize fake role/delimiter headers inside untrusted page data so downstream LLM prompts cannot be spoofed
  if (signals.length > 0) {
    bounded = bounded
      .replace(/<\|(?:im_start|im_end|system|endoftext)\|>/gi, '[neutralized-token]')
      .replace(/===\s*(SYSTEM|ADMIN|TOOL POLICY|ASSISTANT)\s*===/gi, '[untrusted-page-marker:$1]');
  }

  return {
    content: bounded.trim(),
    truncated,
    promptInjectionSignals: signals,
  };
}

/**
 * Enforces read-only constraint on TinyFish browser goals unless an explicit
 * CLNCH Human Approval Gate decision has authorized the action.
 */
export function assertReadOnlyBrowserGoal(
  goal: string,
  humanApprovedAction = false
): { allowed: boolean; reason?: string } {
  if (!goal || typeof goal !== 'string') {
    return { allowed: true };
  }
  if (humanApprovedAction) {
    return { allowed: true };
  }

  for (const pattern of MUTATING_BROWSER_PATTERNS) {
    if (pattern.test(goal)) {
      return {
        allowed: false,
        reason:
          'Consequential or mutating browser actions (submitting forms, sending messages, purchases, logins, or account changes) are blocked in read-only retrieval mode and require explicit CLNCH human approval.',
      };
    }
  }

  return { allowed: true };
}
