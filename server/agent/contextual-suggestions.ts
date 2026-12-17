import type {
  AssessmentResult,
  ConversationMessage,
  OpportunityContext,
  UserProfileContext,
} from '../context-builder';
import type { ComposioStatusResult } from '../integrations/composio';
import type { WebIntelligenceHealthSnapshot } from '../web/types';
import type { ToolRegistry } from './registry';
import type {
  Artifact,
  ClnchTaskMode,
  ContentUnderstanding,
  ContextualSuggestionCapabilityFlags,
  ContextualSuggestionItem,
  ContextualSuggestionsResponse,
} from './types';

export interface EvaluateCapabilityStatusParams {
  registry: ToolRegistry;
  webHealth: WebIntelligenceHealthSnapshot;
  geminiReady: boolean;
  composioStatus?: ComposioStatusResult | null;
  authenticated?: boolean;
  includeProfileContext?: boolean;
  userProfile?: UserProfileContext | null;
}

export interface ContextualSuggestionsInput {
  messages?: ConversationMessage[];
  targetMessage?: { id?: string; content: string };
  opportunity?: (OpportunityContext & {
    id?: string;
    status?: string;
    sourceUrl?: string;
    link?: string;
    application_url?: string;
  }) | null;
  contentUnderstanding?: ContentUnderstanding | null;
  assessment?: AssessmentResult | null;
  artifacts?: Artifact[];
  checklistItems?: Array<{ id: string; label: string; completed: boolean; completedBy?: 'user' | 'evidence' }>;
  preparedAction?: { id: string; actionType?: string; status?: string } | null;
  userProfile?: UserProfileContext | null;
  includeProfileContext?: boolean;
  taskMode?: ClnchTaskMode;
  activeResearchTask?: boolean;
  outstandingQuestions?: string[];
  capabilities: ContextualSuggestionCapabilityFlags;
}

function isProviderUsable(
  webHealth: WebIntelligenceHealthSnapshot,
  providerId: string
): boolean {
  const provider = webHealth?.providers?.[providerId];
  return Boolean(provider?.configured && provider.status !== 'unavailable');
}

export function evaluateCapabilityStatus(
  params: EvaluateCapabilityStatusParams
): ContextualSuggestionCapabilityFlags {
  const registeredTools = params.registry.list().map((tool) => tool.name);
  const hasRetrieveWeb = params.registry.has('retrieve_web');
  const hasAssessFit = params.registry.has('assess_fit');
  const hasPrepareAction = params.registry.has('prepare_action');
  const hasGetProfile = params.registry.has('get_profile');

  const webDiscoveryReady =
    hasRetrieveWeb &&
    (isProviderUsable(params.webHealth, 'tavily') ||
      isProviderUsable(params.webHealth, 'exa'));

  const webExtractionReady =
    hasRetrieveWeb &&
    (isProviderUsable(params.webHealth, 'firecrawl') ||
      isProviderUsable(params.webHealth, 'tinyfish') ||
      process.env.ENABLE_JINA_READER === 'true');

  const authenticated = Boolean(params.authenticated);
  const profileContextReady = Boolean(
    params.includeProfileContext !== false &&
      (authenticated || hasUserProfileDetails(params.userProfile)) &&
      hasGetProfile
  );

  const composioConnectedApps =
    params.composioStatus?.configured &&
    Array.isArray(params.composioStatus.connectedAccounts)
      ? Array.from(
          new Set(
            params.composioStatus.connectedAccounts
              .filter((acc) => !acc.status || acc.status.toUpperCase() === 'ACTIVE')
              .map((acc) => acc.appName.toLowerCase())
          )
        )
      : [];

  return {
    authenticated,
    registeredTools,
    webDiscoveryReady,
    webExtractionReady,
    geminiReady: Boolean(params.geminiReady),
    fitAssessmentReady: Boolean(hasAssessFit && params.geminiReady),
    prepareActionReady: Boolean(hasPrepareAction && params.geminiReady),
    profileContextReady,
    composioConnectedApps,
  };
}

function hasUserProfileDetails(profile?: UserProfileContext | null): boolean {
  if (!profile) return false;
  return Boolean(
    profile.fullName?.trim() ||
      profile.preferredName?.trim() ||
      profile.background?.trim() ||
      profile.roleType?.trim() ||
      profile.goals?.trim() ||
      (profile.opportunityTypes && profile.opportunityTypes.length > 0)
  );
}

