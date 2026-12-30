import type {
  ContextualSuggestionCapabilityFlags,
  ContextualSuggestionItem,
  ContextualSuggestionsRequest,
  ContextualSuggestionsResponse,
} from '../types/intelligence';
import { fetchContextualSuggestions } from '../services/intelligenceService';

export interface FallbackCapabilitiesHint {
  geminiConfigured?: boolean;
  webDiscoveryReady?: boolean;
  webExtractionReady?: boolean;
  includeProfileContext?: boolean;
  hasProfileContext?: boolean;
}

const CONTEXT_KIND_LABELS: Record<string, string> = {
  scholarship: 'Scholarship',
  university_programme: 'University programme',
  job: 'Job role',
  research_task: 'Research task',
  fellowship: 'Fellowship',
  grant: 'Grant',
  accelerator: 'Accelerator',
  research_paper: 'Research paper',
  company: 'Organization',
  portfolio: 'Portfolio',
  article: 'Article',
  contact_page: 'Contact page',
  form: 'Application form',
  general: 'Conversation',
};

export function formatSuggestionContextLabel(contextKind?: string): string {
  if (!contextKind) return 'Next steps';
  return CONTEXT_KIND_LABELS[contextKind] || 'Next steps';
}

function resolveClientFallbackContextKind(req: ContextualSuggestionsRequest): string {
  const cat = req.contentUnderstanding?.category;
  const oppCat = (req.opportunityContext?.category || '').toLowerCase();
  const combined = [
    req.opportunityContext?.title,
    req.opportunityContext?.description,
    req.contentUnderstanding?.title,
    req.contentUnderstanding?.summary,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (cat === 'scholarship' || oppCat === 'scholarship' || /\bscholarship\b/i.test(combined)) {
    return 'scholarship';
  }
  if (
    cat === 'university_programme' ||
    oppCat === 'university_programme' ||
    (/\b(master|msc|phd|bachelor|university|master school)\b/i.test(combined) &&
      /\b(programme|program|admissions|tuition|degree)\b/i.test(combined))
  ) {
    return 'university_programme';
  }
  if (
    cat === 'job' ||
    oppCat === 'job' ||
    oppCat === 'internship' ||
    /\b(job|role|engineer|developer|hiring|cv|resume)\b/i.test(combined)
  ) {
    return 'job';
  }
  if (cat && cat !== 'webpage' && cat !== 'unknown') {
    return cat;
  }
  if (
    req.activeResearchTask ||
    req.taskMode === 'research' ||
    (req.artifacts || []).some((a) => a.category === 'sources' || a.category === 'research')
  ) {
    return 'research_task';
  }
  return 'general';
}

/**
 * Lightweight client fallback used ONLY if /api/agent/suggestions fails or user is offline.
 * Strictly honors known capability flags so disconnected capabilities are never advertised.
 */
export function buildFallbackContextualSuggestions(
  req: ContextualSuggestionsRequest,
  hint: FallbackCapabilitiesHint = {}
): ContextualSuggestionsResponse {
  const contextKind = resolveClientFallbackContextKind(req);
  const geminiReady = Boolean(hint.geminiConfigured);
  const webDiscoveryReady = Boolean(hint.webDiscoveryReady);
  const webExtractionReady = Boolean(hint.webExtractionReady);
  const profileReady = Boolean(hint.includeProfileContext !== false && hint.hasProfileContext);
  const hasSourceUrl = Boolean(
    req.opportunityContext?.application_url ||
      req.opportunityContext?.link ||
      req.opportunityContext?.sourceUrl ||
      req.contentUnderstanding?.sourceUrl
  );
  const webVerifyReady = (hasSourceUrl && webExtractionReady) || webDiscoveryReady;

  const caps: ContextualSuggestionCapabilityFlags = {
    authenticated: false,
    registeredTools: geminiReady ? ['assess_fit', 'prepare_action', 'get_context'] : [],
    webDiscoveryReady,
    webExtractionReady,
    geminiReady,
    fitAssessmentReady: geminiReady,
    prepareActionReady: geminiReady,
    profileContextReady: profileReady,
    composioConnectedApps: [],
  };

  const recentText = [
    ...req.messages.map((m) => m.content),
    req.targetMessage?.content || '',
  ]
    .join('\n')
    .toLowerCase();

  const subject =
    req.opportunityContext?.title ||
    req.contentUnderstanding?.title ||
    'this topic';

  const items: ContextualSuggestionItem[] = [];

  if (contextKind === 'scholarship') {
    if (webVerifyReady && geminiReady && !/verified official application requirements/.test(recentText)) {
      items.push({
        id: 'verify_official_requirements',
        label: 'Verify official application requirements',
        description: 'Cross-check official rules against the primary page',
        instruction: `Verify the official application requirements and eligibility rules for ${subject}.`,
        category: 'verify',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['web_source_verification', 'chat_reasoning'],
        priority: 95,
      });
    }
    if (geminiReady && profileReady && !req.assessment) {
      items.push({
        id: 'check_eligibility_profile',
        label: 'Check eligibility against my profile',
        description: 'Compare requirements with your saved background and goals',
        instruction: `Check my eligibility against my profile for ${subject}.`,
        category: 'eligibility',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['assess_fit', 'profile_context'],
        usesProfile: true,
        priority: 92,
      });
    }
    if (geminiReady && !req.opportunityContext?.deadline) {
      items.push({
        id: 'find_application_deadlines',
        label: 'Find application deadlines',
        description: 'Check current cycle cutoffs and decision dates',
        instruction: `Find the exact application deadlines for ${subject}.`,
        category: 'deadline',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 86,
      });
    }
    if (geminiReady) {
      items.push({
        id: 'calculate_uncovered_costs',
        label: 'Calculate uncovered costs',
        description: 'Estimate out-of-pocket living, travel, or fee expenses',
        instruction: `Calculate uncovered costs and out-of-pocket expenses for ${subject}.`,
        category: 'financial',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 80,
      });
    }
    if (webDiscoveryReady && geminiReady) {
      items.push({
        id: 'find_similar_scholarships',
        label: 'Find similar scholarships',
        description: 'Discover comparable awards and backup options',
        instruction: `Find similar scholarships comparable to ${subject}.`,
        category: 'discovery',
        taskMode: 'find_opportunities',
        requiresApproval: false,
        requiredCapabilities: ['web_discovery', 'chat_reasoning'],
        priority: 76,
      });
    }
  } else if (contextKind === 'university_programme') {
    if (geminiReady && !req.assessment) {
      items.push({
        id: 'check_academic_prerequisites',
        label: 'Check academic prerequisites',
        description: 'Review degree, coursework, and language rules',
        instruction: `Check academic prerequisites for ${subject}.`,
        category: 'eligibility',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 93,
      });
    }
    if (geminiReady) {
      items.push(
        {
          id: 'compare_tuition_fees',
          label: 'Compare tuition and application fees',
          description: 'Review fees, waivers, and funding coverage',
          instruction: `Compare tuition and application fees for ${subject}.`,
          category: 'financial',
          taskMode: 'research',
          requiresApproval: false,
          requiredCapabilities: ['chat_reasoning'],
          priority: 88,
        },
        {
          id: 'draft_admissions_enquiry',
          label: 'Draft an admissions enquiry',
          description: 'Compose a concise email to the admissions team',
          instruction: `Draft an admissions enquiry for ${subject}.`,
          category: 'outreach',
          taskMode: 'create',
          requiresApproval: false,
          requiredCapabilities: ['chat_reasoning'],
          priority: 80,
        }
      );
    }
    if (webDiscoveryReady && geminiReady) {
      items.push({
        id: 'find_available_scholarships',
        label: 'Find available scholarships',
        description: 'Search programme fellowships and external grants',
        instruction: `Find available scholarships for ${subject}.`,
        category: 'discovery',
        taskMode: 'find_opportunities',
        requiresApproval: false,
        requiredCapabilities: ['web_discovery', 'chat_reasoning'],
        priority: 84,
      });
    }
  } else if (contextKind === 'job') {
    if (geminiReady && profileReady && !req.assessment) {
      items.push(
        {
          id: 'compare_cv_requirements',
          label: 'Compare my CV with the requirements',
          description: 'Map your experience to mandatory role criteria',
          instruction: `Compare my CV with the requirements for ${subject}.`,
          category: 'eligibility',
          taskMode: 'analyze',
          requiresApproval: false,
          requiredCapabilities: ['assess_fit', 'profile_context'],
          usesProfile: true,
          priority: 94,
        },
        {
          id: 'identify_missing_qualifications',
          label: 'Identify missing qualifications',
          description: 'Spot qualification gaps and how to address them',
          instruction: `Identify missing qualifications for ${subject}.`,
          category: 'compare',
          taskMode: 'analyze',
          requiresApproval: false,
          requiredCapabilities: ['assess_fit', 'profile_context'],
          usesProfile: true,
          priority: 89,
        }
      );
    }
    if (geminiReady && !req.preparedAction) {
      items.push({
        id: 'prepare_application_checklist',
        label: 'Prepare a tailored application checklist',
        description: 'Builds a submission checklist for approval',
        instruction: `Prepare a tailored application checklist for ${subject}.`,
        category: 'prepare',
        taskMode: 'create',
        requiresApproval: true,
        requiredCapabilities: ['prepare_action'],
        priority: 84,
      });
    }
  } else if (contextKind === 'research_task') {
    if (webDiscoveryReady && geminiReady) {
      items.push({
        id: 'continue_investigating',
        label: 'Continue investigating',
        description: 'Search deeper across primary sources',
        instruction: `Continue investigating ${subject} across primary sources.`,
        category: 'research',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['web_discovery', 'chat_reasoning'],
        priority: 94,
      });
    }
    if (geminiReady) {
      items.push(
        {
          id: 'review_unresolved_questions',
          label: 'Review unresolved questions',
          description: 'Check open uncertainties before deciding',
          instruction: `Review unresolved questions in this research thread on ${subject}.`,
          category: 'research',
          taskMode: 'analyze',
          requiresApproval: false,
          requiredCapabilities: ['chat_reasoning'],
          priority: 90,
        },
        {
          id: 'compare_discovered_sources',
          label: 'Compare discovered sources',
          description: 'Cross-check evidence and discrepancies across sources',
          instruction: `Compare discovered sources for ${subject}.`,
          category: 'compare',
          taskMode: 'analyze',
          requiresApproval: false,
          requiredCapabilities: ['chat_reasoning'],
          priority: 85,
        },
        {
          id: 'summarise_verified_findings',
          label: 'Summarise what has been verified',
          description: 'Separate confirmed facts from unverified leads',
          instruction: `Summarise what has been verified so far for ${subject}.`,
          category: 'verify',
          taskMode: 'analyze',
          requiresApproval: false,
          requiredCapabilities: ['chat_reasoning'],
          priority: 80,
        }
      );
    }
  } else if (geminiReady) {
    items.push(
      {
        id: 'explore_deeper_breakdown',
        label: 'Go deeper on the key trade-offs',
        description: 'Examine nuances and practical considerations',
        instruction: `Give me a deeper breakdown of the trade-offs around ${subject}.`,
        category: 'research',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 90,
      },
      {
        id: 'review_unresolved_questions',
        label: 'Review unresolved questions',
        description: 'Clarify open assumptions and edge cases',
        instruction: `Review unresolved questions and assumptions for ${subject}.`,
        category: 'research',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 86,
      },
      {
        id: 'turn_into_action_plan',
        label: 'Turn this into concrete next steps',
        description: 'Organize the response into prioritized actions',
        instruction: `Turn our discussion on ${subject} into concrete next steps.`,
        category: 'prepare',
        taskMode: 'create',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 80,
      }
    );
  }

  return {
    suggestions: items.slice(0, 5),
    contextKind,
    availableCapabilities: caps,
    filteredCompletedIds: [],
    generatedAt: new Date().toISOString(),
  };
}

export async function loadContextualSuggestions(
  req: ContextualSuggestionsRequest,
  hint: FallbackCapabilitiesHint = {},
  signal?: AbortSignal
): Promise<ContextualSuggestionsResponse> {
  try {
    return await fetchContextualSuggestions(req, signal);
  } catch {
    return buildFallbackContextualSuggestions(req, hint);
  }
}
