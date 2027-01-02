import type { ToolRegistry } from '../registry.ts';
import type { AgentContext, AgentResult } from '../types.ts';
import { routeHelper } from './router.ts';
import { runHelper } from './run.ts';
import { listHandoffs, updateHandoffStatus } from './memory.ts';
import type { HelperId, HelperTurnInput } from './types.ts';

export async function runQueuedHandoffs(userId: string, registry: ToolRegistry, context: AgentContext) {
  const pending = (await listHandoffs(userId)).filter((row) => row.status === 'queued');
  const ran = [];
  for (const handoff of pending.slice(0, 3)) {
    await updateHandoffStatus(userId, handoff.id, 'working');
    const helper = (['jobs', 'scholarships', 'funding', 'interview', 'direct'].includes(handoff.to_helper)
      ? handoff.to_helper
      : 'direct') as HelperId;
    const result = await runHelper(
      helper,
      {
        inquiry: typeof handoff.payload.inquiry === 'string' ? handoff.payload.inquiry : handoff.reason,
        userId,
        sessionId: context.sessionId,
      },
      registry,
      context,
    );
    const updated = await updateHandoffStatus(userId, handoff.id, 'waiting_on_user', {
      responseMessage: result.responseMessage,
    });
    ran.push(updated);
  }
  return ran;
}

export async function executeHelperTurn(input: {
  inquiry: string;
  userId?: string;
  sessionId: string;
  userProfile?: Record<string, unknown>;
  registry: ToolRegistry;
  context: AgentContext;
  runHandoffs?: boolean;
}): Promise<Partial<AgentResult> & {
  helper: string;
  helperReason: string;
  helperConfidence: number;
  pendingHandoffs: unknown[];
  confirmCard?: unknown;
}> {
  if (!input.userId) {
    return {
      helper: 'direct',
      helperReason: 'Sign in to use specialist helpers.',
      helperConfidence: 0,
      pendingHandoffs: [],
      responseMessage: 'Sign in to use specialist helpers.',
      needsUserInput: true,
    };
  }

  if (input.runHandoffs || /\b(run|process) (pending )?handoffs?\b/i.test(input.inquiry)) {
    const ran = await runQueuedHandoffs(input.userId, input.registry, input.context);
    const pendingHandoffs = await listHandoffs(input.userId);
    return {
      helper: 'direct',
      helperReason: 'Processed queued handoffs because you asked.',
      helperConfidence: 1,
      pendingHandoffs,
      responseMessage: ran.length
        ? `Ran ${ran.length} queued handoff(s). Review the results before anything is saved.`
        : 'No queued handoffs were waiting.',
      needsUserInput: true,
    };
  }

  const route = await routeHelper(input.inquiry);
  if (route.helper === 'ask_user') {
    return {
      helper: 'ask_user',
      helperReason: route.reason,
      helperConfidence: route.confidence,
      pendingHandoffs: await listHandoffs(input.userId),
      responseMessage: `I am not sure which helper should take this. ${route.reason} Reply with jobs, scholarships, funding, interview, or direct.`,
      needsUserInput: true,
    };
  }

  if (route.helper === 'direct') {
    return {
      helper: 'direct',
      helperReason: route.reason,
      helperConfidence: route.confidence,
      pendingHandoffs: await listHandoffs(input.userId),
    };
  }

  const turnInput: HelperTurnInput = {
    inquiry: input.inquiry,
    userId: input.userId,
    sessionId: input.sessionId,
    userProfile: input.userProfile,
  };
  const result = await runHelper(route.helper, turnInput, input.registry, input.context);
  return {
    helper: result.helper,
    helperReason: route.reason,
    helperConfidence: route.confidence,
    pendingHandoffs: await listHandoffs(input.userId),
    confirmCard: result.confirmCard,
    responseMessage: `${result.responseMessage}\n\nHelper: ${result.helper}. Why: ${route.reason}`,
    needsUserInput: result.needsUserInput,
    status: result.confirmCard ? 'WAITING_FOR_APPROVAL' : 'COMPLETED',
    requiresHumanApproval: Boolean(result.confirmCard),
  };
}
