import { fetchUserProfile, fetchVoiceProfile } from '../supabase-client';
import type { ToolDefinition, ToolResult, AgentContext } from '../types';
import type { UserProfileContext, VoiceProfileContext } from '../../context-builder';

export interface GetProfileInput {
  includeVoiceProfile?: boolean;
}

export interface GetProfileOutput {
  userId: string;
  userProfile?: UserProfileContext | null;
  voiceProfile?: VoiceProfileContext | null;
}

export const getProfileTool: ToolDefinition<GetProfileInput, GetProfileOutput> = {
  name: 'get_profile',
  description:
    'Retrieves the authenticated user profile and voice style guide for personalized context and tone matching.',
  schema: {
    fields: {
      includeVoiceProfile: {
        type: 'boolean',
        description: 'Whether to include the user voice and tone schema. Defaults to true.',
        required: false,
      },
    },
  },
  security: {
    requiresAuth: true,
    isMutation: false,
    requiresApproval: false,
  },
  async execute(input: GetProfileInput, context: AgentContext): Promise<ToolResult<GetProfileOutput>> {
    // Strictly isolate to context.userId: cannot query other users
    const userId = context.userId;
    if (!userId) {
      return {
        success: false,
        error: 'Authentication required: No authenticated user ID found in context.',
      };
    }

    try {
      // 1. Fetch user profile
      let profile = context.userProfile || null;
      if (!profile) {
        profile = await fetchUserProfile(userId);
      }

      // 2. Fetch voice profile if requested
      const shouldIncludeVoice = input.includeVoiceProfile !== false;
      let voice: VoiceProfileContext | null = context.voiceProfile || null;
      if (shouldIncludeVoice && !voice) {
        voice = await fetchVoiceProfile(userId);
      }

      return {
        success: true,
        data: {
          userId,
          userProfile: profile
            ? {
                fullName: profile.fullName,
                preferredName: profile.preferredName,
                background: profile.background,
                roleType: profile.roleType,
                goals: profile.goals,
                opportunityTypes: profile.opportunityTypes,
              }
            : null,
          voiceProfile: voice?.toneSchema ? { toneSchema: voice.toneSchema } : null,
        },
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        error: `Failed to retrieve user profile: ${message}`,
      };
    }
  },
};
