import type { Opportunity, InquiryStage } from '../types';
import type { ContentUnderstanding } from '../types/intelligence';

export interface ContextualAction {
  id: string;
  label: string;
  type: 'assess' | 'prepare' | 'open_url' | 'ask_query' | 'status_change';
  variant: 'primary' | 'secondary' | 'outline' | 'external';
  description?: string;
  query?: string;
  actionType?: 'status_change' | 'draft_answer' | 'application_step' | 'checklist_item';
  targetUrl?: string;
}

export function getContextualActions(
  opportunity?: Opportunity | null,
  stage: InquiryStage = 'understand',
  hasAssessment: boolean = false,
  contentUnderstanding?: ContentUnderstanding | null
): ContextualAction[] {
  // If we have explicit content understanding from Step 4 intelligent inquiry
  if (contentUnderstanding) {
    const cat = contentUnderstanding.category;
    const title = contentUnderstanding.title;
    const actions: ContextualAction[] = [];
    const extUrl = contentUnderstanding.sourceUrl;

    if (cat === 'portfolio') {
      actions.push({
        id: 'explore_projects',
        label: 'Explore the projects',
        type: 'ask_query',
        query: `What are the key projects, case studies, and creative works showcased on ${title}?`,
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
      if (extUrl) {
        actions.push({
          id: 'open_site',
          label: 'Visit portfolio',
          type: 'open_url',
          targetUrl: extUrl,
          variant: 'external',
        });
      }
      return actions;
    }

    if (cat === 'research_paper') {
      actions.push({
        id: 'explain_simply',
        label: 'Explain this simply',
        query: `Explain the core concepts and findings of "${title}" in simple, accessible terms.`,
        type: 'ask_query',
        variant: 'primary',
      });
      actions.push({
        id: 'summarize_methodology',
        label: 'Summarize the methodology',
        query: `What methodology, experimental setup, and datasets were used in this paper?`,
        type: 'ask_query',
        variant: 'secondary',
      });
      actions.push({
        id: 'find_related_research',
        label: 'Find related research',
        query: `What are the most notable related papers and citations connected to this work?`,
        type: 'ask_query',
        variant: 'secondary',
      });
      return actions;
    }

    if (cat === 'company') {
      actions.push({
        id: 'explore_services',
        label: 'Explore services',
        query: `What are the core services, solutions, and capabilities of ${title}?`,
        type: 'ask_query',
        variant: 'primary',
      });
      actions.push({
        id: 'draft_enquiry',
        label: 'Draft an enquiry',
        query: `Help me draft a business inquiry to ${title}.`,
        type: 'prepare',
        actionType: 'draft_answer',
        variant: 'secondary',
      });
      return actions;
    }

    if (cat === 'contact_page') {
      actions.push({
        id: 'draft_enquiry',
        label: 'Draft an enquiry',
        query: `Draft a professional outreach message for this contact page.`,
        type: 'prepare',
        actionType: 'draft_answer',
        variant: 'primary',
      });
      actions.push({
        id: 'find_person',
        label: 'Help me find the right person',
        query: `Who is the best point of contact for my enquiry?`,
        type: 'ask_query',
        variant: 'secondary',
      });
      return actions;
    }

    if (cat === 'form') {
      actions.push({
        id: 'explain_form',
        label: 'Explain this form',
        query: `Break down the instructions and questions in this form.`,
        type: 'ask_query',
        variant: 'primary',
      });
      actions.push({
        id: 'prepare_answers',
        label: 'Help me prepare my answers',
        query: `Help me draft compelling responses to each section of this form.`,
        type: 'prepare',
        actionType: 'draft_answer',
        variant: 'secondary',
      });
      return actions;
    }

    if (cat === 'article') {
      actions.push({
        id: 'summarize_article',
        label: 'Summarize key arguments',
        query: `Summarize the central arguments and conclusions of "${title}".`,
        type: 'ask_query',
        variant: 'primary',
      });
      return actions;
    }
  }

  if (!opportunity) {
    return [
      {
        id: 'explore_opportunities',
        label: 'Find opportunities',
        type: 'ask_query',
        query: 'What high-value opportunities match my profile and current goals?',
        variant: 'primary',
      },
      {
        id: 'general_guidance',
        label: 'Application strategy',
        type: 'ask_query',
        query: 'How should I structure my personal statement and timeline?',
        variant: 'secondary',
      },
    ];
  }

  const cat = (opportunity.category || '').toLowerCase();
  const titleLower = (opportunity.title || '').toLowerCase();
  const descLower = (opportunity.description || '').toLowerCase();
  const actions: ContextualAction[] = [];

  const externalUrl = opportunity.application_url || opportunity.link;

  // Determine if it's a partnership / corporate enquiry / general company site
  const isPartnership =
    cat === 'partnership' ||
    titleLower.includes('partner') ||
    descLower.includes('partnership') ||
    descLower.includes('enquiries') ||
    descLower.includes('strategic partner') ||
    descLower.includes('deployment');

  // Determine if it's a scholarship
  const isScholarship =
    cat === 'scholarship' ||
    titleLower.includes('scholarship') ||
    descLower.includes('scholarship');

  // Determine if it's a job
  const isJob =
    cat === 'job' ||
    cat === 'internship' ||
    titleLower.includes('engineer') ||
    titleLower.includes('developer') ||
    titleLower.includes('manager') ||
    titleLower.includes('lead') ||
    descLower.includes('salary');

  // Determine if it's a grant
  const isGrant =
    cat === 'grant' ||
    titleLower.includes('grant') ||
    descLower.includes('non-dilutive funding') ||
    descLower.includes('grantee');

  // Determine if it's an accelerator
  const isAccelerator =
    cat === 'accelerator' ||
    titleLower.includes('accelerator') ||
    titleLower.includes('incubator') ||
    descLower.includes('cohort');

  // Determine if it's a fellowship
  const isFellowship =
    cat === 'fellowship' ||
    titleLower.includes('fellowship') ||
    descLower.includes('fellow');

  if (isScholarship) {
    actions.push({
      id: 'check_eligibility',
      label: 'Check eligibility',
      type: 'ask_query',
      query: `What are the exact eligibility criteria, academic requirements, and citizenship limits for ${opportunity.title}?`,
      variant: 'secondary',
      description: 'Review academic and background criteria',
    });
    actions.push({
      id: 'assess_fit',
      label: hasAssessment ? 'Re-assess my fit' : 'Assess my fit',
      type: 'assess',
      variant: hasAssessment ? 'outline' : 'primary',
      description: 'Evaluate fit against user profile',
    });
    actions.push({
      id: 'prepare_application',
      label: 'Prepare application',
      type: 'prepare',
      actionType: 'draft_answer',
      variant: 'secondary',
      description: 'Draft application answers and essay outlines',
    });
    if (externalUrl) {
      actions.push({
        id: 'open_application',
        label: 'Open application',
        type: 'open_url',
        targetUrl: externalUrl,
        variant: 'external',
      });
    }
  } else if (isJob) {
    actions.push({
      id: 'check_requirements',
      label: 'Check requirements',
      type: 'ask_query',
      query: `What are the core technical requirements, qualifications, and responsibilities for this ${opportunity.title} role?`,
      variant: 'secondary',
    });
    actions.push({
      id: 'assess_fit',
      label: hasAssessment ? 'Re-assess my fit' : 'Assess my fit',
      type: 'assess',
      variant: hasAssessment ? 'outline' : 'primary',
    });
    actions.push({
      id: 'prepare_application',
      label: 'Prepare application',
      type: 'prepare',
      actionType: 'draft_answer',
      variant: 'secondary',
    });
    if (externalUrl) {
      actions.push({
        id: 'open_job',
        label: 'Open job posting',
        type: 'open_url',
        targetUrl: externalUrl,
        variant: 'external',
      });
    }
  } else if (isPartnership) {
    actions.push({
      id: 'explore_requirements',
      label: 'Explore requirements',
      type: 'ask_query',
      query: `What are ${opportunity.org}'s requirements, deployments, and what are they actually looking for in partners?`,
      variant: 'secondary',
    });
    actions.push({
      id: 'draft_outreach',
      label: 'Draft inquiry & outreach',
      type: 'prepare',
      actionType: 'draft_answer',
      variant: 'primary',
    });
    actions.push({
      id: 'research_company',
      label: 'Research company',
      type: 'ask_query',
      query: `Give me a deep strategic breakdown of ${opportunity.org}'s mission, leadership, and current focus areas.`,
      variant: 'secondary',
    });
    if (externalUrl) {
      actions.push({
        id: 'open_site',
        label: 'Visit website',
        type: 'open_url',
        targetUrl: externalUrl,
        variant: 'external',
      });
    }
  } else if (isGrant) {
    actions.push({
      id: 'review_funding_criteria',
      label: 'Review funding criteria',
      type: 'ask_query',
      query: `What are the funding criteria, allowable budget items, and evaluation metrics for ${opportunity.title}?`,
      variant: 'secondary',
    });
    actions.push({
      id: 'assess_fit',
      label: hasAssessment ? 'Re-assess project fit' : 'Assess project fit',
      type: 'assess',
      variant: hasAssessment ? 'outline' : 'primary',
    });
    actions.push({
      id: 'draft_proposal',
      label: 'Draft proposal outline',
      type: 'prepare',
      actionType: 'draft_answer',
      variant: 'secondary',
    });
    if (externalUrl) {
      actions.push({
        id: 'open_grant',
        label: 'Open grant details',
        type: 'open_url',
        targetUrl: externalUrl,
        variant: 'external',
      });
    }
  } else if (isAccelerator) {
    actions.push({
      id: 'check_cohort_criteria',
      label: 'Check cohort criteria',
      type: 'ask_query',
      query: `What stage startups and sector focus is ${opportunity.org} accepting for this cohort?`,
      variant: 'secondary',
    });
    actions.push({
      id: 'assess_fit',
      label: hasAssessment ? 'Re-assess startup fit' : 'Assess startup fit',
      type: 'assess',
      variant: hasAssessment ? 'outline' : 'primary',
    });
    actions.push({
      id: 'prepare_application',
      label: 'Prepare pitch answers',
      type: 'prepare',
      actionType: 'draft_answer',
      variant: 'secondary',
    });
    if (externalUrl) {
      actions.push({
        id: 'open_accelerator',
        label: 'Open accelerator',
        type: 'open_url',
        targetUrl: externalUrl,
        variant: 'external',
      });
    }
  } else {
    // Fellowship / Default opportunity category
    actions.push({
      id: 'check_eligibility',
      label: 'Check eligibility',
      type: 'ask_query',
      query: `What are the eligibility requirements, citizenship constraints, and qualifications for ${opportunity.title}?`,
      variant: 'secondary',
    });
    actions.push({
      id: 'assess_fit',
      label: hasAssessment ? 'Re-assess my fit' : 'Assess my fit',
      type: 'assess',
      variant: hasAssessment ? 'outline' : 'primary',
    });
    actions.push({
      id: 'prepare_application',
      label: 'Prepare application',
      type: 'prepare',
      actionType: 'draft_answer',
      variant: 'secondary',
    });
    if (externalUrl) {
      actions.push({
        id: 'open_programme',
        label: 'Open programme',
        type: 'open_url',
        targetUrl: externalUrl,
        variant: 'external',
      });
    }
  }

  return actions;
}
