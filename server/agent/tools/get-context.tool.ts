import { fetchUserSession, fetchSessionAnswers, fetchOpportunity } from '../supabase-client';
import type { ToolDefinition, ToolResult, AgentContext, ConversationMessage } from '../types';
import type { OpportunityContext, AssessmentResult } from '../../context-builder';

export interface GetContextInput {
  sessionId?: string;
  includeHistory?: boolean;
}

export interface GetContextOutput {
  session: {
    id: string;
    opportunityTitle?: string;
    opportunityOrg?: string;
    opportunityLink?: string;
    inquiryQuery?: string;
    currentStage?: string;
    status?: string;
    lastActiveAt?: string;
  };
  opportunity?: OpportunityContext | null;
  historyCount: number;
  conversationHistory: ConversationMessage[];
  assessment?: AssessmentResult | null;
  preparedActions?: unknown[];
}

export const getContextTool: ToolDefinition<GetContextInput, GetContextOutput> = {
  name: 'get_context',
  description:
    'Retrieves the current conversation session, active opportunity, lifecycle stage, and history for the authenticated user.',
  schema: {
    fields: {
      sessionId: {
        type: 'string',
        description: 'Optional ID of the session to fetch. Defaults to the current active agent session.',
        required: false,
      },
      includeHistory: {
        type: 'boolean',
        description: 'Whether to include past conversation messages for this session.',
        required: false,
      },
    },
  },
  security: {
    requiresAuth: true,
    isMutation: false,
    requiresApproval: false,
  },
  async execute(input: GetContextInput, context: AgentContext): Promise<ToolResult<GetContextOutput>> {
    if (!context.userId || context.userId === 'anonymous') {
      return {
        success: false,
        error: 'Unauthorized: Authenticated user context is required.',
      };
    }

    const targetSessionId = input.sessionId || context.sessionId;
    if (!targetSessionId) {
      return {
        success: false,
        error: 'No sessionId provided and no active session found in context.',
      };
    }

    try {
      // 1. Fetch session from Supabase while verifying user ownership
      const { session, error, unauthorized } = await fetchUserSession(targetSessionId, context.userId);

      if (unauthorized) {
        return {
          success: false,
          error: 'Unauthorized: Session belongs to a different user.',
        };
      }

      if (error || !session) {
        // Fall back to context data if present
        if (context.sessionId === targetSessionId) {
          return {
            success: true,
            data: {
              session: {
                id: targetSessionId,
                opportunityTitle: context.opportunity?.title,
                opportunityOrg: context.opportunity?.org,
                opportunityLink: context.opportunity?.link,
                currentStage: context.currentStage,
              },
              opportunity: context.opportunity || null,
              historyCount: context.conversationHistory.length,
              conversationHistory: context.conversationHistory,
              assessment: null,
              preparedActions: [],
            },
          };
        }

        return {
          success: false,
          error: error || `Session "${targetSessionId}" not found.`,
        };
      }

      // 2. Fetch history if requested (verifying parent session + answer ownership)
      const shouldIncludeHistory = input.includeHistory !== false;
      let history: ConversationMessage[] = [];
      if (shouldIncludeHistory) {
        const rawAnswers = await fetchSessionAnswers(targetSessionId, context.userId);
        history = rawAnswers.map((a) => ({
          role: a.role,
          content: a.content,
        }));
      }

      // 3. Resolve opportunity context
      let oppContext: OpportunityContext | null = context.opportunity || null;
      if (session.opportunity_id) {
        const oppRecord = await fetchOpportunity(String(session.opportunity_id), context.userId);
        if (oppRecord) {
          oppContext = {
            title: (oppRecord.title as string) || (session.opportunity_title as string | undefined),
            org: (oppRecord.organization as string) || (session.opportunity_org as string | undefined),
            category: (oppRecord.category as string) || undefined,
            requirements: (oppRecord.requirements as string[]) || undefined,
            deadline: (oppRecord.deadline as string) || undefined,
            location: (oppRecord.location as string) || undefined,
            description: (oppRecord.description as string) || undefined,
            award_value: (oppRecord.award_value as string) || undefined,
            link: (oppRecord.link as string) || (session.opportunity_link as string | undefined),
            application_url: (oppRecord.application_url as string) || undefined,
          };
        }
      } else if (!oppContext && (session.opportunity_title || session.opportunity_link)) {
        oppContext = {
          title: session.opportunity_title as string,
          org: session.opportunity_org as string,
          link: session.opportunity_link as string,
        };
      }

      const metadata = (session.metadata as Record<string, unknown>) || {};

      return {
        success: true,
        data: {
          session: {
            id: session.id as string,
            opportunityTitle: (session.opportunity_title as string) || undefined,
            opportunityOrg: (session.opportunity_org as string) || undefined,
            opportunityLink: (session.opportunity_link as string) || undefined,
            inquiryQuery: (session.inquiry_query as string) || undefined,
            currentStage: (session.current_stage as string) || undefined,
            status: (session.status as string) || undefined,
            lastActiveAt: (session.last_active_at as string) || undefined,
          },
          opportunity: oppContext,
          historyCount: history.length,
          conversationHistory: history,
          assessment: (metadata.assessment as AssessmentResult) || null,
          preparedActions: (metadata.preparedActions as unknown[]) || [],
        },
      };
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        error: `Failed to retrieve context: ${message}`,
      };
    }
  },
};
