import type {
  ContentCategory,
  ContentUnderstanding,
  ContextualSuggestedAction,
} from './types';

/**
 * Derives a concise, human-readable conversation title from understood content and user inquiry.
 * Never exposes raw URLs or internal state machine names (INQUIRY, ASSESS, PREPARE).
 */
export function deriveHumanConversationTitle(
  understanding?: ContentUnderstanding,
  rawInquiry?: string
): string {
  // If understanding gave a clean title
  if (understanding?.title && !understanding.title.startsWith('http')) {
    const title = understanding.title.trim();
    if (understanding.category === 'portfolio') {
      return title.toLowerCase().includes('portfolio') || title.toLowerCase().includes('works')
        ? title
        : `${title} — Works & Portfolio`;
    }
    if (understanding.category === 'research_paper') {
      return title.toLowerCase().startsWith('understanding')
        ? title
        : `Understanding "${title.length > 40 ? title.slice(0, 37) + '…' : title}"`;
    }
    if (understanding.category === 'company') {
      return `${title} Overview`;
    }
    if (understanding.category === 'scholarship' || understanding.category === 'grant' || understanding.category === 'fellowship') {
      return `${title} Application`;
    }
    if (understanding.category === 'job') {
      return `${title} Role`;
    }
    return title.length > 50 ? title.slice(0, 47) + '…' : title;
  }

  // Fallback to inquiry text
  if (rawInquiry && rawInquiry.trim().length > 0) {
    const text = rawInquiry.trim();
    // If it's a URL
    if (text.startsWith('http://') || text.startsWith('https://')) {
      try {
        const parsed = new URL(text);
        const host = parsed.hostname.replace(/^www\./, '');
        const pathPart = parsed.pathname.split('/').filter(Boolean).pop();
        if (pathPart && pathPart.length > 2) {
          const formattedPath = pathPart
            .replace(/[-_]/g, ' ')
            .replace(/\b\w/g, (c) => c.toUpperCase());
          return `${formattedPath} (${host})`;
        }
        return `Webpage: ${host}`;
      } catch {
        return 'Web Inquiry';
      }
    }

    // Clean conversational inquiry
    const cleaned = text
      .replace(/^([Ff]ind|[Ss]earch for|[Ww]hat is|[Ww]hat are|[Tt]ell me about|[Hh]ow do I apply for|[Ll]ooking for|[Ii]s this)\s+/i, '')
      .replace(/[?!.]+$/, '');

    if (cleaned.length > 0) {
      const capitalized = cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
      return capitalized.length > 45 ? capitalized.slice(0, 42) + '…' : capitalized;
    }
  }

  return 'Inquiry';
}

/**
 * Generates context-aware suggested actions strictly tailored to the understood content category and state.
 * Never permanently shows generic "Check eligibility / Assess my fit" for non-opportunity inquiries.
 * If no suggested action is useful, returns empty array [].
 */
