import { UsageStoreUnavailableError } from '../../usage';
import { prepareActionFromIntent, type PreparedActionData } from '../../ai-service';
import type { OpportunityContext } from '../../context-builder';
import type { ToolDefinition, ToolResult, AgentContext } from '../types';

export interface PrepareActionInput {
  actionType: 'status_change' | 'draft_answer' | 'application_step' | 'checklist_item';
  userGoal: string;
  opportunity?: OpportunityContext;
  parameters?: Record<string, unknown>;
}

export interface PrepareActionOutput {
  preparedAction: PreparedActionData;
  requiresApproval: true;
  executionBlocked: true;
  status: 'pending_approval';
  message: string;
}

export const prepareActionTool: ToolDefinition<PrepareActionInput, PrepareActionOutput> = {
  name: 'prepare_action',
  description:
    'Prepares a structured consequential action draft or state modification for human review under "CLNCH can prepare. The human decides." Does NOT execute the action.',
  schema: {
    fields: {
      actionType: {
        type: 'string',
        description: 'Type of action: status_change, draft_answer, application_step, or checklist_item.',
        required: true,
      },
      userGoal: {
        type: 'string',
        description: 'The specific user objective or rationale for this action.',
        required: true,
      },
      opportunity: {
        type: 'object',
        description: 'Optional opportunity context. Defaults to the active opportunity in session.',
        required: false,
      },
      parameters: {
        type: 'object',
        description: 'Optional parameters to tailor the action (e.g. targetStatus, questionText, fieldName).',
        required: false,
      },
    },
  },
  security: {
    requiresAuth: true,
    isMutation: false, // Preparation itself does not mutate state
    requiresApproval: true, // The prepared action strictly requires approval before execution
    consequence: 'Prepares a structured modification proposal that remains blocked until the user explicitly approves.',
  },
  validate(input: PrepareActionInput) {
    const validActionTypes = ['status_change', 'draft_answer', 'application_step', 'checklist_item'];
    if (!input.actionType || !validActionTypes.includes(input.actionType)) {
      return {
        valid: false,
        error: `actionType must be one of: ${validActionTypes.join(', ')}.`,
      };
    }
    if (!input.userGoal || typeof input.userGoal !== 'string' || input.userGoal.trim().length === 0) {
      return { valid: false, error: 'userGoal is required and must be a non-empty string.' };
    }
    return { valid: true };
  },
  async execute(input: PrepareActionInput, context: AgentContext): Promise<ToolResult<PrepareActionOutput>> {
    const opp = input.opportunity || context.opportunity || {
      title: 'Current Inquiry',
      category: 'fellowship',
    };

    try {
      const result = await prepareActionFromIntent(
        opp,
        input.actionType,
        input.userGoal.trim(),
        context.userProfile,
        context.voiceProfile,
        input.parameters,
        {
          userId: context.userId,
          accountId: context.accountId,
          sessionId: context.sessionId,
          feature: 'ai_action_prep',
        }
      );

      // Force status to pending_approval — strictly no execution
      const preparedAction: PreparedActionData = {
        ...result.preparedAction,
        status: 'pending_approval',
      };

      return {
        success: true,
        data: {
          preparedAction,
          requiresApproval: true,
          executionBlocked: true,
          status: 'pending_approval',
          message:
            'Action proposal prepared successfully. Under the Human Decision Gate, this action is blocked and requires explicit human approval before any execution.',
        },
        metadata: {
          actionId: preparedAction.id,
          actionType: preparedAction.actionType,
          requiresApproval: true,
        },
      };
    } catch (err: unknown) {
      if (err instanceof UsageStoreUnavailableError) {
        throw err;
      }
      const message = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        error: `Action preparation failed: ${message}`,
      };
    }
  },
};
