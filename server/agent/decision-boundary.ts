import type {
  AgentContext,
  ContentUnderstanding,
  CoreCapabilityName,
  InquiryLifecycleStage,
} from './types';

export interface DecisionIntentClassification {
  intent: 'inquiry' | 'research' | 'eligibility' | 'preparation' | 'status_update' | 'unclear';
  confidence: number;
  suggestedStage: InquiryLifecycleStage;
}

export interface NextCapabilityDecision {
  capability: CoreCapabilityName | 'none';
  parameters?: Record<string, unknown>;
  reason: string;
}

export interface HumanReviewDecision {
  requiresReview: boolean;
  actionTitle?: string;
  consequence?: string;
  targetPayload?: Record<string, unknown>;
}

/**
 * Architectural boundary interface for decision intelligence.
 * In Step 3, the real TypeSafe / Jev decision engine implements this interface.
 * In Step 4, content classification and understanding are added to the decision boundary.
 */
export interface DecisionPolicyBoundary {
  readonly providerName: string;
  readonly isConfigured: boolean;

  classifyIntent(inquiry: string, context: AgentContext): Promise<DecisionIntentClassification>;
  selectNextCapability(inquiry: string, context: AgentContext): Promise<NextCapabilityDecision>;
  evaluateHumanReviewRequirement(actionType: string, payload: Record<string, unknown>): Promise<HumanReviewDecision>;
  classifyContent?(content: { title?: string; text: string; url?: string; siteName?: string }): Promise<ContentUnderstanding>;
}

export function resolveTaskModeIntent(
  taskMode: AgentContext['taskMode'],
  _inquiry: string
): DecisionIntentClassification | null {
  switch (taskMode) {
    case 'research':
    case 'find_opportunities':
    case 'find_people':
      return { intent: 'research', confidence: 0.96, suggestedStage: 'understand' };
    case 'analyze':
      return { intent: 'eligibility', confidence: 0.95, suggestedStage: 'assess' };
    case 'create':
      return { intent: 'preparation', confidence: 0.96, suggestedStage: 'prepare' };
    default:
      return null;
  }
}

