export interface AiObservationContext {
  distinctId?: string;
  traceId: string;
  sessionId: string;
}

interface AiGeneration {
  context: AiObservationContext;
  model: string;
  provider: 'anthropic' | 'gemini' | 'openai';
  input: Array<{ role: string; content: unknown }>;
  output?: string;
  latency: number;
  maxTokens?: number;
  httpStatus?: number;
  inputTokens?: number;
  outputTokens?: number;
  error?: unknown;
}

const posthogKey = Deno.env.get("POSTHOG_KEY");
const posthogHost = Deno.env.get("POSTHOG_HOST");

if (!posthogKey && !Deno.env.get("DENO_DEPLOYMENT_ID")) {
  console.warn("POSTHOG_KEY variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_KEY is configured");
}
if (!posthogHost && !Deno.env.get("DENO_DEPLOYMENT_ID")) {
  console.warn("POSTHOG_HOST variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_HOST is configured");
}

export function createAiObservationContext(distinctId?: string): AiObservationContext {
  return {
    distinctId,
    traceId: crypto.randomUUID(),
    sessionId: `edge-process-${Deno.pid}`,
  };
}

export function captureAiGeneration(generation: AiGeneration): void {
  if (!posthogKey || !posthogHost) return;

  void fetch(`${posthogHost.replace(/\/$/, "")}/i/v0/e/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      api_key: posthogKey,
      event: "$ai_generation",
      properties: {
        distinct_id: generation.context.distinctId ?? generation.context.sessionId,
        $ai_trace_id: generation.context.traceId,
        $ai_session_id: generation.context.sessionId,
        $ai_model: generation.model,
        $ai_provider: generation.provider,
        $ai_input: generation.input,
        ...(generation.output ? { $ai_output_choices: [{ role: "assistant", content: generation.output }] } : {}),
        $ai_latency: generation.latency,
        ...(generation.maxTokens ? { $ai_max_tokens: generation.maxTokens } : {}),
        ...(generation.httpStatus ? { $ai_http_status: generation.httpStatus } : {}),
        ...(generation.inputTokens ? { $ai_input_tokens: generation.inputTokens } : {}),
        ...(generation.outputTokens ? { $ai_output_tokens: generation.outputTokens } : {}),
        ...(generation.error ? { $ai_is_error: true, $ai_error: String(generation.error) } : {}),
      },
    }),
  }).catch((error) => {
    console.warn("[PostHog AI] Failed to capture generation:", error);
  });
}
