import type {
  AgentInput,
  AgentResult,
  Artifact,
  PendingHumanApprovalAction,
} from './types';
import { AgentState } from './state';
import { ToolRegistry } from './registry';
import {
  type DecisionPolicyBoundary,
  DeterministicRuleDecisionPolicy,
} from './decision-boundary';
import { JevDecisionPolicy } from './jev-decision-policy';
import { chatWithOpportunityCoach } from '../ai-service';
import {
  deriveHumanConversationTitle,
  generateContextualSuggestedActions,
} from './inquiry-context';
import type { RetrieveWebOutput } from './tools/retrieve-web.tool';
import { posthogTelemetry, UsageStoreUnavailableError } from '../usage';
import { executeHelperTurn } from './helpers/orchestrate.ts';
import { selectRelevantMemories } from '../perf/budget.ts';
import { StepTimer } from '../perf/timing.ts';

export interface AgentDependencies {
  registry: ToolRegistry;
  decisionPolicy?: DecisionPolicyBoundary;
}

/**
 * Main CLNCH Agent Orchestrator.
 * Coordinates input, understanding, capability selection, safe tool dispatch,
 * and human decision gates under the immutable rule:
 * "CLNCH can prepare. The human decides."
 *
 * Core UX Principle (Step 4):
 * CLNCH MUST UNDERSTAND BEFORE IT RECOMMENDS.
 * Initial input is CONTEXT. The user's intent is a separate concern.
 */
export class ClnchAgent {
  private registry: ToolRegistry;
  private decisionPolicy: DecisionPolicyBoundary;

  constructor(deps: AgentDependencies) {
    this.registry = deps.registry;
    if (deps.decisionPolicy) {
      this.decisionPolicy = deps.decisionPolicy;
    } else if (process.env.TYPESAFE_API_KEY && process.env.TYPESAFE_API_KEY.trim().length > 0) {
      this.decisionPolicy = new JevDecisionPolicy();
    } else {
      this.decisionPolicy = new DeterministicRuleDecisionPolicy();
    }
  }

  /**
   * Main entrypoint: orchestrates the intelligent agent inquiry lifecycle.
   */
  public async execute(input: AgentInput): Promise<AgentResult> {
    const state = new AgentState(input);
    const traceOutcome = await posthogTelemetry.runResilientTrace(
      {
        name: 'clnch_agent_inquiry',
        userId: state.userId || 'anonymous',
        accountId: state.context.accountId || state.userId || 'anonymous',
        sessionId: state.sessionId,
        feature: 'agent_orchestration',
      },
      async () => this.executeWithinTrace(input, state)
    );
    return traceOutcome.result;
  }

