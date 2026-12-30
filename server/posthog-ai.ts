import { PostHog } from 'posthog-node';

export interface AiObservationContext {
  distinctId?: string;
  traceId: string;
  sessionId: string;
}

interface AiGeneration {
  context: AiObservationContext;
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  latency: number;
  error?: unknown;
}

const posthogKey = process.env.POSTHOG_KEY || process.env.POSTHOG_PROJECT_TOKEN;
const posthogHost = process.env.POSTHOG_HOST;

if (!posthogKey && process.env.NODE_ENV !== 'production') {
  console.warn('POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_PROJECT_TOKEN is configured');
}
if (!posthogHost && process.env.NODE_ENV !== 'production') {
  console.warn('POSTHOG_HOST variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once POSTHOG_HOST is configured');
}

export const posthog = posthogKey && posthogHost
  ? new PostHog(posthogKey, {
      host: posthogHost,
      enableExceptionAutocapture: false,
    })
  : null;

export function createAiObservationContext(distinctId?: string): AiObservationContext {
  return {
    distinctId,
    traceId: crypto.randomUUID(),
    sessionId: `server-process-${process.pid}`,
  };
}

export function captureAiGeneration(generation: AiGeneration): void {
  if (!posthog) return;

  try {
    posthog.capture({
      distinctId: generation.context.distinctId ?? generation.context.sessionId,
      event: '$ai_generation',
      properties: {
        $ai_trace_id: generation.context.traceId,
        $ai_session_id: generation.context.sessionId,
        $ai_model: generation.model,
        $ai_provider: 'gemini',
        $ai_input_tokens: generation.inputTokens ?? 0,
        $ai_output_tokens: generation.outputTokens ?? 0,
        $ai_latency: generation.latency,
        ...(generation.error
          ? { $ai_is_error: true }
          : {}),
      },
    });
  } catch (error) {
    console.warn('[PostHog AI] Failed to enqueue generation:', error);
  }
}
