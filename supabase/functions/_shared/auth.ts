import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import { errorResponse } from "./ai-provider.ts";

export interface VerifiedEdgeAuthResult {
  userId: string;
  supabaseAdmin: SupabaseClient;
}

/**
 * Verifies the incoming Authorization Bearer JWT with Supabase Auth.
 * Rejects missing, placeholder, invalid, or expired tokens with HTTP 401.
 * Never derives user identity from client-supplied request body fields.
 */
export async function requireVerifiedEdgeUser(
  req: Request
): Promise<VerifiedEdgeAuthResult | Response> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")?.trim() ?? "";
  const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim() ?? "";

  if (!supabaseUrl || !supabaseServiceKey) {
    return errorResponse(503, "Supabase privileged environment configuration missing");
  }

  const authHeader = req.headers.get("Authorization")?.trim() ?? "";
  if (!authHeader.startsWith("Bearer ")) {
    return errorResponse(401, "Authentication required");
  }

  const token = authHeader.slice("Bearer ".length).trim();
  if (!token || token === "placeholder-anon-key" || token.length < 16) {
    return errorResponse(401, "Authentication required");
  }

  const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  const { data, error } = await supabaseAdmin.auth.getUser(token);
  if (error || !data?.user?.id) {
    return errorResponse(401, "Invalid or expired authentication token");
  }

  return {
    userId: data.user.id,
    supabaseAdmin,
  };
}

/**
 * Rejects forged client-supplied userId parameters if provided.
 */
export function assertNoForgedUserId(
  bodyUserId: unknown,
  verifiedUserId: string
): Response | null {
  if (
    typeof bodyUserId === "string" &&
    bodyUserId.trim().length > 0 &&
    bodyUserId.trim() !== verifiedUserId
  ) {
    return errorResponse(403, "Forbidden: cannot act on behalf of another user");
  }
  return null;
}

function isBlockedEdgeIpv4(ip: string): boolean {
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

/**
 * Validates outbound URL targets in Edge Functions against scheme and internal/metadata SSRF targets.
 */
export function validateEdgeTargetUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl?: string;
  error?: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, error: "Invalid URL format" };
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { valid: false, error: "Only http:// and https:// URLs are permitted" };
  }

  if (parsed.username || parsed.password) {
    return { valid: false, error: "Credentials in target URLs are not permitted" };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    !host ||
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host === "::" ||
    host === "::1" ||
    host.startsWith("fe80:") ||
    host.startsWith("fc") ||
    host.startsWith("fd") ||
    host.includes("::ffff:")
  ) {
    return { valid: false, error: "Target host is restricted" };
  }

  if (/^\d+$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return { valid: false, error: "Numeric host encodings are not permitted" };
  }

  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    if (isBlockedEdgeIpv4(host)) {
      return { valid: false, error: "Private or reserved IP targets are restricted" };
    }
  } else if (!host.includes(".")) {
    return { valid: false, error: "Target host must be a valid public domain" };
  }

  return { valid: true, normalizedUrl: parsed.href };
}

