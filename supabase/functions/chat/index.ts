import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { handleOptions, errorResponse, jsonResponse } from "../_shared/ai-provider.ts";
import { createAiObservationContext } from "../_shared/posthog-ai.ts";
import { assertNoForgedUserId, requireVerifiedEdgeUser } from "../_shared/auth.ts";
import {
  buildAssistantSystemPrompt,
  callAssistant,
  type OpportunityContext,
  type UserProfileContext,
  type VoiceProfileContext,
  type ConversationMessage,
} from "../_shared/context-builder.ts";

interface ChatRequest {
  message: string;
  conversationHistory?: ConversationMessage[];
  opportunity?: OpportunityContext;
  pageContent?: string;
  userId?: string;
}

Deno.serve(async (req: Request) => {
  const optionsResponse = handleOptions(req);
  if (optionsResponse) return optionsResponse;

  if (req.method !== "POST") {
    return errorResponse(405, "Method not allowed");
  }

  const auth = await requireVerifiedEdgeUser(req);
  if (auth instanceof Response) return auth;

  try {
    let body: ChatRequest;
    try {
      body = await req.json();
    } catch {
      return errorResponse(400, "Invalid JSON payload");
    }

    const forgedCheck = assertNoForgedUserId(body.userId, auth.userId);
    if (forgedCheck) return forgedCheck;

    if (!body.message?.trim()) {
      return errorResponse(400, "Message is required");
    }

    if (!body.opportunity || typeof body.opportunity !== "object") {
      return errorResponse(400, "Opportunity context is required");
    }

    const { userId, supabaseAdmin } = auth;

    // Fetch user profile and voice profile strictly for verified authenticated user
    let userProfile: UserProfileContext | undefined;
    let voiceProfile: VoiceProfileContext | undefined;

    const { data: profile } = await supabaseAdmin
      .from("user_profiles")
      .select("full_name, preferred_name, background, role_type, goals, opportunity_types")
      .eq("user_id", userId)
      .maybeSingle();

    if (profile) {
      userProfile = {
        fullName: profile.full_name ?? undefined,
        preferredName: profile.preferred_name ?? undefined,
        background: profile.background ?? undefined,
        roleType: profile.role_type ?? undefined,
        goals: profile.goals ?? undefined,
        opportunityTypes: profile.opportunity_types ?? undefined,
      };
    }

    const { data: voice } = await supabaseAdmin
      .from("voice_profiles")
      .select("tone_schema")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (voice?.tone_schema) {
      voiceProfile = { toneSchema: voice.tone_schema };
    }

    const systemPrompt = buildAssistantSystemPrompt({
      opportunity: body.opportunity,
      userProfile,
      voiceProfile,
      pageContent: body.pageContent,
    });

    const conversation: ConversationMessage[] = [
      ...(body.conversationHistory ?? []),
      { role: "user", content: body.message },
    ];

    const reply = await callAssistant(
      systemPrompt,
      conversation,
      1024,
      createAiObservationContext(userId)
    );

    return jsonResponse({ reply, source: "claude" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    if (message.includes("ANTHROPIC_API_KEY")) {
      return errorResponse(503, "AI assistant is not configured. ANTHROPIC_API_KEY must be set as a Supabase edge function secret.");
    }
    console.error("Chat error:", error);
    return errorResponse(500, `Chat failed: ${message}`);
  }
});
// edge-function-redeploy-1789330197566