export function resolveTaskModeCapability(
  taskMode: AgentContext['taskMode'],
  inquiry: string,
  context: AgentContext
): NextCapabilityDecision | null {
  if (!taskMode || taskMode === 'auto') return null;
  const trimmed = inquiry.trim();
  const urlMatch = trimmed.match(/https?:\/\/[^\s]+/i);
  if (urlMatch) {
    return {
      capability: 'retrieve_web',
      parameters: { url: urlMatch[0], mode: 'url_extraction' },
      reason: 'Inquiry contains an external URL requiring primary web retrieval.',
    };
  }

  const oppContextHint = [context.opportunity?.title, context.opportunity?.org]
    .filter((v): v is string => Boolean(v && v.trim()))
    .join(' ');

  if (taskMode === 'research') {
    const metadataTargetUrl =
      typeof context.metadata?.targetUrl === 'string' && context.metadata.targetUrl.trim()
        ? context.metadata.targetUrl.trim()
        : undefined;
    const contextSourceUrl =
      metadataTargetUrl ||
      context.opportunity?.link ||
      (context.opportunity as { sourceUrl?: string } | undefined)?.sourceUrl ||
      context.contentUnderstanding?.sourceUrl;

    if (
      contextSourceUrl &&
      /^https?:\/\//i.test(contextSourceUrl) &&
      (Boolean(metadataTargetUrl) ||
        /\b(verify official|official source|official requirements|official criteria|check the official|primary source)\b/i.test(
          trimmed
        ))
    ) {
      return {
        capability: 'retrieve_web',
        parameters: {
          url: contextSourceUrl,
          mode: 'url_extraction',
        },
        reason: 'Task Mode "Research" with official source URL: retrieving primary page for verification.',
      };
    }

    const query =
      trimmed.length < 48 && oppContextHint && !trimmed.toLowerCase().includes(oppContextHint.toLowerCase())
        ? `${trimmed} ${oppContextHint}`
        : trimmed;
    return {
      capability: 'retrieve_web',
      parameters: {
        query,
        mode: /\balexandria\b/i.test(trimmed) ? 'specialized_data' : 'web_discovery',
      },
      reason: 'Task Mode "Research" selected: dispatching multi-source web research.',
    };
  }

  if (taskMode === 'find_opportunities') {
    const profileInterests = context.userProfile?.opportunityTypes?.join(' ') || '';
    const baseQuery = oppContextHint
      ? `${trimmed} similar ${oppContextHint}`
      : trimmed;
    const enrichedQuery = /scholarship|fellowship|grant|job|internship|accelerator|opportunit/i.test(baseQuery)
      ? `${baseQuery} ${profileInterests}`.trim()
      : `${baseQuery} fellowships grants scholarships programs ${profileInterests}`.trim();
    return {
      capability: 'retrieve_web',
      parameters: {
        query: enrichedQuery,
        mode: 'web_discovery',
      },
      reason: 'Task Mode "Find opportunities" selected: searching live web opportunities.',
    };
  }

  if (taskMode === 'find_people') {
    const targetSubject = oppContextHint ? `${trimmed} ${oppContextHint}` : trimmed;
    const peopleQuery = /team|director|mentor|alumni|organizer|contact|founder|faculty|staff|people|who/i.test(
      targetSubject
    )
      ? targetSubject
      : `${targetSubject} team leadership organizers contacts`;
    return {
      capability: 'retrieve_web',
      parameters: {
        query: peopleQuery.trim(),
        mode: 'web_discovery',
      },
      reason: 'Task Mode "Find people" selected: searching relevant people and contacts.',
    };
  }

  if (taskMode === 'analyze') {
    if (
      context.opportunity?.title &&
      (/\b(fit|eligib|qualif|match|worth|assess|chance|score|cv|resume|profile|prerequisit|missing|gap)\b/i.test(
        trimmed
      ) ||
        context.opportunity.requirements?.length)
    ) {
      return {
        capability: 'assess_fit',
        reason: 'Task Mode "Analyze" selected with opportunity context: evaluating profile fit and criteria.',
      };
    }
    if (context.userId) {
      return {
        capability: 'get_context',
        reason: 'Task Mode "Analyze" selected: loading workspace context before structured analysis.',
      };
    }
    return {
      capability: 'none',
      reason: 'Task Mode "Analyze" selected: proceeding directly to deep analytical synthesis.',
    };
  }

  if (taskMode === 'create') {
    if (/\b(status|save|mark as|update status|checklist|submit|prepare action)\b/i.test(trimmed)) {
      return {
        capability: 'prepare_action',
        parameters: {
          actionType: /checklist/i.test(trimmed) ? 'checklist_item' : 'draft_answer',
          userGoal: trimmed,
        },
        reason: 'Task Mode "Create" selected with consequential workspace action: preparing approval proposal.',
      };
    }
    return {
      capability: 'none',
      reason: 'Task Mode "Create" selected: generating tailored draft and workspace artifact.',
    };
  }

  return null;
}

/**
 * Default standard decision policy used when external decision engine (Jev) is not attached.
 * Operates purely on explicit deterministic rules without calling external APIs.
 */
export class DeterministicRuleDecisionPolicy implements DecisionPolicyBoundary {
  public readonly providerName = 'clnch-deterministic-baseline';
  public readonly isConfigured = true;

  public async classifyIntent(
    inquiry: string,
    context: AgentContext
  ): Promise<DecisionIntentClassification> {
    const modeIntent = resolveTaskModeIntent(context.taskMode, inquiry);
    if (modeIntent) return modeIntent;

    const text = inquiry.toLowerCase();
    if (text.includes('fit') || text.includes('eligible') || text.includes('qualif')) {
      return { intent: 'eligibility', confidence: 0.9, suggestedStage: 'assess' };
    }
    if (text.includes('apply') || text.includes('draft') || text.includes('essay') || text.includes('submit')) {
      return { intent: 'preparation', confidence: 0.9, suggestedStage: 'prepare' };
    }
    if (text.startsWith('http://') || text.startsWith('https://')) {
      return { intent: 'research', confidence: 0.95, suggestedStage: 'understand' };
    }
    return { intent: 'inquiry', confidence: 0.7, suggestedStage: 'inquiry' };
  }

