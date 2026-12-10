import type {
  AgentContext,
  ContentCategory,
  ContentUnderstanding,
  CoreCapabilityName,
  InquiryLifecycleStage,
} from './types';
import type {
  DecisionPolicyBoundary,
  DecisionIntentClassification,
  NextCapabilityDecision,
  HumanReviewDecision,
} from './decision-boundary';
import {
  DeterministicRuleDecisionPolicy,
  resolveTaskModeIntent,
  resolveTaskModeCapability,
} from './decision-boundary';
import { JevClient, type JevChoiceAnswer } from './jev-client';

/**
 * Jev Decision Policy for CLNCH.
 *
 * Implements TypeSafe System One (Jev) as a structured decision layer.
 * Enforces the architectural rule:
 *
 * STATE → NARROW TYPED QUESTIONS → STRUCTURED ANSWERS → CODE COMPOSITION
 *
 * JEV RECOMMENDS / CLASSIFIES.
 * CLNCH APPLICATION CODE DECIDES WHAT TO DO.
 *
 * Jev never executes tools or mutates application state.
 * If Jev is unavailable or an error occurs, falls back gracefully to the
 * deterministic baseline policy.
 */
export class JevDecisionPolicy implements DecisionPolicyBoundary {
  public readonly providerName = 'typesafe-jev-systemone';
  private readonly client: JevClient;
  private readonly fallbackPolicy: DeterministicRuleDecisionPolicy;

  constructor(client?: JevClient) {
    this.client = client || new JevClient();
    this.fallbackPolicy = new DeterministicRuleDecisionPolicy();
  }

  public get isConfigured(): boolean {
    return this.client.isConfigured();
  }

  /**
   * Classify user inquiry intent via narrow typed questions to Jev.
   */
  public async classifyIntent(
    inquiry: string,
    context: AgentContext
  ): Promise<DecisionIntentClassification> {
    const modeIntent = resolveTaskModeIntent(context.taskMode, inquiry);
    if (modeIntent) return modeIntent;

    if (!this.isConfigured) {
      return this.fallbackPolicy.classifyIntent(inquiry, context);
    }

    try {
      const state = {
        inquiry: inquiry.trim(),
        hasOpportunity: Boolean(context.opportunity?.title),
        opportunityTitle: context.opportunity?.title || null,
        currentStage: context.currentStage,
        hasUserProfile: Boolean(context.userProfile?.preferredName || context.userProfile?.fullName),
      };

      const response = await this.client.evaluate(state, {
        intent_category: {
          type: 'choice',
          criteria: {
            eligibility: 'User is asking if they qualify, are eligible, or fit an opportunity/grant',
            preparation: 'User wants to draft an application, write answers, or prepare a formal submission item',
            research: 'User provides a URL or asks to look up, retrieve, or research opportunity information',
            status_update: 'User is asking about application status, tracking progress, or milestones',
            inquiry: 'General question or conversational inquiry about grants, funding, or strategy',
            unclear: 'Ambiguous, greeting, or unclear input',
          },
        },
      });

      const intentAnswer = response.answers.intent_category as JevChoiceAnswer | undefined;
      const chosenIntent = (intentAnswer?.choice || 'inquiry') as DecisionIntentClassification['intent'];
      const confidence = intentAnswer?.confidence ?? 0.85;

      const stageMap: Record<DecisionIntentClassification['intent'], InquiryLifecycleStage> = {
        eligibility: 'assess',
        preparation: 'prepare',
        research: 'understand',
        status_update: 'monitor',
        inquiry: 'inquiry',
        unclear: 'inquiry',
      };

      return {
        intent: chosenIntent,
        confidence,
        suggestedStage: stageMap[chosenIntent] || 'inquiry',
      };
    } catch (err: unknown) {
      console.warn('[JevDecisionPolicy] Intent classification error, using deterministic fallback:', err);
      return this.fallbackPolicy.classifyIntent(inquiry, context);
    }
  }

