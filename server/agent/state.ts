import type { AssessmentResult } from '../context-builder';
import type {
  AgentContext,
  AgentExecutionStatus,
  AgentInput,
  AgentResult,
  AgentStep,
  Artifact,
  ClnchTaskMode,
  ContentUnderstanding,
  ContextualSuggestedAction,
  InquiryLifecycleStage,
  PendingHumanApprovalAction,
  ProgressEvent,
  ToolExecutionRecord,
  ToolResult,
} from './types';

const VALID_TASK_MODES: ClnchTaskMode[] = [
  'auto',
  'research',
  'find_opportunities',
  'find_people',
  'analyze',
  'create',
];

function resolveTaskMode(raw?: unknown): ClnchTaskMode {
  if (typeof raw === 'string' && (VALID_TASK_MODES as string[]).includes(raw)) {
    return raw as ClnchTaskMode;
  }
  return 'auto';
}

export class AgentState {
  public sessionId: string;
  public userId?: string;
  public inquiry: string;
  public currentStage: InquiryLifecycleStage;
  public taskMode: ClnchTaskMode;
  public status: AgentExecutionStatus = 'IDLE';
  
  // Execution tracking
  public currentTask?: string;
  public toolExecutions: ToolExecutionRecord[] = [];
  public steps: AgentStep[] = [];
  public pendingApproval?: PendingHumanApprovalAction;
  public error?: string;
  public finalResponse?: string;

  // Step 4: Intelligent Inquiry & UX Artifacts
  public conversationTitle?: string;
  public contentUnderstanding?: ContentUnderstanding;
  public suggestedActions: ContextualSuggestedAction[] = [];
  public artifacts: Artifact[] = [];
  public progressEvents: ProgressEvent[] = [];
  public assessment?: AssessmentResult;
  private onProgressCallback?: (event: ProgressEvent) => void;

  // Context references
  public context: AgentContext;

  constructor(input: AgentInput) {
    this.sessionId = input.sessionId || `session_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    this.userId = input.userId;
    this.inquiry = input.inquiry;
    this.currentStage = input.currentStage || 'inquiry';
    this.taskMode = resolveTaskMode(input.taskMode ?? input.parameters?.taskMode);
    this.onProgressCallback = input.onProgress;

    this.context = {
      sessionId: this.sessionId,
      userId: this.userId,
      accountId: input.accountId || this.userId,
      opportunity: input.opportunityContext,
      userProfile: input.userProfile,
      voiceProfile: input.voiceProfile,
      conversationHistory: input.conversationHistory || [],
      currentStage: this.currentStage,
      taskMode: this.taskMode,
      metadata: input.parameters || {},
      artifacts: this.artifacts,
    };
  }

  public emitProgress(statusText: string): void {
    const event: ProgressEvent = {
      stepNumber: this.progressEvents.length + 1,
      statusText,
      timestamp: new Date().toISOString(),
    };
    this.progressEvents.push(event);
    if (this.onProgressCallback) {
      try {
        this.onProgressCallback(event);
      } catch (err) {
        console.warn('[AgentState] onProgress callback threw:', err);
      }
    }
  }

  public addArtifact(artifact: Artifact): void {
    const existingIndex = this.artifacts.findIndex((a) => a.id === artifact.id);
    if (existingIndex >= 0) {
      this.artifacts[existingIndex] = artifact;
    } else {
      this.artifacts.push(artifact);
    }
    this.context.artifacts = this.artifacts;
  }

  public transitionTo(newStatus: AgentExecutionStatus, stepDescription?: string): void {
    this.status = newStatus;
    if (stepDescription) {
      this.steps.push({
        stepNumber: this.steps.length + 1,
        status: newStatus,
        description: stepDescription,
        timestamp: new Date().toISOString(),
      });
    }
  }

  public recordToolStart(toolName: string, input: Record<string, unknown>): string {
    const id = `exec_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    const record: ToolExecutionRecord = {
      id,
      toolName,
      input,
      status: 'executing',
      executedAt: new Date().toISOString(),
    };
    this.toolExecutions.push(record);
    this.transitionTo('EXECUTING_TOOL', `Executing tool: ${toolName}`);
    return id;
  }

  public recordToolCompletion(execId: string, result: ToolResult, durationMs?: number): void {
    const record = this.toolExecutions.find((r) => r.id === execId);
    if (record) {
      record.result = result;
      record.status = result.success ? 'completed' : 'failed';
      record.durationMs = durationMs;
    }
  }

  public requireHumanApproval(action: PendingHumanApprovalAction): void {
    this.pendingApproval = action;
    this.transitionTo('WAITING_FOR_APPROVAL', `Awaiting human decision for: ${action.title}`);
  }

  public complete(responseMessage: string): void {
    this.finalResponse = responseMessage;
    this.transitionTo('COMPLETED', 'Execution completed');
  }

  public fail(errorMessage: string): void {
    this.error = errorMessage;
    this.transitionTo('FAILED', `Failed: ${errorMessage}`);
  }

  /**
   * Produces a clean, client-facing result without exposing private execution scratchpad.
   */
  public toResult(): AgentResult {
    return {
      status: this.status,
      sessionId: this.sessionId,
      responseMessage: this.finalResponse || this.error || 'Agent completed operation.',
      currentStage: this.currentStage,
      taskMode: this.taskMode,
      needsUserInput: this.status === 'WAITING_FOR_USER',
      requiresHumanApproval: this.status === 'WAITING_FOR_APPROVAL' && !!this.pendingApproval,
      pendingApproval: this.pendingApproval,
      toolExecutions: this.toolExecutions,
      steps: [...this.steps],
      error: this.error,
      conversationTitle: this.conversationTitle,
      contentUnderstanding: this.contentUnderstanding,
      suggestedActions: this.suggestedActions.length > 0 ? [...this.suggestedActions] : undefined,
      artifacts: this.artifacts.length > 0 ? [...this.artifacts] : undefined,
      progressEvents: this.progressEvents.length > 0 ? [...this.progressEvents] : undefined,
      updatedOpportunity: this.context.opportunity,
      assessment: this.assessment,
    };
  }
}
