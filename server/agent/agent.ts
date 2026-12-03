import type {
  AgentContext,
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
  buildNaturalInitialResponse,
} from './inquiry-context';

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

    try {
      // 1. Stage: UNDERSTANDING
      state.transitionTo('UNDERSTANDING', `Analyzing inquiry: "${input.inquiry}"`);
      state.emitProgress('Understanding inquiry and context...');

      const urlMatch = input.inquiry.match(/https?:\/\/[^\s]+/i);
      const isDirectUrl = Boolean(urlMatch);

      // Check if URL context needs retrieval
      if (isDirectUrl && this.registry.has('retrieve_web')) {
        const targetUrl = urlMatch![0];
        const host = new URL(targetUrl).hostname.replace(/^www\./, '');
        state.emitProgress(`Reading webpage from ${host}...`);

        const execId = state.recordToolStart('retrieve_web', { url: targetUrl });
        const startTime = Date.now();
        const toolResult = await this.registry.execute('retrieve_web', { url: targetUrl }, state.context);
        state.recordToolCompletion(execId, toolResult, Date.now() - startTime);

        if (toolResult.success && toolResult.data) {
          state.emitProgress('Analyzing content and structure...');
          const scraped = toolResult.data as {
            url: string;
            title?: string;
            description?: string;
            siteName?: string;
            markdown: string;
          };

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

          // Add verified artifacts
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

          // Generate natural conversational response
          state.emitProgress('Synthesizing response and recommendations...');
          const initialResponse = buildNaturalInitialResponse(
            understanding,
            scraped.markdown.slice(0, 800),
            input.inquiry
          );

          state.complete(initialResponse);
          return state.toResult();
        } else {
          // Graceful handling when external URL cannot be live-scraped (e.g. offline sandbox or external block)
          state.emitProgress('Analyzing URL context and structure...');
          const pathHint = new URL(targetUrl).pathname.replace(/[-_/]/g, ' ').trim();
          const fallbackText = `${pathHint ? `${pathHint} ` : ''}${host} portfolio works projects case studies`;

          const understanding = this.decisionPolicy.classifyContent
            ? await this.decisionPolicy.classifyContent({
                title: pathHint || host,
                text: fallbackText,
                url: targetUrl,
                siteName: host,
              })
            : {
                category: 'webpage' as const,
                isOpportunity: false,
                title: pathHint || host,
                summary: `Webpage context from ${targetUrl}`,
                sourceUrl: targetUrl,
              };

          state.contentUnderstanding = understanding;
          state.conversationTitle = deriveHumanConversationTitle(understanding, input.inquiry);
          state.suggestedActions = generateContextualSuggestedActions(understanding, input.inquiry);

          state.addArtifact({
            id: `art_src_${Date.now()}`,
            category: 'sources',
            title: understanding.title,
            type: 'webpage',
            url: targetUrl,
            content: `Source link at ${targetUrl}`,
            metadata: { domain: host, retrieved: false },
            createdAt: new Date().toISOString(),
          });

          state.addArtifact({
            id: `art_res_${Date.now() + 1}`,
            category: 'research',
            title: `${understanding.category === 'portfolio' ? 'Showcase Overview' : 'Page Context'}`,
            type: 'structured_notes',
            content: understanding.summary,
            metadata: { category: understanding.category },
            createdAt: new Date().toISOString(),
          });

          if (understanding.isOpportunity) {
            state.context.opportunity = {
              title: understanding.title,
              org: host,
              category: understanding.category,
              link: targetUrl,
              description: understanding.summary,
            };
          }

          state.emitProgress('Synthesizing response and recommendations...');
          const initialResponse = buildNaturalInitialResponse(understanding, undefined, input.inquiry);
          state.complete(initialResponse);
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
      state.transitionTo('PLANNING', `Classified as ${classification.intent} (${Math.round(classification.confidence * 100)}% confidence)`);
      state.emitProgress('Evaluating best next action...');

      const capabilityDecision = await this.decisionPolicy.selectNextCapability(
        input.inquiry,
        state.context
      );

      // Check if capability is available in registry
      if (capabilityDecision.capability !== 'none' && this.registry.has(capabilityDecision.capability)) {
        const toolName = capabilityDecision.capability;
        const toolDef = this.registry.get(toolName);

        // Security check: Mutation & Approval requirement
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

          // Also record draft artifact for prepared action
          const draftArtifact: Artifact = {
            id: `art_draft_${Date.now()}`,
            category: 'drafts',
            title: approvalAction.title,
            type: 'prepared_action',
            content: `Prepared for approval: ${approvalAction.description}`,
            metadata: approvalAction.targetPayload,
            createdAt: new Date().toISOString(),
          };
          state.addArtifact(draftArtifact);

          state.requireHumanApproval(approvalAction);
          return state.toResult();
        }

        // Execute read-only or pre-approved tool
        state.emitProgress(`Gathering data via ${toolName.replace(/_/g, ' ')}...`);
        const execId = state.recordToolStart(toolName, capabilityDecision.parameters || {});
        const startTime = Date.now();
        const toolResult = await this.registry.execute(
          toolName,
          capabilityDecision.parameters || {},
          state.context
        );
        state.recordToolCompletion(execId, toolResult, Date.now() - startTime);

        if (!toolResult.success) {
          state.fail(toolResult.error || `Tool ${toolName} failed.`);
          return state.toResult();
        }

        // If tool generated assessment data, record research artifact
        if (toolName === 'assess_fit' && toolResult.data) {
          const fitData = toolResult.data as { assessment?: { summary?: string; fit_rating?: string } };
          if (fitData.assessment?.summary) {
            state.addArtifact({
              id: `art_assess_${Date.now()}`,
              category: 'research',
              title: `Fit Assessment: ${fitData.assessment.fit_rating?.toUpperCase() || 'EVALUATED'}`,
              type: 'assessment_report',
              content: fitData.assessment.summary,
              createdAt: new Date().toISOString(),
            });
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

        const coachResponse = await chatWithOpportunityCoach(
          input.inquiry,
          state.context.opportunity || {},
          state.context.conversationHistory,
          undefined,
          state.context.userProfile,
          state.context.voiceProfile,
          undefined,
          attachments
        );

        state.complete(coachResponse.reply);
      } catch (coachErr: unknown) {
        console.warn('[ClnchAgent] Conversational synthesis fallback:', coachErr);
        state.complete(
          `Context resolved for "${state.conversationTitle || input.inquiry}". Ready to explore further details or answer your questions.`
        );
      }

      return state.toResult();
    } catch (err: unknown) {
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