  /**
   * Determine next capability using structured questions to Jev combined by CLNCH code.
   *
   * Design: Does NOT ask Jev "what tool should CLNCH run".
   * Instead asks narrow questions regarding state requirements, and CLNCH code
   * deterministically composes the tool selection.
   */
  public async selectNextCapability(
    inquiry: string,
    context: AgentContext
  ): Promise<NextCapabilityDecision> {
    const text = inquiry.trim().toLowerCase();

    // Fast-path deterministic rule: If the text directly starts with a URL, always retrieve
    if (text.startsWith('http://') || text.startsWith('https://')) {
      return {
        capability: 'retrieve_web',
        parameters: { url: inquiry.trim(), mode: 'url_extraction' },
        reason: 'Inquiry contains a direct URL requiring web intelligence retrieval.',
      };
    }

    const modeDecision = resolveTaskModeCapability(context.taskMode, inquiry, context);
    if (modeDecision) return modeDecision;

    if (!this.isConfigured) {
      return this.fallbackPolicy.selectNextCapability(inquiry, context);
    }

    try {
      const state = {
        inquiry: inquiry.trim(),
        hasOpportunity: Boolean(context.opportunity?.title),
        opportunityTitle: context.opportunity?.title || null,
        hasUserProfile: Boolean(context.userProfile?.preferredName || context.userProfile?.fullName),
        hasVoiceProfile: Boolean(context.voiceProfile?.toneSchema),
        lifecycleStage: context.currentStage,
      };

      const response = await this.client.evaluate(state, {
        primary_task: {
          type: 'choice',
          criteria: {
            retrieve_url: 'Inquiry contains a new external web URL or explicitly asks to fetch or scrape a web page link',
            web_discovery: 'Inquiry explicitly asks to search the web or find external sources/connectors',
            assess_eligibility: 'Inquiry asks whether the applicant qualifies, meets criteria, or is eligible for the opportunity',
            prepare_application_draft: 'Inquiry asks to draft, write, prepare, or generate an application answer, proposal, or step',
            profile_inquiry: 'Inquiry is specifically asking about applicant profile details or past achievements',
            context_lookup: 'Inquiry is asking for details, deadlines, or general information regarding the opportunity',
          },
        },
      });

      const taskAnswer = (response.answers.primary_task as JevChoiceAnswer | undefined)?.choice;

      // CLNCH deterministic code composition based on structured Jev judgments:
      if (taskAnswer === 'retrieve_url') {
        const urlMatch = inquiry.match(/https?:\/\/[^\s]+/i);
        return urlMatch
          ? {
              capability: 'retrieve_web',
              parameters: { url: urlMatch[0], mode: 'url_extraction' },
              reason: 'Jev classified request as requiring external web page ingestion.',
            }
          : {
              capability: 'retrieve_web',
              parameters: { query: inquiry.trim(), mode: 'web_discovery' },
              reason: 'Jev classified request as requiring external web lookup.',
            };
      }

      if (taskAnswer === 'web_discovery') {
        return {
          capability: 'retrieve_web',
          parameters: { query: inquiry.trim(), mode: 'auto' },
          reason: 'Jev classified request as requiring external web discovery.',
        };
      }

      if (taskAnswer === 'assess_eligibility') {
        return context.opportunity?.title
          ? {
              capability: 'assess_fit',
              reason: 'Jev classified request as requiring eligibility and fit assessment.',
            }
          : {
              capability: 'none',
              reason: 'Eligibility inquiry without active opportunity record; handle conversationally.',
            };
      }

      if (taskAnswer === 'prepare_application_draft') {
        return {
          capability: 'prepare_action',
          parameters: {
            actionType: 'draft_answer',
            title: 'Draft Application Response',
            intent: inquiry.trim(),
          },
          reason: 'Jev classified request as requiring consequential action preparation.',
        };
      }

      if (taskAnswer === 'profile_inquiry' && !context.userProfile) {
        return {
          capability: 'get_profile',
          reason: 'Jev classified request as requiring applicant profile intelligence.',
        };
      }

      if (context.userId) {
        return {
          capability: 'get_context',
          reason: 'CLNCH routing: Gathering authenticated contextual intelligence for inquiry.',
        };
      }

      return {
        capability: 'none',
        reason: 'CLNCH routing: Proceed directly to conversational synthesis.',
      };
    } catch (err: unknown) {
      console.warn('[JevDecisionPolicy] Capability selection error, using deterministic fallback:', err);
      return this.fallbackPolicy.selectNextCapability(inquiry, context);
    }
  }

