import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { handleOptions, errorResponse, jsonResponse } from "../_shared/ai-provider.ts";
import { createAiObservationContext } from "../_shared/posthog-ai.ts";
import { assertNoForgedUserId, requireVerifiedEdgeUser } from "../_shared/auth.ts";
import {
  buildAssessmentSystemPrompt,
  callAssessment,
  type OpportunityContext,
  type UserProfileContext,
  type AssessmentResult,
} from "../_shared/context-builder.ts";

interface AssessRequest {
  opportunity: OpportunityContext;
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
    let body: AssessRequest;
    try {
      body = await req.json();
    } catch {
      return errorResponse(400, "Invalid JSON payload");
    }

    const forgedCheck = assertNoForgedUserId(body.userId, auth.userId);
    if (forgedCheck) return forgedCheck;

    if (!body.opportunity || typeof body.opportunity !== "object") {
      return errorResponse(400, "Opportunity context is required");
    }

    const { userId, supabaseAdmin } = auth;
    let userProfile: UserProfileContext | undefined;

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

    const systemPrompt = buildAssessmentSystemPrompt({
      opportunity: body.opportunity,
      userProfile,
    });

    const assessment: AssessmentResult = await callAssessment(
      systemPrompt,
      800,
      createAiObservationContext(userId)
    );

    return jsonResponse({ assessment, source: "claude" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    if (message.includes("ANTHROPIC_API_KEY")) {
      return errorResponse(503, "Assessment is not configured. ANTHROPIC_API_KEY must be set as a Supabase edge function secret.");
    }
    console.error("Assess error:", error);
    return errorResponse(500, `Assessment failed: ${message}`);
  }
});
// edge-function-redeploy-1789330197633