  public async selectNextCapability(
    inquiry: string,
    context: AgentContext
  ): Promise<NextCapabilityDecision> {
    const modeDecision = resolveTaskModeCapability(context.taskMode, inquiry, context);
    if (modeDecision) return modeDecision;

    const trimmed = inquiry.trim();
    const urlMatch = trimmed.match(/https?:\/\/[^\s]+/i);
    if (urlMatch) {
      return {
        capability: 'retrieve_web',
        parameters: { url: urlMatch[0], mode: 'url_extraction' },
        reason: 'Inquiry contains an external URL requiring primary web retrieval.',
      };
    }

    const text = trimmed.toLowerCase();
    if (
      /\b(search the web|find online|look up online|discover|web search|latest news|alexandria)\b/i.test(
        text
      )
    ) {
      return {
        capability: 'retrieve_web',
        parameters: {
          query: trimmed,
          mode: /\balexandria\b/i.test(text) ? 'specialized_data' : 'web_discovery',
        },
        reason: 'Inquiry requests live web discovery or specialized connector lookup.',
      };
    }
    if (text.includes('fit') || text.includes('assess')) {
      if (context.opportunity?.title) {
        return { capability: 'assess_fit', reason: 'User requested fit assessment' };
      }
      return {
        capability: 'none',
        reason: 'Eligibility question without loaded opportunity record; answer conversationally or request link.',
      };
    }
    if (text.includes('draft') || text.includes('prepare') || text.includes('save')) {
      return { capability: 'prepare_action', reason: 'User requested consequential action preparation' };
    }
    if (context.userId) {
      return { capability: 'get_context', reason: 'Gather authenticated contextual intelligence' };
    }
    return { capability: 'none', reason: 'Proceed to direct conversational synthesis' };
  }

  public async evaluateHumanReviewRequirement(
    actionType: string,
    payload: Record<string, unknown>
  ): Promise<HumanReviewDecision> {
    // Under CLNCH core principle: All state mutations, status changes, and application drafts require human decision.
    const isMutation = ['status_change', 'application_step', 'draft_answer', 'checklist_item'].includes(actionType);
    return {
      requiresReview: isMutation,
      actionTitle: `Approve ${actionType.replace('_', ' ')}`,
      consequence: isMutation
        ? 'Executing this will record or mutate opportunity application state in your workspace.'
        : 'Read-only action. No mutation.',
      targetPayload: payload,
    };
  }