  /**
   * Evaluate whether an action requires Human Approval.
   *
   * Core principle: "CLNCH can prepare. The human decides."
   * Jev evaluates risk/mutation parameters, but CLNCH application code retains
   * final, authoritative veto: mutation actions ALWAYS require human review.
   */
  public async evaluateHumanReviewRequirement(
    actionType: string,
    payload: Record<string, unknown>
  ): Promise<HumanReviewDecision> {
    // Authoritative hardcoded CLNCH mutation list
    const knownMutations = [
      'status_change',
      'application_step',
      'draft_answer',
      'checklist_item',
      'prepare_action',
      'request_approval',
    ];
    const isKnownMutation = knownMutations.includes(actionType);

    if (!this.isConfigured) {
      return this.fallbackPolicy.evaluateHumanReviewRequirement(actionType, payload);
    }

    try {
      const state = {
        actionType,
        payloadKeys: Object.keys(payload || {}),
        isKnownMutation,
      };

      const response = await this.client.evaluate(state, {
        mutates_application_state: {
          type: 'choice',
          criteria: {
            yes: 'Action creates, modifies, deletes, or persists records or application status in the database',
            no: 'Action is purely read-only information gathering without modifying database records',
          },
        },
        consequence_severity: {
          type: 'choice',
          criteria: {
            high: 'Modifies user application workspace, formal progress, or draft answers',
            low: 'No persistent impact or external change',
          },
        },
      });

      const mutationAnswer = (response.answers.mutates_application_state as JevChoiceAnswer | undefined)?.choice;
      const severityAnswer = (response.answers.consequence_severity as JevChoiceAnswer | undefined)?.choice;

      // CLNCH Rule: If Jev says yes OR known mutation list says yes, review is REQUIRED.
      const requiresReview = isKnownMutation || mutationAnswer === 'yes' || severityAnswer === 'high';

      return {
        requiresReview,
        actionTitle: `Approve ${actionType.replace(/_/g, ' ')}`,
        consequence: requiresReview
          ? 'Executing this will record or mutate opportunity application state in your workspace.'
          : 'Read-only action. No mutation.',
        targetPayload: payload,
      };
    } catch (err: unknown) {
      console.warn('[JevDecisionPolicy] Human review evaluation error, using deterministic fallback:', err);
      return this.fallbackPolicy.evaluateHumanReviewRequirement(actionType, payload);
    }
  }

  /**
   * Classify content type and determine if it represents an opportunity using Jev System One questions.
   * "CLNCH MUST UNDERSTAND BEFORE IT RECOMMENDS."
   */
  public async classifyContent(content: {
    title?: string;
    text: string;
    url?: string;
    siteName?: string;
  }): Promise<ContentUnderstanding> {
    if (!this.isConfigured) {
      return this.fallbackPolicy.classifyContent(content);
    }

    try {
      const state = {
        title: content.title || '',
        siteName: content.siteName || '',
        url: content.url || '',
        textSnippet: content.text.slice(0, 1200),
      };

      const response = await this.client.evaluate(state, {
        content_category: {
          type: 'choice',
          criteria: {
            portfolio: 'Personal design, developer, or creative works portfolio, projects showcase',
            company: 'Corporate or organization overview, services, company profile',
            job: 'Employment vacancy, role opening, hiring notice, salary/responsibilities',
            scholarship: 'Student scholarship, academic tuition aid, educational grant',
            fellowship: 'Funded residency, fellow program, leadership stipend',
            grant: 'Non-dilutive grant, research funding, catalyst prize',
            accelerator: 'Startup incubator, founder accelerator, cohort venture batch',
            university_programme: 'University degree, master/PhD program, academic course',
            research_paper: 'Academic publication, arXiv paper, scientific study, literature',
            article: 'News article, blog post, editorial essay, analysis',
            product: 'Commercial product page, SaaS application, tool landing page',
            contact_page: 'Contact directory, contact us form, inquiry page',
            form: 'Application form, survey, questionnaire',
            document: 'Terms of service, legal policy, manual, documentation',
            webpage: 'General informational webpage or website',
          },
        },
        is_actionable_opportunity: {
          type: 'choice',
          criteria: {
            yes: 'Content is an open application, competition, grant, job, scholarship, or fellowship with requirements',
            no: 'Content is general reading, a personal portfolio, company page, research article, or contact form',
          },
        },
      });

      const catAnswer = response.answers.content_category as JevChoiceAnswer | undefined;
      const catChoice = catAnswer?.choice;
      const oppChoice = (response.answers.is_actionable_opportunity as JevChoiceAnswer | undefined)?.choice;

      const category = (catChoice || 'webpage') as ContentCategory;
      const isOpportunity = oppChoice === 'yes';

      return {
        category,
        isOpportunity,
        title: content.title || content.siteName || `${category.replace(/_/g, ' ')}`,
        summary: `Understood as ${category.replace(/_/g, ' ')}. ${isOpportunity ? 'Represents an active opportunity.' : 'Informational context.'}`,
        sourceUrl: content.url,
        confidence: catAnswer?.confidence ?? 0.9,
      };
    } catch (err: unknown) {
      console.warn('[JevDecisionPolicy] classifyContent error, falling back to deterministic baseline:', err);
      return this.fallbackPolicy.classifyContent(content);
    }
  }
}