export function generateContextualSuggestedActions(
  understanding?: ContentUnderstanding,
  _inquiry?: string
): ContextualSuggestedAction[] {
  if (!understanding) {
    return [];
  }

  const category = understanding.category;
  const actions: ContextualSuggestedAction[] = [];
  const externalUrl = understanding.sourceUrl;

  switch (category) {
    case 'portfolio':
      actions.push({
        id: 'explore_projects',
        label: 'Explore the projects',
        query: `What are the key projects, case studies, and creative works showcased on ${understanding.title}?`,
        type: 'ask_query',
        variant: 'primary',
      });
      actions.push({
        id: 'summarize_site',
        label: 'Summarize this site',
        query: `Give me a concise summary of the background, focus areas, and skills shown here.`,
        type: 'ask_query',
        variant: 'secondary',
      });
      actions.push({
        id: 'tell_me_about',
        label: 'Tell me what this is about',
        query: `What is the background and key focus of the creator of this portfolio?`,
        type: 'ask_query',
        variant: 'secondary',
      });
      if (externalUrl) {
        actions.push({
          id: 'open_portfolio',
          label: 'Visit portfolio',
          query: `Open link ${externalUrl}`,
          type: 'open_url',
          targetUrl: externalUrl,
          variant: 'external',
        });
      }
      break;

    case 'company':
      actions.push({
        id: 'explore_services',
        label: 'Explore company services',
        query: `What services, products, or core offerings does ${understanding.title} provide?`,
        type: 'ask_query',
        variant: 'primary',
      });
      actions.push({
        id: 'draft_enquiry',
        label: 'Draft an enquiry',
        query: `Help me draft a professional enquiry to ${understanding.title}.`,
        type: 'prepare',
        actionType: 'draft_answer',
        variant: 'secondary',
      });
      actions.push({
        id: 'summarize_mission',
        label: 'Summarize company focus',
        query: `What is the mission, leadership, and market position of ${understanding.title}?`,
        type: 'ask_query',
        variant: 'secondary',
      });
      break;

    case 'research_paper':
      actions.push({
        id: 'explain_simply',
        label: 'Explain this simply',
        query: `Can you explain the core concepts and findings of "${understanding.title}" in plain language?`,
        type: 'ask_query',
        variant: 'primary',
      });
      actions.push({
        id: 'summarize_methodology',
        label: 'Summarize the methodology',
        query: `What methodology, dataset, and experimental setup did the authors use in this paper?`,
        type: 'ask_query',
        variant: 'secondary',
      });
      actions.push({
        id: 'find_related_research',
        label: 'Find related research',
        query: `What are the most relevant related papers and follow-up works in this area?`,
        type: 'ask_query',
        variant: 'secondary',
      });
      break;

    case 'job':
      actions.push({
        id: 'compare_experience',
        label: 'Compare it with my experience',
        query: `Compare the requirements of this ${understanding.title} role with my profile and background.`,
        type: 'assess',
        variant: 'primary',
      });
      actions.push({
        id: 'explain_requirements',
        label: 'Explain the requirements',
        query: `What are the core technical qualifications, day-to-day duties, and expectations for this role?`,
        type: 'ask_query',
        variant: 'secondary',
      });
      actions.push({
        id: 'prepare_application',
        label: 'Help me prepare an application',
        query: `Help me prepare a tailored cover letter and resume bullet points for this position.`,
        type: 'prepare',
        actionType: 'draft_answer',
        variant: 'secondary',
      });
      break;

    case 'scholarship':
      actions.push({
        id: 'check_eligibility',
        label: 'Check my eligibility',
        query: `What are the exact eligibility rules, nationality constraints, and academic requirements for ${understanding.title}?`,
        type: 'assess',
        variant: 'primary',
      });
      actions.push({
        id: 'show_requirements',
        label: 'Show me what I need',
        query: `What documents, essays, transcripts, and recommendation letters are required to apply?`,
        type: 'ask_query',
        variant: 'secondary',
      });
      actions.push({
        id: 'find_deadline',
        label: 'Find the deadline',
        query: `What are the submission deadlines, decision timelines, and interview dates?`,
        type: 'ask_query',
        variant: 'secondary',
      });
      break;

    case 'grant':
      actions.push({
        id: 'review_funding_criteria',
        label: 'Review funding criteria',
        query: `What are the funding guidelines, eligible expenses, and project scope for ${understanding.title}?`,
        type: 'ask_query',
        variant: 'secondary',
      });
      actions.push({
        id: 'assess_fit',
        label: 'Assess project fit',
        query: `Assess whether my project aligns with the objectives of ${understanding.title}.`,
        type: 'assess',
        variant: 'primary',
      });
      actions.push({
        id: 'draft_proposal',
        label: 'Draft proposal outline',
        query: `Help me structure a winning grant proposal outline for ${understanding.title}.`,
        type: 'prepare',
        actionType: 'draft_answer',
        variant: 'secondary',
      });
      break;

    case 'fellowship':
      actions.push({
        id: 'check_eligibility',
        label: 'Check eligibility criteria',
        query: `What are the criteria, fellow commitments, and stipend terms for ${understanding.title}?`,
        type: 'assess',
        variant: 'primary',
      });
      actions.push({
        id: 'prepare_application',
        label: 'Prepare application draft',
        query: `Help me outline my personal statement and project pitch for ${understanding.title}.`,
        type: 'prepare',
        actionType: 'draft_answer',
        variant: 'secondary',
      });
      break;

    case 'contact_page':
      actions.push({
        id: 'draft_enquiry',
        label: 'Draft an enquiry',
        query: `Help me draft a concise, professional message for this contact page.`,
        type: 'prepare',
        actionType: 'draft_answer',
        variant: 'primary',
      });
      actions.push({
        id: 'find_right_person',
        label: 'Help me find the right person',
        query: `Who is the best person or department to contact for my inquiry?`,
        type: 'ask_query',
        variant: 'secondary',
      });
      break;

    case 'form':
      actions.push({
        id: 'explain_form',
        label: 'Explain this form',
        query: `Break down the sections, required fields, and instructions for this form.`,
        type: 'ask_query',
        variant: 'primary',
      });
      actions.push({
        id: 'prepare_answers',
        label: 'Help me prepare my answers',
        query: `Help me draft clear, impactful responses to the form prompts.`,
        type: 'prepare',
        actionType: 'draft_answer',
        variant: 'secondary',
      });
      break;

    case 'article':
      actions.push({
        id: 'summarize_article',
        label: 'Summarize key arguments',
        query: `What are the main takeaways, arguments, and conclusions in this article?`,
        type: 'ask_query',
        variant: 'primary',
      });
      actions.push({
        id: 'critical_takeaways',
        label: 'Extract key insights',
        query: `Extract the most important data points, quotes, and takeaways from this piece.`,
        type: 'ask_query',
        variant: 'secondary',
      });
      break;

    default:
      if (understanding.isOpportunity) {
        actions.push({
          id: 'check_requirements',
          label: 'Check requirements',
          query: `What are the requirements and guidelines for ${understanding.title}?`,
          type: 'ask_query',
          variant: 'primary',
        });
        actions.push({
          id: 'assess_fit',
          label: 'Assess my fit',
          query: `Evaluate my readiness and fit for ${understanding.title}.`,
          type: 'assess',
          variant: 'secondary',
        });
      } else {
        actions.push({
          id: 'summarize_page',
          label: 'Summarize this page',
          query: `Give me a concise summary of the key content and purpose of this webpage.`,
          type: 'ask_query',
          variant: 'primary',
        });
      }
      break;
  }

  return actions;
}