  private async executeWithinTrace(input: AgentInput, state: AgentState): Promise<AgentResult> {
    try {
      // 1. Stage: UNDERSTANDING
      state.transitionTo('UNDERSTANDING', `Analyzing inquiry: "${input.inquiry}"`);
      state.emitProgress('Understanding inquiry and context...');

      const timer = new StepTimer();
      const helperTurn = await timer.time('helper_route', () => executeHelperTurn({
        inquiry: input.inquiry,
        userId: state.userId,
        sessionId: state.sessionId,
        userProfile: state.context.userProfile as Record<string, unknown> | undefined,
        registry: this.registry,
        context: state.context,
        runHandoffs: Boolean(input.parameters?.runHandoffs),
      }));
      if (helperTurn.helper && helperTurn.helper !== 'direct') {
        if (helperTurn.responseMessage) state.complete(helperTurn.responseMessage);
        const result = state.toResult();
        return {
          ...result,
          helper: helperTurn.helper,
          helperReason: helperTurn.helperReason,
          helperConfidence: helperTurn.helperConfidence,
          pendingHandoffs: helperTurn.pendingHandoffs,
          confirmCard: helperTurn.confirmCard,
          needsUserInput: helperTurn.needsUserInput ?? result.needsUserInput,
          requiresHumanApproval: helperTurn.requiresHumanApproval ?? result.requiresHumanApproval,
          timings: timer.snapshot(),
        };
      }

      const urlMatch = input.inquiry.match(/https?:\/\/[^\s]+/i);
      const isDirectUrl = Boolean(urlMatch);
      let retrievedPageContent: string | undefined;
      let urlAlreadyRetrieved = false;

      // Check if URL context needs retrieval
      if (isDirectUrl && this.registry.has('retrieve_web')) {
        const targetUrl = urlMatch![0];
        let host = 'webpage';
        let pathHint = '';
        try {
          const parsedTarget = new URL(targetUrl);
          host = parsedTarget.hostname.replace(/^www\./, '');
          pathHint = parsedTarget.pathname.replace(/[-_/]/g, ' ').trim();
        } catch {
          state.fail('Invalid URL format provided.');
          return state.toResult();
        }

        state.emitProgress(`Reading webpage from ${host}...`);

        const execId = state.recordToolStart('retrieve_web', { url: targetUrl, mode: 'url_extraction' });
        const startTime = Date.now();
        const toolResult = await timer.time('retrieve_web', () => this.registry.execute(
          'retrieve_web',
          { url: targetUrl, mode: 'url_extraction' },
          state.context
        ));
        state.recordToolCompletion(execId, toolResult, Date.now() - startTime);

        if (toolResult.success && toolResult.data) {
          state.emitProgress('Analyzing content and structure...');
          const scraped = toolResult.data as RetrieveWebOutput;

          // Categorize content and determine if it's an opportunity
          const understanding = this.decisionPolicy.classifyContent
            ? await this.decisionPolicy.classifyContent({
                title: scraped.title,
                text: scraped.markdown,
                url: scraped.url,
                siteName: scraped.siteName,
              })
            : {
                category: 'webpage' as const,
                isOpportunity: false,
                title: scraped.title || host,
                summary: scraped.description || 'Webpage context',
                sourceUrl: scraped.url,
              };

          state.contentUnderstanding = understanding;
          state.conversationTitle = deriveHumanConversationTitle(understanding, input.inquiry);
          state.suggestedActions = generateContextualSuggestedActions(understanding, input.inquiry);

          // Add verified source artifact with explicit retrieval provenance
          const sourceArtifact: Artifact = {
            id: `art_src_${Date.now()}`,
            category: 'sources',
            title: scraped.title || scraped.siteName || host,
            type: 'webpage',
            url: scraped.url,
            content: scraped.description || scraped.markdown.slice(0, 400),
            metadata: {
              siteName: scraped.siteName,
              category: understanding.category,
              domain: host,
              retrieved: true,
              provider: scraped.provider,
              capability: scraped.capability,
              status: scraped.status,
              provenance: scraped.provenance,
              routing: scraped.routing,
            },
            createdAt: new Date().toISOString(),
          };
          state.addArtifact(sourceArtifact);

          const researchArtifact: Artifact = {
            id: `art_res_${Date.now() + 1}`,
            category: 'research',
            title: `${understanding.category === 'portfolio' ? 'Showcase Overview' : understanding.category === 'research_paper' ? 'Methodology & Findings' : 'Structured Insights'}`,
            type: 'structured_notes',
            content: understanding.summary,
            metadata: {
              category: understanding.category,
              isOpportunity: understanding.isOpportunity,
              provider: scraped.provider,
              provenance: scraped.provenance,
            },
            createdAt: new Date().toISOString(),
          };
          state.addArtifact(researchArtifact);

          // Only treat as opportunity if genuinely understood as one
          if (understanding.isOpportunity) {
            state.context.opportunity = {
              title: understanding.title,
              org: scraped.siteName || host,
              category: understanding.category,
              link: scraped.url,
              description: scraped.description || understanding.summary,
            };
          }

          retrievedPageContent = scraped.markdown;
          urlAlreadyRetrieved = true;
          if (scraped.status === 'partial' && scraped.provenance?.limitations?.length) {
            retrievedPageContent += `\n\nRetrieval limitation: ${scraped.provenance.limitations[0]}`;
          }
        } else {
          const errorCode = String(toolResult.metadata?.errorCode || '');
          const errorMsg = toolResult.error || 'Live content retrieval failed.';

          // Never classify or proceed on invalid URLs or blocked internal SSRF targets
          if (
            errorCode === 'SSRF_BLOCKED' ||
            errorCode === 'INVALID_URL' ||
            errorCode === 'UNTRUSTED_ACTION_BLOCKED' ||
            /prohibited|invalid url|blocked|restricted internal/i.test(errorMsg)
          ) {
            state.fail(
              `I could not retrieve the live page at ${targetUrl}. I will not guess facts from the URL alone.`
            );
            return state.toResult();
          }

          state.contentUnderstanding = {
            category: 'webpage',
            isOpportunity: false,
            title: host,
            summary: `Live page content could not be retrieved from ${targetUrl}.`,
            sourceUrl: targetUrl,
          };
          state.conversationTitle = host;
          state.addArtifact({
            id: `art_src_${Date.now()}`,
            category: 'sources',
            title: host,
            type: 'webpage',
            url: targetUrl,
            content: `Source link at ${targetUrl} (live retrieval unavailable: ${errorMsg})`,
            metadata: {
              domain: host,
              retrieved: false,
              limitation: errorMsg,
              routing: toolResult.metadata?.routing,
            },
            createdAt: new Date().toISOString(),
          });
          state.complete(
            `I could not retrieve the live page at ${targetUrl} (${errorMsg}). I will not guess facts from the URL alone. You can paste the relevant text, attach a screenshot or PDF, or try the link again.`
          );
          return state.toResult();
        }
      }

      // If not a direct URL or after retrieval, classify intent via decision boundary
      const classification = await this.decisionPolicy.classifyIntent(
        input.inquiry,
        state.context
      );
      state.currentStage = classification.suggestedStage;

      // 2. Stage: PLANNING
      state.transitionTo(
        'PLANNING',
        `Classified as ${classification.intent} (${Math.round(classification.confidence * 100)}% confidence)`
      );
      state.emitProgress('Evaluating best next action...');

      const capabilityDecision = await this.decisionPolicy.selectNextCapability(
        input.inquiry,
        state.context
      );

      // Check if capability is available in registry
      if (
        capabilityDecision.capability !== 'none' &&
        this.registry.has(capabilityDecision.capability) &&
        !(urlAlreadyRetrieved && capabilityDecision.capability === 'retrieve_web')
      ) {
        const toolName = capabilityDecision.capability;
        const toolDef = this.registry.get(toolName);

        // Draft first, then pause for approval. Preparation itself is not a mutation.
        if (toolDef?.security.requiresApproval && toolName === 'prepare_action') {
          state.emitProgress('Preparing a draft for your review...');
          const execId = state.recordToolStart(toolName, {
            actionType: 'draft_answer',
            userGoal: input.inquiry,
            ...(capabilityDecision.parameters || {}),
          });
          const startTime = Date.now();
          const toolResult = await this.registry.execute(
            toolName,
            {
              actionType: (capabilityDecision.parameters?.actionType as string) || 'draft_answer',
              userGoal: (capabilityDecision.parameters?.userGoal as string) || input.inquiry,
              ...(capabilityDecision.parameters || {}),
            },
            state.context
          );
          state.recordToolCompletion(execId, toolResult, Date.now() - startTime);

          const prepared = (toolResult.data as { preparedAction?: Record<string, unknown> } | undefined)?.preparedAction;
          const draftText =
            (typeof prepared?.description === 'string' && prepared.description) ||
            (typeof prepared?.title === 'string' && prepared.title) ||
            toolResult.error ||
            'A draft could not be generated.';

          const approvalAction: PendingHumanApprovalAction = {
            id: typeof prepared?.id === 'string' ? prepared.id : `act_${Date.now()}`,
            toolName,
            title: typeof prepared?.title === 'string' ? prepared.title : 'Review prepared draft',
            description: draftText,
            consequence:
              (typeof prepared?.consequence === 'string' && prepared.consequence) ||
              toolDef.security.consequence ||
              'Nothing is sent or changed until you approve.',
            targetPayload: {
              ...(typeof prepared?.targetPayload === 'object' && prepared.targetPayload
                ? (prepared.targetPayload as Record<string, unknown>)
                : {}),
              actionType: prepared?.actionType || 'draft_answer',
              status: 'pending_approval',
              draft: draftText,
            },
            createdAt: new Date().toISOString(),
          };

          state.addArtifact({
            id: `art_draft_${Date.now()}`,
            category: 'drafts',
            title: approvalAction.title,
            type: 'prepared_action',
            content: draftText,
            metadata: approvalAction.targetPayload,
            createdAt: new Date().toISOString(),
          });

          state.finalResponse = toolResult.success
            ? `I prepared a draft for you to review. Nothing has been sent or changed.\n\n${draftText}`
            : `I could not finish the draft (${draftText}). Nothing has been sent or changed.`;
          state.requireHumanApproval(approvalAction);
          return state.toResult();
        }

        if (toolDef?.security.requiresApproval) {
          const approvalAction: PendingHumanApprovalAction = {
            id: `act_${Date.now()}`,
            toolName,
            title: `Approve execution of ${toolName}`,
            description: `CLNCH prepared action using ${toolName} for inquiry: "${input.inquiry}"`,
            consequence: toolDef.security.consequence || 'Will modify application record upon human approval.',
            targetPayload: capabilityDecision.parameters || {},
            createdAt: new Date().toISOString(),
          };

          state.addArtifact({
            id: `art_draft_${Date.now()}`,
            category: 'drafts',
            title: approvalAction.title,
            type: 'prepared_action',
            content: `Prepared for approval: ${approvalAction.description}`,
            metadata: approvalAction.targetPayload,
            createdAt: new Date().toISOString(),
          });

          state.requireHumanApproval(approvalAction);
          return state.toResult();
        }

        // Execute read-only or pre-approved tool
        state.emitProgress(
          toolName === 'retrieve_web'
            ? 'Searching verified sources...'
            : `Gathering data via ${toolName.replace(/_/g, ' ')}...`
        );
        const execId = state.recordToolStart(toolName, capabilityDecision.parameters || {});
        const startTime = Date.now();
        const toolResult = await this.registry.execute(
          toolName,
          capabilityDecision.parameters || {},
          state.context
        );
        const toolLatencyMs = Date.now() - startTime;
        state.recordToolCompletion(execId, toolResult, toolLatencyMs);
        posthogTelemetry.recordAgentStep({
          name: `agent_tool:${toolName}`,
          toolName,
          userId: state.userId || 'anonymous',
          accountId: state.context.accountId || state.userId || 'anonymous',
          sessionId: state.sessionId,
          status: toolResult.success ? 'success' : 'failed',
          latencyMs: toolLatencyMs,
          metadata: {
            stage: state.currentStage,
          },
        });

        if (!toolResult.success) {
          const isQueryOnlyDiscovery =
            toolName === 'retrieve_web' &&
            !capabilityDecision.parameters?.url &&
            (state.taskMode === 'research' ||
              state.taskMode === 'find_opportunities' ||
              state.taskMode === 'find_people');

          if (isQueryOnlyDiscovery) {
            retrievedPageContent = `Live web search could not complete (${toolResult.error || 'provider unavailable'}). Answer strictly using loaded capture/opportunity/profile context and explicitly disclose that live web search results were unavailable.`;
          } else {
            state.fail(toolResult.error || `Tool ${toolName} failed.`);
            return state.toResult();
          }
        } else {
          // Record discovery or Alexandria specialized sources and pass to Gemini synthesis
          if (toolName === 'retrieve_web' && toolResult.data) {
            const webOut = toolResult.data as RetrieveWebOutput;
            retrievedPageContent = webOut.markdown;

            if (Array.isArray(webOut.sources)) {
              webOut.sources.slice(0, 6).forEach((src, idx) => {
                state.addArtifact({
                  id: `art_disc_src_${Date.now()}_${idx}`,
                  category: 'sources',
                  title: src.title || src.url,
                  type: 'webpage',
                  url: src.url,
                  content: src.snippet || `Source discovered via ${webOut.provider}`,
                  metadata: {
                    provider: src.provider || webOut.provider,
                    capability: webOut.capability,
                    publishedDate: src.publishedDate,
                    retrievedAt: webOut.provenance?.retrievedAt,
                    taskMode: state.taskMode,
                  },
                  createdAt: new Date().toISOString(),
                });
              });
            }

            state.addArtifact({
              id: `art_web_res_${Date.now()}`,
              category: 'research',
              title: webOut.title || 'Web Intelligence Findings',
              type: 'structured_notes',
              content: webOut.markdown.slice(0, 1200),
              metadata: {
                provider: webOut.provider,
                capability: webOut.capability,
                provenance: webOut.provenance,
                routing: webOut.routing,
                usageAttribution: webOut.usageAttribution,
                taskMode: state.taskMode,
              },
              createdAt: new Date().toISOString(),
            });
          }

          // If tool generated assessment data, store structured assessment and record research artifact
          if (toolName === 'assess_fit' && toolResult.data) {
            const fitData = toolResult.data as {
              fit_rating?: 'strong' | 'moderate' | 'weak';
              summary?: string;
              matching_criteria?: string[];
              missing_criteria?: string[];
              recommendations?: string[];
              assessment?: {
                fit_rating?: 'strong' | 'moderate' | 'weak';
                summary?: string;
                matching_criteria?: string[];
                missing_criteria?: string[];
                recommendations?: string[];
              };
            };
            const resolvedAssessment = fitData.assessment || fitData;
            if (resolvedAssessment?.summary && resolvedAssessment?.fit_rating) {
              state.assessment = {
                fit_rating: resolvedAssessment.fit_rating,
                summary: resolvedAssessment.summary,
                matching_criteria: Array.isArray(resolvedAssessment.matching_criteria)
                  ? resolvedAssessment.matching_criteria
                  : [],
                missing_criteria: Array.isArray(resolvedAssessment.missing_criteria)
                  ? resolvedAssessment.missing_criteria
                  : [],
                recommendations: Array.isArray(resolvedAssessment.recommendations)
                  ? resolvedAssessment.recommendations
                  : [],
              };
              state.addArtifact({
                id: `art_assess_${Date.now()}`,
                category: 'research',
                title: `Fit Assessment: ${resolvedAssessment.fit_rating.toUpperCase()}`,
                type: 'assessment_report',
                content: resolvedAssessment.summary,
                createdAt: new Date().toISOString(),
              });
            }
          }
        }
      }

      // Generate dynamic conversation title if not set
      if (!state.conversationTitle) {
        state.conversationTitle = deriveHumanConversationTitle(
          state.contentUnderstanding,
          input.inquiry
        );
      }

      // Generate contextual suggested actions if not set
      if (state.suggestedActions.length === 0) {
        state.suggestedActions = generateContextualSuggestedActions(
          state.contentUnderstanding,
          input.inquiry
        );
      }

      // 3. Stage: Synthesis & Conversational Response
      state.emitProgress('Synthesizing response and insights...');
      try {
        const attachments = Array.isArray(input.parameters?.attachments)
          ? (input.parameters?.attachments as Array<{ name?: string; type?: string; dataUrl?: string }>)
          : undefined;

        const includeMemoryContext = input.parameters?.includeMemoryContext !== false;
        const confirmedMemories = Array.isArray(input.parameters?.confirmedMemories)
          ? (input.parameters?.confirmedMemories as Array<{
              title: string;
              content: string;
              sourceName?: string;
              sourceUrl?: string;
            }>)
          : [];
        const relevantMemories = selectRelevantMemories(input.inquiry, confirmedMemories);
        const activeCapture =
          input.parameters?.activeCapture && typeof input.parameters.activeCapture === 'object'
            ? (input.parameters.activeCapture as {
                title?: string;
                sourceUrl?: string;
                sourceLabel?: string;
                why?: string;
                captureType?: string;
                rawContent?: string;
              })
            : null;

        const coachResponse = await timer.time('final_reason', () => chatWithOpportunityCoach(
          input.inquiry,
          state.context.opportunity || {},
          state.context.conversationHistory,
          retrievedPageContent,
          state.context.userProfile,
          state.context.voiceProfile,
          state.assessment,
          attachments,
          {
            userId: state.userId,
            accountId: state.context.accountId,
            sessionId: state.sessionId,
            feature: 'agent_orchestration',
          },
          undefined,
          {
            taskMode: state.taskMode,
            deepThink: Boolean(input.parameters?.deepThink),
            confirmedMemories: relevantMemories,
            includeMemoryContext,
            activeCapture,
            onToken: input.onToken,
          }
        ));

        if (state.taskMode === 'create' && coachResponse.source === 'gemini' && coachResponse.reply.trim()) {
          state.addArtifact({
            id: `art_create_${Date.now()}`,
            category: 'drafts',
            title: `Draft: ${state.conversationTitle || input.inquiry.slice(0, 40)}`,
            type: 'generated_draft',
            content: coachResponse.reply.trim(),
            metadata: { taskMode: 'create' },
            createdAt: new Date().toISOString(),
          });
        }

        state.complete(coachResponse.reply);
      } catch (coachErr: unknown) {
        if (coachErr instanceof UsageStoreUnavailableError) {
          throw coachErr;
        }
        console.warn('[ClnchAgent] Conversational synthesis fallback:', coachErr);
        state.complete(
          `Context resolved for "${state.conversationTitle || input.inquiry}". Ready to explore further details or answer your questions.`
        );
      }

      return {
        ...state.toResult(),
        helper: helperTurn.helper,
        helperReason: helperTurn.helperReason,
        helperConfidence: helperTurn.helperConfidence,
        pendingHandoffs: helperTurn.pendingHandoffs,
        timings: timer.snapshot(),
      };
    } catch (err: unknown) {
      if (err instanceof UsageStoreUnavailableError) {
        throw err;
      }
      const errorMessage = err instanceof Error ? err.message : String(err);
      state.fail(errorMessage);
      return state.toResult();
    }
  }

  public getRegistry(): ToolRegistry {
    return this.registry;
  }

  public getDecisionPolicy(): DecisionPolicyBoundary {
    return this.decisionPolicy;
  }
}
