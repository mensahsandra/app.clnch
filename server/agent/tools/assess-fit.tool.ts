import { UsageStoreUnavailableError } from '../../usage';
import { assessOpportunityEligibility } from '../../ai-service';
import type { OpportunityContext, AssessmentResult } from '../../context-builder';
import type { ToolDefinition, ToolResult, AgentContext } from '../types';

export interface AssessFitInput {
  opportunity?: OpportunityContext;
}

export interface AssessFitOutput {
  fit_rating: 'strong' | 'moderate' | 'weak';
  summary: string;
  matching_criteria: string[];
  missing_criteria: string[];
  recommendations: string[];
  source: string;
}

export const assessFitTool: ToolDefinition<AssessFitInput, AssessFitOutput> = {
  name: 'assess_fit',
  description:
    'Evaluates applicant eligibility and fit against opportunity requirements using the user profile.',
  schema: {
    fields: {
      opportunity: {
        type: 'object',
        description: 'Opportunity context containing requirements, category, and description to assess.',
        required: false,
      },
    },
  },
  security: {
    requiresAuth: false,
    isMutation: false,
    requiresApproval: false,
  },
  validate(input: AssessFitInput) {
    if (input.opportunity && typeof input.opportunity !== 'object') {
      return { valid: false, error: 'Opportunity must be a valid object.' };
    }
    return { valid: true };
  },
  async execute(input: AssessFitInput, context: AgentContext): Promise<ToolResult<AssessFitOutput>> {
    const oppToAssess = input.opportunity || context.opportunity;

    if (!oppToAssess || (!oppToAssess.title && !oppToAssess.requirements?.length && !oppToAssess.description)) {
      return {
        success: false,
        error: 'Cannot assess fit: Opportunity context with requirements or description is required.',
      };
    }

    try {
      const userProfile = context.userProfile;
      const result = await assessOpportunityEligibility(oppToAssess, userProfile, {
        userId: context.userId,
        accountId: context.accountId,
        sessionId: context.sessionId,
        feature: 'ai_assessment',
      });

      return {
        success: true,
        data: {
          fit_rating: result.assessment.fit_rating,
          summary: result.assessment.summary,
          matching_criteria: result.assessment.matching_criteria,
          missing_criteria: result.assessment.missing_criteria,
          recommendations: result.assessment.recommendations,
          source: result.source,
        },
        metadata: {
          evaluatedAgainstProfile: !!userProfile,
        },
      };
    } catch (err: unknown) {
      if (err instanceof UsageStoreUnavailableError) {
        throw err;
      }
      const message = err instanceof Error ? err.message : String(err);
      return {
        success: false,
        error: `Assessment failed: ${message}`,
      };
    }
  },
};