/**
 * Builds a natural, conversational opening response based on actual understood content.
 * Never regurgitates raw database dumps or fabricated metadata.
 */
export function buildNaturalInitialResponse(
  understanding: ContentUnderstanding,
  markdownSnippet?: string,
  userInquiry?: string
): string {
  const category = understanding.category;
  const title = understanding.title || 'this page';

  // If user explicitly asked a question (e.g. "Is this worth applying for?", "What does this mean?")
  const lowerInquiry = (userInquiry || '').toLowerCase();
  const hasSpecificQuestion =
    lowerInquiry.length > 5 &&
    !lowerInquiry.startsWith('http://') &&
    !lowerInquiry.startsWith('https://');

  if (category === 'portfolio') {
    return `I've looked through the page. It appears to be a portfolio showcase featuring **${title}**. What would you like to explore about the projects, background, or case studies?`;
  }

  if (category === 'research_paper') {
    return `I've reviewed the research paper **"${title}"**. ${understanding.summary}\n\nWould you like a simplified overview of the key concepts, or should we examine the methodology and results?`;
  }

  if (category === 'company') {
    return `I've reviewed the website for **${title}**. It represents an organization focusing on ${understanding.summary.toLowerCase()}.\n\nHow can I help you explore their offerings, mission, or prepare an enquiry?`;
  }

  if (category === 'contact_page') {
    return `I've checked the contact page for **${title}**. I can help you draft a targeted outreach message or identify the right points of contact. What would you like to ask them?`;
  }

  if (category === 'article') {
    return `I've read through the article **"${title}"**. ${understanding.summary}\n\nWhat aspect would you like to analyze or summarize?`;
  }

  if (category === 'form') {
    return `I've inspected the form for **${title}**. I can help you understand the submission requirements or prepare your responses. What questions do you have?`;
  }

  if (understanding.isOpportunity) {
    if (hasSpecificQuestion && (lowerInquiry.includes('fit') || lowerInquiry.includes('worth') || lowerInquiry.includes('eligible'))) {
      return `I've analyzed **${title}**. It is an active ${category.replace(/_/g, ' ')} with specified criteria. Let's examine your fit and qualifications to see if it's worth applying for.`;
    }
    return `I've reviewed the details for **${title}**. It appears to be a ${category.replace(/_/g, ' ')}. Would you like to review the eligibility criteria, assess your fit, or prepare an application?`;
  }

  // General webpage
  return `I've retrieved and reviewed the page at **${title}**. ${understanding.summary}\n\nWhat would you like to know or do with this content?`;
}