function extractQuestionsFromText(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/[^.!?\n]{8,140}\?/g) || [];
  return matches
    .map((m) => m.trim().replace(/^[-*•\d.\s]+/, ''))
    .filter((q) => q.length >= 10)
    .slice(0, 4);
}

function resolveSourceUrl(input: ContextualSuggestionsInput): string | undefined {
  const candidate =
    input.opportunity?.application_url ||
    input.opportunity?.link ||
    input.opportunity?.sourceUrl ||
    input.contentUnderstanding?.sourceUrl ||
    input.artifacts?.find((a) => a.category === 'sources' && a.url)?.url;
  if (candidate && /^https?:\/\//i.test(candidate.trim())) {
    return candidate.trim();
  }
  return undefined;
}

export function resolveSuggestionContextKind(input: ContextualSuggestionsInput): string {
  const understandingCat = input.contentUnderstanding?.category;
  const oppCat = (input.opportunity?.category || '').toLowerCase();
  const titleAndDesc = [
    input.opportunity?.title,
    input.opportunity?.description,
    input.contentUnderstanding?.title,
    input.contentUnderstanding?.summary,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const recentUserAndAssistant = [
    ...(input.messages || []).slice(-6).map((m) => m.content),
    input.targetMessage?.content || '',
  ]
    .join(' ')
    .toLowerCase();

  const artifacts = input.artifacts || [];
  const hasResearchArtifacts = artifacts.some(
    (a) => a.category === 'research' || a.category === 'sources'
  );

  // Explicit domain categories take priority
  if (
    understandingCat === 'scholarship' ||
    oppCat === 'scholarship' ||
    /\b(scholarship|bursary|tuition waiver|tuition funding)\b/i.test(titleAndDesc)
  ) {
    return 'scholarship';
  }

  if (
    understandingCat === 'university_programme' ||
    oppCat === 'university_programme' ||
    (/\b(master|msc|m\.sc\.|mba|phd|doctoral|bachelor|postgraduate|undergraduate|master school|admissions)\b/i.test(
      titleAndDesc
    ) &&
      /\b(programme|program|degree|university|tuition|curriculum|prerequisites)\b/i.test(
        titleAndDesc
      ))
  ) {
    return 'university_programme';
  }

  if (
    understandingCat === 'job' ||
    oppCat === 'job' ||
    oppCat === 'internship' ||
    (/\b(job|role|position|engineer|developer|designer|product manager|analyst|scientist|hiring|cv|resume)\b/i.test(
      titleAndDesc
    ) &&
      !/\b(fellowship|grant|scholarship|accelerator)\b/i.test(titleAndDesc))
  ) {
    return 'job';
  }

  if (
    understandingCat === 'fellowship' ||
    oppCat === 'fellowship' ||
    /\bfellowship\b/i.test(titleAndDesc)
  ) {
    return 'fellowship';
  }

  if (
    understandingCat === 'grant' ||
    oppCat === 'grant' ||
    /\bgrant\b/i.test(titleAndDesc)
  ) {
    return 'grant';
  }

  if (
    understandingCat === 'accelerator' ||
    oppCat === 'accelerator' ||
    /\b(accelerator|incubator|cohort)\b/i.test(titleAndDesc)
  ) {
    return 'accelerator';
  }

  if (understandingCat === 'research_paper') return 'research_paper';
  if (understandingCat === 'portfolio') return 'portfolio';
  if (understandingCat === 'company') return 'company';
  if (understandingCat === 'contact_page') return 'contact_page';
  if (understandingCat === 'form') return 'form';
  if (understandingCat === 'article') return 'article';

  // Active research task detection (explicit flag, research artifacts, research mode, or multi-turn investigation)
  const hasExplicitResearchSignals =
    Boolean(input.activeResearchTask) ||
    input.taskMode === 'research' ||
    artifacts.filter((a) => a.category === 'sources').length >= 2 ||
    (hasResearchArtifacts && (input.messages?.length || 0) >= 2) ||
    /\b(sources|investigat|research task|unresolved|findings|verified so far|cross-check|evidence)\b/i.test(
      recentUserAndAssistant
    );

  if (hasExplicitResearchSignals) {
    return 'research_task';
  }

  return 'general';
}

function detectCompletedSuggestionIds(input: ContextualSuggestionsInput): Set<string> {
  const completed = new Set<string>();
  const allMessages = [
    ...(input.messages || []),
    ...(input.targetMessage?.content
      ? [{ role: 'assistant' as const, content: input.targetMessage.content }]
      : []),
  ];

  const recentText = allMessages.map((m) => m.content).join('\n').toLowerCase();
  const latestUser =
    [...(input.messages || [])].reverse().find((m) => m.role === 'user')?.content.toLowerCase() ||
    '';
  const latestAssistant = (
    input.targetMessage?.content ||
    [...(input.messages || [])].reverse().find((m) => m.role === 'assistant')?.content ||
    ''
  ).toLowerCase();

  // Structured state completion signals
  if (input.assessment) {
    completed.add('check_eligibility_profile');
    completed.add('compare_cv_requirements');
    completed.add('check_academic_prerequisites');
    completed.add('check_fellowship_eligibility');
    completed.add('assess_grant_fit');
    if (
      Array.isArray(input.assessment.missing_criteria) &&
      input.assessment.missing_criteria.length === 0
    ) {
      completed.add('identify_missing_qualifications');
    }
  }

  const hasConfirmedDeadline = Boolean(
    input.opportunity?.deadline &&
      !/tbd|unknown|verify|unclear/i.test(input.opportunity.deadline)
  );
  if (
    hasConfirmedDeadline ||
    /\b(application deadline is|submission deadline:|verified deadline[s]?:|closes on \d{1,2}\s+\w+|due date:)\b/i.test(
      recentText
    )
  ) {
    completed.add('find_application_deadlines');
  }

  if (
    input.preparedAction ||
    (input.checklistItems && input.checklistItems.some((item) => item.completedBy === 'user')) ||
    /\b(tailored application checklist prepared|checklist saved|checklist items?:)\b/i.test(
      recentText
    )
  ) {
    completed.add('prepare_application_checklist');
  }

  if (
    (input.artifacts || []).some((a) => a.type === 'generated_draft') ||
    /\b(subject:\s*.+admissions|admissions enquiry draft|dear admissions)\b/i.test(recentText)
  ) {
    completed.add('draft_admissions_enquiry');
  }

  // Conversation-turn completion checks
  if (
    /\b(clnch eligibility & fit assessment completed|checked eligibility against your profile|eligibility check complete|verified against your profile)\b/i.test(
      recentText
    ) ||
    /\bcheck eligibility against my profile\b/i.test(latestUser)
  ) {
    completed.add('check_eligibility_profile');
    completed.add('check_fellowship_eligibility');
  }

  if (
    /\b(compared (?:your )?cv with (?:the )?requirements|cv comparison complete)\b/i.test(
      recentText
    ) ||
    /\bcompare my cv with the requirements\b/i.test(latestUser)
  ) {
    completed.add('compare_cv_requirements');
  }

  if (
    /\b(verified official application requirements|official application requirements (?:verified|from)|checked the official requirements)\b/i.test(
      recentText
    ) ||
    /\bverify official application requirements\b/i.test(latestUser)
  ) {
    completed.add('verify_official_requirements');
  }

  if (
    /\b(uncovered costs|out-of-pocket estimate|estimated remaining cost|funding gap breakdown)\b/i.test(
      recentText
    ) ||
    /\bcalculate uncovered costs\b/i.test(latestUser)
  ) {
    completed.add('calculate_uncovered_costs');
  }

  if (
    /\b(similar scholarships found|here are similar scholarships|comparable scholarships)\b/i.test(
      recentText
    ) ||
    /\bfind similar scholarships\b/i.test(latestUser)
  ) {
    completed.add('find_similar_scholarships');
  }

  if (
    /\b(academic prerequisites verified|prerequisite check complete)\b/i.test(recentText) ||
    /\bcheck academic prerequisites\b/i.test(latestUser)
  ) {
    completed.add('check_academic_prerequisites');
  }

  if (
    /\b(tuition and application fee comparison|tuition comparison:)\b/i.test(recentText) ||
    /\bcompare tuition and application fees\b/i.test(latestUser)
  ) {
    completed.add('compare_tuition_fees');
  }

  if (
    /\b(missing qualifications identified|qualification gaps:)\b/i.test(recentText) ||
    /\bidentify missing qualifications\b/i.test(latestUser)
  ) {
    completed.add('identify_missing_qualifications');
  }

  if (
    /\b(summary of what has been verified|verified findings summary)\b/i.test(latestAssistant) ||
    /\bsummarise what has been verified\b/i.test(latestUser)
  ) {
    completed.add('summarise_verified_findings');
  }

  if (
    /\b(source comparison:|comparing discovered sources)\b/i.test(latestAssistant) ||
    /\bcompare discovered sources\b/i.test(latestUser)
  ) {
    completed.add('compare_discovered_sources');
  }

  if (/\breview unresolved questions\b/i.test(latestUser)) {
    completed.add('review_unresolved_questions');
  }

  return completed;
}

function isSuggestionSupported(
  suggestion: ContextualSuggestionItem,
  caps: ContextualSuggestionCapabilityFlags,
  hasSourceUrl: boolean
): boolean {
  for (const req of suggestion.requiredCapabilities) {
    switch (req) {
      case 'web_discovery':
        if (!caps.webDiscoveryReady) return false;
        break;
      case 'web_extraction':
        if (!caps.webExtractionReady || !hasSourceUrl) return false;
        break;
      case 'web_source_verification':
        if (!((hasSourceUrl && caps.webExtractionReady) || caps.webDiscoveryReady)) {
          return false;
        }
        break;
      case 'assess_fit':
        if (!caps.fitAssessmentReady) return false;
        break;
      case 'prepare_action':
        if (!caps.prepareActionReady) return false;
        break;
      case 'chat_reasoning':
        if (!caps.geminiReady) return false;
        break;
      case 'profile_context':
        if (!caps.profileContextReady) return false;
        break;
      case 'context_read':
        if (!caps.registeredTools.includes('get_context')) return false;
        break;
      case 'composio_calendar':
        if (
          !caps.registeredTools.includes('composio_check_calendar') ||
          !caps.composioConnectedApps.includes('googlecalendar')
        ) {
          return false;
        }
        break;
      case 'composio_gmail':
        if (
          !caps.registeredTools.includes('composio_search_emails') ||
          !caps.composioConnectedApps.includes('gmail')
        ) {
          return false;
        }
        break;
      default:
        if (!caps.registeredTools.includes(req)) return false;
        break;
    }
  }
  return true;
}

function deriveSubjectPhrase(input: ContextualSuggestionsInput): string {
  const title =
    input.opportunity?.title?.trim() || input.contentUnderstanding?.title?.trim();
  if (title) return title;

  const firstUser = (input.messages || []).find((m) => m.role === 'user')?.content.trim();
  if (firstUser) {
    const cleaned = firstUser
      .replace(/https?:\/\/[^\s]+/gi, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length >= 6) {
      return cleaned.length > 64 ? `${cleaned.slice(0, 61)}…` : cleaned;
    }
  }
  return 'this topic';
}

export function buildContextualSuggestions(
  input: ContextualSuggestionsInput
): ContextualSuggestionsResponse {
  const contextKind = resolveSuggestionContextKind(input);
  const completedIds = detectCompletedSuggestionIds(input);
  const sourceUrl = resolveSourceUrl(input);
  const hasSourceUrl = Boolean(sourceUrl);
  const subject = deriveSubjectPhrase(input);
  const hasSavedProfile =
    input.capabilities.profileContextReady && hasUserProfileDetails(input.userProfile);

  const detectedQuestions = [
    ...(input.outstandingQuestions || []),
    ...(input.assessment?.missing_criteria || []),
    ...extractQuestionsFromText(input.targetMessage?.content || ''),
  ].filter(Boolean);
  const hasUnresolvedQuestions = detectedQuestions.length > 0;
  const sourceCount = (input.artifacts || []).filter((a) => a.category === 'sources').length;

  const candidates: ContextualSuggestionItem[] = [];

  if (contextKind === 'scholarship') {
    candidates.push(
      {
        id: 'verify_official_requirements',
        label: 'Verify official application requirements',
        description: hasSourceUrl
          ? 'Cross-check official rules directly against the source page'
          : 'Search official programme documentation for exact criteria',
        instruction: `Verify the official application requirements, required documents, and eligibility rules for ${subject}.`,
        category: 'verify',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['web_source_verification', 'chat_reasoning'],
        targetUrl: sourceUrl,
        priority: 95,
      },
      {
        id: 'check_eligibility_profile',
        label: 'Check eligibility against my profile',
        description: 'Compare criteria with your background, goals, and qualifications',
        instruction: `Check my eligibility against my profile for ${subject} and highlight strengths or gaps.`,
        category: 'eligibility',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['assess_fit', 'profile_context'],
        usesProfile: true,
        priority: hasSavedProfile ? 94 : 84,
      },
      {
        id: 'find_application_deadlines',
        label: 'Find application deadlines',
        description: 'Check current cycle cutoffs, interview dates, and notification timelines',
        instruction: `Find the exact application deadlines, intake dates, and decision timelines for ${subject}.`,
        category: 'deadline',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['web_source_verification', 'chat_reasoning'],
        targetUrl: sourceUrl,
        priority: 88,
      },
      {
        id: 'calculate_uncovered_costs',
        label: 'Calculate uncovered costs',
        description: 'Estimate living, travel, or fee expenses not covered by the award',
        instruction: `Calculate uncovered costs and potential out-of-pocket expenses for ${subject} based on award coverage and tuition/living estimates.`,
        category: 'financial',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 82,
      },
      {
        id: 'find_similar_scholarships',
        label: 'Find similar scholarships',
        description: 'Discover comparable awards and backup funding opportunities',
        instruction: `Find similar scholarships and funding awards comparable to ${subject}.`,
        category: 'discovery',
        taskMode: 'find_opportunities',
        requiresApproval: false,
        requiredCapabilities: ['web_discovery', 'chat_reasoning'],
        priority: 78,
      },
      {
        id: 'prepare_application_checklist',
        label: 'Prepare a tailored application checklist',
        description: 'Builds a step-by-step submission plan for your approval',
        instruction: `Prepare a tailored application checklist for ${subject}.`,
        category: 'prepare',
        taskMode: 'create',
        requiresApproval: true,
        requiredCapabilities: ['prepare_action'],
        priority: 70,
      },
      {
        id: 'check_calendar_deadline',
        label: 'Check calendar around deadline',
        description: 'Inspect connected Google Calendar for conflicts before submission',
        instruction: `Check my calendar around the deadline for ${subject} so I can plan submission milestones.`,
        category: 'deadline',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['composio_calendar', 'chat_reasoning'],
        priority: 66,
      }
    );
  } else if (contextKind === 'university_programme') {
    candidates.push(
      {
        id: 'check_academic_prerequisites',
        label: 'Check academic prerequisites',
        description: hasSavedProfile
          ? 'Review degree, coursework, and language rules against your profile'
          : 'Break down required degrees, ECTS/credits, and language scores',
        instruction: `Check academic prerequisites, degree background, and language requirements for ${subject}.`,
        category: 'eligibility',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: input.capabilities.fitAssessmentReady && input.capabilities.profileContextReady
          ? ['assess_fit', 'profile_context']
          : ['chat_reasoning'],
        usesProfile: input.capabilities.profileContextReady,
        priority: 94,
      },
      {
        id: 'compare_tuition_fees',
        label: 'Compare tuition and application fees',
        description: 'Inspect EU vs non-EU tuition, application fee, and fee waivers',
        instruction: `Compare tuition fees, application fees, and available fee waivers across tracks for ${subject}.`,
        category: 'financial',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 88,
      },
      {
        id: 'find_available_scholarships',
        label: 'Find available scholarships',
        description: 'Search programme fellowships, merit waivers, and external grants',
        instruction: `Find available scholarships, tuition waivers, and funding grants eligible for ${subject}.`,
        category: 'discovery',
        taskMode: 'find_opportunities',
        requiresApproval: false,
        requiredCapabilities: ['web_discovery', 'chat_reasoning'],
        priority: 85,
      },
      {
        id: 'draft_admissions_enquiry',
        label: 'Draft an admissions enquiry',
        description: 'Compose a concise email to the admissions office about prerequisites',
        instruction: `Draft an admissions enquiry for ${subject} addressing prerequisites, scholarship options, and application questions.`,
        category: 'outreach',
        taskMode: 'create',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 79,
      },
      {
        id: 'verify_official_requirements',
        label: 'Verify official admissions deadlines',
        description: 'Confirm intake rounds and document cutoffs on the official page',
        instruction: `Verify official admissions deadlines and intake rounds for ${subject}.`,
        category: 'verify',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['web_source_verification', 'chat_reasoning'],
        targetUrl: sourceUrl,
        priority: 76,
      },
      {
        id: 'prepare_application_checklist',
        label: 'Prepare a tailored application checklist',
        description: 'Builds an admissions document checklist for your approval',
        instruction: `Prepare a tailored application checklist for ${subject}.`,
        category: 'prepare',
        taskMode: 'create',
        requiresApproval: true,
        requiredCapabilities: ['prepare_action'],
        priority: 72,
      }
    );
  } else if (contextKind === 'job') {
    candidates.push(
      {
        id: 'compare_cv_requirements',
        label: 'Compare my CV with the requirements',
        description: 'Map your experience against mandatory and preferred role criteria',
        instruction: `Compare my CV and profile background with the requirements for ${subject}.`,
        category: 'eligibility',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['assess_fit', 'profile_context'],
        usesProfile: true,
        priority: 95,
      },
      {
        id: 'identify_missing_qualifications',
        label: 'Identify missing qualifications',
        description: 'Pinpoint experience gaps and ways to address them cleanly',
        instruction: `Identify missing qualifications or potential skill gaps for ${subject} based on my profile.`,
        category: 'compare',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: input.capabilities.fitAssessmentReady && input.capabilities.profileContextReady
          ? ['assess_fit', 'profile_context']
          : ['chat_reasoning'],
        usesProfile: input.capabilities.profileContextReady,
        priority: 90,
      },
      {
        id: 'prepare_application_checklist',
        label: 'Prepare a tailored application checklist',
        description: 'Creates a submission checklist for human approval',
        instruction: `Prepare a tailored application checklist for ${subject}.`,
        category: 'prepare',
        taskMode: 'create',
        requiresApproval: true,
        requiredCapabilities: ['prepare_action'],
        priority: 85,
      },
      {
        id: 'verify_official_requirements',
        label: 'Verify official role requirements',
        description: 'Confirm live role status, location, and hiring criteria',
        instruction: `Verify official application requirements and current role status for ${subject}.`,
        category: 'verify',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['web_source_verification', 'chat_reasoning'],
        targetUrl: sourceUrl,
        priority: 79,
      },
      {
        id: 'find_similar_roles',
        label: 'Find similar open roles',
        description: 'Search comparable openings aligned with your background',
        instruction: `Find similar open job roles comparable to ${subject}.`,
        category: 'discovery',
        taskMode: 'find_opportunities',
        requiresApproval: false,
        requiredCapabilities: ['web_discovery', 'chat_reasoning'],
        priority: 74,
      },
      {
        id: 'draft_cover_points',
        label: 'Draft tailored application talking points',
        description: 'Outline impact-focused bullets aligned to the role brief',
        instruction: `Draft tailored cover note talking points highlighting my strongest alignment with ${subject}.`,
        category: 'prepare',
        taskMode: 'create',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 70,
      }
    );
  } else if (contextKind === 'research_task') {
    candidates.push(
      {
        id: 'continue_investigating',
        label: 'Continue investigating',
        description: 'Search deeper across primary sources to fill remaining gaps',
        instruction: `Continue investigating ${subject} and search for deeper primary evidence on open points.`,
        category: 'research',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['web_discovery', 'chat_reasoning'],
        priority: 94,
      },
      {
        id: 'review_unresolved_questions',
        label: 'Review unresolved questions',
        description: hasUnresolvedQuestions
          ? `Address ${detectedQuestions.length} open question${detectedQuestions.length === 1 ? '' : 's'} from this thread`
          : 'Surface remaining uncertainties and what needs confirmation next',
        instruction: hasUnresolvedQuestions
          ? `Review the unresolved questions in this research thread (${detectedQuestions.slice(0, 2).join('; ')}) and outline how to answer each.`
          : `Review any unresolved questions, assumptions, and gaps remaining in our investigation of ${subject}.`,
        category: 'research',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: hasUnresolvedQuestions ? 95 : 88,
      },
      {
        id: 'compare_discovered_sources',
        label: 'Compare discovered sources',
        description:
          sourceCount >= 2
            ? `Cross-check agreements and conflicts across ${sourceCount} sources`
            : 'Cross-check evidence, reliability, and conflicting claims across sources',
        instruction: `Compare the discovered sources for ${subject}, highlighting points of agreement, discrepancies, and source authority.`,
        category: 'compare',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: sourceCount >= 2 ? 92 : 84,
      },
      {
        id: 'summarise_verified_findings',
        label: 'Summarise what has been verified',
        description: 'Separate confirmed facts from unverified leads so far',
        instruction: `Summarise what has been verified so far for ${subject}, keeping confirmed source facts separate from unverified assumptions.`,
        category: 'verify',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 82,
      },
      {
        id: 'verify_official_requirements',
        label: 'Verify primary source directly',
        description: 'Re-check the primary URL for updated or missing details',
        instruction: `Verify primary source details directly for ${subject}.`,
        category: 'verify',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['web_source_verification', 'chat_reasoning'],
        targetUrl: sourceUrl,
        priority: 76,
      }
    );
  } else if (
    contextKind === 'fellowship' ||
    contextKind === 'grant' ||
    contextKind === 'accelerator'
  ) {
    const noun = contextKind;
    candidates.push(
      {
        id: 'check_eligibility_profile',
        label: 'Check eligibility against my profile',
        description: 'Assess alignment with selection criteria and applicant stage',
        instruction: `Check my eligibility against my profile for this ${noun}: ${subject}.`,
        category: 'eligibility',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['assess_fit', 'profile_context'],
        usesProfile: true,
        priority: 94,
      },
      {
        id: 'verify_official_requirements',
        label: 'Verify official selection criteria',
        description: 'Cross-check official guidelines, stipend/funding terms, and limits',
        instruction: `Verify the official selection criteria, terms, and submission guidelines for ${subject}.`,
        category: 'verify',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['web_source_verification', 'chat_reasoning'],
        targetUrl: sourceUrl,
        priority: 90,
      },
      {
        id: 'find_application_deadlines',
        label: 'Find application deadlines',
        description: 'Confirm next cohort cutoffs and review timeline',
        instruction: `Find exact application deadlines and cohort timeline for ${subject}.`,
        category: 'deadline',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['web_source_verification', 'chat_reasoning'],
        targetUrl: sourceUrl,
        priority: 84,
      },
      {
        id: 'prepare_application_checklist',
        label: 'Prepare a tailored application checklist',
        description: 'Creates a step-by-step plan for your approval',
        instruction: `Prepare a tailored application checklist for ${subject}.`,
        category: 'prepare',
        taskMode: 'create',
        requiresApproval: true,
        requiredCapabilities: ['prepare_action'],
        priority: 80,
      },
      {
        id: 'find_similar_opportunities',
        label: `Find similar ${noun}s`,
        description: `Discover comparable ${noun}s aligned with your goals`,
        instruction: `Find similar ${noun}s comparable to ${subject}.`,
        category: 'discovery',
        taskMode: 'find_opportunities',
        requiresApproval: false,
        requiredCapabilities: ['web_discovery', 'chat_reasoning'],
        priority: 76,
      }
    );
  } else if (contextKind === 'research_paper') {
    candidates.push(
      {
        id: 'explain_core_findings',
        label: 'Explain core findings simply',
        description: 'Distill the main contribution and practical implications',
        instruction: `Explain the core findings and significance of "${subject}" in clear, plain language.`,
        category: 'research',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 94,
      },
      {
        id: 'review_methodology_limitations',
        label: 'Review methodology and limitations',
        description: 'Inspect experimental setup, assumptions, and failure cases',
        instruction: `Analyze the methodology, datasets, and limitations of "${subject}".`,
        category: 'compare',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 89,
      },
      {
        id: 'find_related_research',
        label: 'Find follow-up and related papers',
        description: 'Search recent citations and competing approaches',
        instruction: `Find key follow-up papers, critiques, and related research connected to "${subject}".`,
        category: 'discovery',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['web_discovery', 'chat_reasoning'],
        priority: 84,
      },
      {
        id: 'summarise_verified_findings',
        label: 'Extract actionable takeaways',
        description: 'Turn verified paper claims into concise research notes',
        instruction: `Summarise the verified claims and practical takeaways from "${subject}".`,
        category: 'verify',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 78,
      }
    );
  } else if (contextKind === 'company' || contextKind === 'portfolio') {
    candidates.push(
      {
        id: 'verify_official_details',
        label: 'Verify official offerings and facts',
        description: 'Confirm products, leadership, or projects from the primary page',
        instruction: `Verify the core offerings, background, and key facts for ${subject}.`,
        category: 'verify',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['web_source_verification', 'chat_reasoning'],
        targetUrl: sourceUrl,
        priority: 92,
      },
      {
        id: 'analyse_alignment',
        label: 'Summarise strengths and focus areas',
        description: 'Synthesize positioning, recent work, and notable signals',
        instruction: `Summarise the main focus areas, notable work, and distinguishing strengths of ${subject}.`,
        category: 'research',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 86,
      },
      {
        id: 'find_key_people',
        label: 'Identify key team or contacts',
        description: 'Locate leadership, organizers, or relevant contacts',
        instruction: `Find the key founders, leaders, or contacts associated with ${subject}.`,
        category: 'discovery',
        taskMode: 'find_people',
        requiresApproval: false,
        requiredCapabilities: ['web_discovery', 'chat_reasoning'],
        priority: 81,
      },
      {
        id: 'draft_outreach_note',
        label: 'Draft an outreach enquiry',
        description: 'Write a tailored first message grounded in your context',
        instruction: `Draft a concise, tailored outreach enquiry for ${subject}.`,
        category: 'outreach',
        taskMode: 'create',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 76,
      }
    );
  } else if (contextKind === 'article' || contextKind === 'contact_page' || contextKind === 'form') {
    candidates.push(
      {
        id: 'summarise_key_points',
        label: 'Summarise key points and claims',
        description: 'Extract main arguments and verifiable facts',
        instruction: `Summarise the central points, requirements, and claims in ${subject}.`,
        category: 'research',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 92,
      },
      {
        id: 'verify_claims_web',
        label: 'Fact-check key claims online',
        description: 'Cross-check statements against primary web sources',
        instruction: `Verify the key factual claims and sources referenced in ${subject}.`,
        category: 'verify',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['web_discovery', 'chat_reasoning'],
        priority: 86,
      },
      {
        id: 'review_unresolved_questions',
        label: 'Identify open questions',
        description: 'Highlight missing context or assumptions needing clarification',
        instruction: `Identify open questions, gaps, or unclear assumptions in ${subject}.`,
        category: 'research',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 80,
      },
      {
        id: 'draft_follow_up',
        label: 'Draft a response or enquiry',
        description: 'Prepare a clear message tailored to this context',
        instruction: `Draft a concise, practical response or enquiry based on ${subject}.`,
        category: 'outreach',
        taskMode: 'create',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 75,
      }
    );
  } else {
    // General conversation or unrelated non-opportunity topic
    candidates.push(
      {
        id: 'explore_deeper_breakdown',
        label: 'Go deeper on the key trade-offs',
        description: `Examine nuances, risks, and practical considerations for ${subject}`,
        instruction: `Give me a deeper breakdown of the main trade-offs, nuances, and practical considerations around ${subject}.`,
        category: 'research',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 92,
      },
      {
        id: 'review_unresolved_questions',
        label: 'Review unresolved questions',
        description: hasUnresolvedQuestions
          ? 'Follow up on the open questions raised in this conversation'
          : 'Clarify missing details and edge cases to decide next steps',
        instruction: hasUnresolvedQuestions
          ? `Help resolve the open questions in this conversation: ${detectedQuestions.slice(0, 2).join('; ')}`
          : `What key assumptions or unresolved questions should we clarify next about ${subject}?`,
        category: 'research',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: hasUnresolvedQuestions ? 94 : 86,
      },
      {
        id: 'verify_with_web_sources',
        label: 'Check current external sources',
        description: 'Search live sources to verify up-to-date facts',
        instruction: `Search current external sources to verify the latest facts and examples for ${subject}.`,
        category: 'verify',
        taskMode: 'research',
        requiresApproval: false,
        requiredCapabilities: ['web_discovery', 'chat_reasoning'],
        priority: 82,
      },
      {
        id: 'turn_into_action_plan',
        label: 'Turn this into concrete next steps',
        description: 'Organize what we discussed into a practical step-by-step plan',
        instruction: `Turn our discussion on ${subject} into a concise, prioritized action plan.`,
        category: 'prepare',
        taskMode: 'create',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 78,
      },
      {
        id: 'compare_alternatives',
        label: 'Compare alternative approaches',
        description: 'Contrast options side-by-side before deciding',
        instruction: `Compare the strongest alternative approaches or options for ${subject}.`,
        category: 'compare',
        taskMode: 'analyze',
        requiresApproval: false,
        requiredCapabilities: ['chat_reasoning'],
        priority: 74,
      }
    );
  }

  // Optional inbox update check when Gmail is genuinely connected via Composio and context is an active application
  if (
    ['scholarship', 'university_programme', 'job', 'fellowship', 'grant'].includes(contextKind) &&
    input.capabilities.composioConnectedApps.includes('gmail')
  ) {
    candidates.push({
      id: 'check_inbox_updates',
      label: 'Check Gmail for related updates',
      description: 'Search connected Gmail for past correspondence or status emails',
      instruction: `Search my connected Gmail for any emails, confirmations, or updates related to ${subject}.`,
      category: 'research',
      taskMode: 'auto',
      requiresApproval: false,
      requiredCapabilities: ['composio_gmail', 'chat_reasoning'],
      priority: 64,
    });
  }

  // Filter: 1) not already completed, 2) supported by genuinely connected & registered tools
  const filteredCompletedIds: string[] = [];
  const eligible = candidates
    .filter((item) => {
      if (completedIds.has(item.id)) {
        filteredCompletedIds.push(item.id);
        return false;
      }
      return isSuggestionSupported(item, input.capabilities, hasSourceUrl);
    })
    .sort((a, b) => b.priority - a.priority)
    .slice(0, 5);

  return {
    suggestions: eligible,
    contextKind,
    availableCapabilities: input.capabilities,
    filteredCompletedIds,
    generatedAt: new Date().toISOString(),
  };
}
