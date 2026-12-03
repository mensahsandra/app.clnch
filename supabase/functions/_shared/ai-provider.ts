export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

export interface AIMessage {
  role: "user" | "assistant";
  content: string;
}

export interface AIOptions {
  system: string;
  messages: AIMessage[];
  maxTokens?: number;
  model?: string;
  responseMimeType?: string;
}

export interface AIResult {
  text: string;
  source: string;
}

export function getGeminiApiKey(): string | null {
  return Deno.env.get("GEMINI_API_KEY") ?? null;
}

export function getAnthropicApiKey(): string | null {
  return Deno.env.get("ANTHROPIC_API_KEY") ?? null;
}

const GEMINI_CANDIDATE_MODELS = ["gemini-3.6-flash", "gemini-3.8-flash", "gemini-flash-latest"];

export async function callGemini(opts: AIOptions): Promise<AIResult> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured. Set it as a Supabase edge function secret.");
  }

  const contents = [
    ...(opts.system ? [{ role: "user", parts: [{ text: `SYSTEM INSTRUCTIONS:\n${opts.system}` }] }, { role: "model", parts: [{ text: "Understood." }] }] : []),
    ...opts.messages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
  ];

  let lastError: unknown;

  for (const model of GEMINI_CANDIDATE_MODELS) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents,
          generationConfig: {
            maxOutputTokens: opts.maxTokens ?? 1200,
            ...(opts.responseMimeType ? { responseMimeType: opts.responseMimeType } : {}),
          },
        }),
      });

      if (!response.ok) {
        const errText = await response.text();
        throw new Error(`Gemini ${model} API error (${response.status}): ${errText}`);
      }

      const data = await response.json();
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      if (text) {
        return { text, source: "gemini" };
      }
    } catch (err) {
      console.warn(`[Edge Function] Gemini model ${model} failed, attempting fallback...`, err);
      lastError = err;
    }
  }

  throw new Error(`Gemini generation failed: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

// Aliased callClaude to callGemini when Anthropic is unavailable or preferred
export async function callClaude(opts: AIOptions): Promise<AIResult> {
  // If GEMINI_API_KEY is present, use Gemini directly
  if (getGeminiApiKey()) {
    return callGemini(opts);
  }

  // Otherwise fallback to Anthropic
  const apiKey = getAnthropicApiKey();
  if (!apiKey) {
    throw new Error("Neither GEMINI_API_KEY nor ANTHROPIC_API_KEY is configured.");
  }

  const model = opts.model ?? "claude-sonnet-4-20250514";
  const maxTokens = opts.maxTokens ?? 1024;

  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      system: opts.system,
      messages: opts.messages,
    }),
  });

  if (!response.ok) {
    const err = await response.text();
    throw new Error(`Claude API error (${response.status}): ${err}`);
  }

  const data = await response.json();
  const text = data.content?.[0]?.text ?? "";
  return { text, source: "claude" };
}

export function errorResponse(status: number, message: string): Response {
  return new Response(
    JSON.stringify({ error: message }),
    { status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}

export function jsonResponse(data: unknown, status = 200): Response {
  return new Response(
    JSON.stringify(data),
    { status, headers: { ...corsHeaders, "Content-Type": "application/json" } }
  );
}

export function handleOptions(req: Request): Response | null {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  return null;
}