  public async classifyContent(content: {
    title?: string;
    text: string;
    url?: string;
    siteName?: string;
  }): Promise<ContentUnderstanding> {
    const text = (content.text || '').toLowerCase();
    const title = (content.title || '').toLowerCase();
    const url = (content.url || '').toLowerCase();

    // 1. Portfolio / Works detection
    if (
      url.includes('works') ||
      url.includes('portfolio') ||
      title.includes('portfolio') ||
      text.includes('selected works') ||
      text.includes('case studies') ||
      text.includes('my projects') ||
      (text.includes('art director') && text.includes('design'))
    ) {
      return {
        category: 'portfolio',
        isOpportunity: false,
        title: content.title || 'Work & Portfolio Showcase',
        summary: 'A creative or technical portfolio showcasing projects, selected works, and case studies.',
        sourceUrl: content.url,
        confidence: 0.92,
      };
    }

    // 2. Research Paper detection
    if (
      text.includes('abstract') &&
      (text.includes('arxiv') || text.includes('doi:') || text.includes('methodology') || text.includes('references'))
    ) {
      return {
        category: 'research_paper',
        isOpportunity: false,
        title: content.title || 'Academic Research Paper',
        summary: 'An academic research paper detailing experimental methodologies, findings, and analysis.',
        sourceUrl: content.url,
        confidence: 0.94,
      };
    }

    // 3. Scholarship detection
    if (text.includes('scholarship') || title.includes('scholarship') || text.includes('tuition assistance')) {
      return {
        category: 'scholarship',
        isOpportunity: true,
        title: content.title || 'Scholarship Opportunity',
        summary: 'An academic scholarship or bursary offering financial assistance for studies.',
        sourceUrl: content.url,
        confidence: 0.95,
      };
    }

    // 4. Job detection
    if (
      (text.includes('responsibilities') && text.includes('qualifications')) ||
      text.includes('apply for this job') ||
      title.includes('engineer') ||
      title.includes('developer') ||
      text.includes('compensation')
    ) {
      return {
        category: 'job',
        isOpportunity: true,
        title: content.title || 'Job Listing',
        summary: 'A career opening with specified role requirements, responsibilities, and qualifications.',
        sourceUrl: content.url,
        confidence: 0.92,
      };
    }

    // 4b. University Programme detection
    if (
      (/\b(master|msc|m\.sc\.|mba|phd|doctoral|bachelor|postgraduate|undergraduate|master school)\b/i.test(
        `${title} ${text}`
      ) &&
        /\b(programme|program|admissions|tuition|curriculum|degree|university|credits|ects)\b/i.test(
          `${title} ${text}`
        )) ||
      (/\b(university|admissions|master school)\b/i.test(`${title} ${url}`) &&
        /\b(programme|program|tuition|prerequisites|admissions)\b/i.test(text))
    ) {
      return {
        category: 'university_programme',
        isOpportunity: true,
        title: content.title || 'University Programme',
        summary: 'A university degree or admissions programme with academic prerequisites, tuition, and deadlines.',
        sourceUrl: content.url,
        confidence: 0.91,
      };
    }

    // 5. Grant detection
    if (text.includes('grant') || text.includes('non-dilutive funding') || text.includes('funding amount')) {
      return {
        category: 'grant',
        isOpportunity: true,
        title: content.title || 'Grant Programme',
        summary: 'A funding grant supporting innovative projects or research initiatives.',
        sourceUrl: content.url,
        confidence: 0.9,
      };
    }

    // 6. Accelerator / Incubator detection
    if (text.includes('accelerator') || text.includes('incubator') || text.includes('cohort') || text.includes('demo day')) {
      return {
        category: 'accelerator',
        isOpportunity: true,
        title: content.title || 'Venture Accelerator',
        summary: 'A startup accelerator or incubator program supporting early-stage ventures.',
        sourceUrl: content.url,
        confidence: 0.9,
      };
    }

    // 7. Fellowship detection
    if (text.includes('fellowship') || title.includes('fellowship') || text.includes('fellows program')) {
      return {
        category: 'fellowship',
        isOpportunity: true,
        title: content.title || 'Fellowship Program',
        summary: 'A funded fellowship supporting leaders, researchers, or innovators.',
        sourceUrl: content.url,
        confidence: 0.92,
      };
    }

    // 8. Contact Page detection
    if (url.includes('contact') || title.includes('contact') || text.includes('get in touch') || text.includes('send an inquiry')) {
      return {
        category: 'contact_page',
        isOpportunity: false,
        title: content.title || 'Contact Page',
        summary: 'A direct contact directory or form to reach the organization or individual.',
        sourceUrl: content.url,
        confidence: 0.95,
      };
    }

    // 9. Article / Blog post detection
    if (url.includes('/blog/') || text.includes('min read') || (text.includes('author') && text.includes('published'))) {
      return {
        category: 'article',
        isOpportunity: false,
        title: content.title || 'Article',
        summary: 'An informative article, blog post, or editorial analysis.',
        sourceUrl: content.url,
        confidence: 0.88,
      };
    }

    // 10. Company / Organization website
    if (text.includes('about us') || text.includes('our mission') || text.includes('services') || text.includes('products')) {
      return {
        category: 'company',
        isOpportunity: false,
        title: content.title || content.siteName || 'Company Page',
        summary: 'An organizational or company profile describing services, mission, and activities.',
        sourceUrl: content.url,
        confidence: 0.85,
      };
    }

    // Default general webpage
    return {
      category: 'webpage',
      isOpportunity: false,
      title: content.title || 'Webpage',
      summary: 'General web content or resource.',
      sourceUrl: content.url,
      confidence: 0.75,
    };
  }
}
