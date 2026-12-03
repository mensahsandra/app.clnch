import type { ToolDefinition, ToolResult, AgentContext, PendingHumanApprovalAction } from '../types';

export interface RequestApprovalInput {
  actionId: string;
  actionType: string;
  title: string;
  description: string;
  consequence: string;
  targetPayload?: Record<string, unknown>;
}

export interface RequestApprovalOutput {
  pendingApproval: PendingHumanApprovalAction;
  status: 'waiting_for_approval';
  executionHalted: true;
  handoffTarget: 'HumanApprovalModal';
  message: string;
}

export const requestApprovalTool: ToolDefinition<RequestApprovalInput, RequestApprovalOutput> = {
  name: 'request_approval',
  description:
    'Hands off a prepared consequential action to the human user for approval. Halts autonomous execution under "CLNCH can prepare. The human decides."',
  schema: {
    fields: {
      actionId: {
        type: 'string',
        description: 'Unique identifier of the prepared action proposal.',
        required: true,
      },
      actionType: {
        type: 'string',
        description: 'The category/type of the action proposal.',
        required: true,
      },
      title: {
        type: 'string',
        description: 'Clear, human-readable title of the proposed modification.',
        required: true,
      },
      description: {
        type: 'string',
        description: 'Description of what this action accomplishes for the user.',
        required: true,
      },
      consequence: {
        type: 'string',
        description: 'Explicit explanation of what will change or be committed upon human approval.',
        required: true,
      },
      targetPayload: {
        type: 'object',
        description: 'Key-value modifications to apply upon user approval.',
        required: false,
      },
    },
  },
  security: {
    requiresAuth: true,
    isMutation: false, // Handoff itself is not a mutation; it blocks execution
    requiresApproval: true,
    consequence: 'Yields execution to the user. No mutation is committed without explicit human consent.',
  },
  validate(input: RequestApprovalInput) {
    if (!input.actionId || typeof input.actionId !== 'string') {
      return { valid: false, error: 'actionId is required.' };
    }
    if (!input.title || typeof input.title !== 'string') {
      return { valid: false, error: 'title is required.' };
    }
    if (!input.consequence || typeof input.consequence !== 'string') {
      return { valid: false, error: 'consequence explanation is required.' };
    }
    return { valid: true };
  },
  async execute(input: RequestApprovalInput, _context: AgentContext): Promise<ToolResult<RequestApprovalOutput>> {
    const pendingApproval: PendingHumanApprovalAction = {
      id: input.actionId,
      toolName: 'request_approval',
      title: input.title.trim(),
      description: input.description.trim(),
      consequence: input.consequence.trim(),
      targetPayload: input.targetPayload || {},
      createdAt: new Date().toISOString(),
    };

    return {
      success: true,
      data: {
        pendingApproval,
        status: 'waiting_for_approval',
        executionHalted: true,
        handoffTarget: 'HumanApprovalModal',
        message:
          'Action submitted to Human Decision Gate. Execution is halted until the user approves or rejects via the UI.',
      },
      metadata: {
        actionId: pendingApproval.id,
        requiresApproval: true,
        haltExecution: true,
        status: 'waiting_for_approval',
      },
    };
  },
};
