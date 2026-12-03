import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  EXTRACTION_SYSTEM_PROMPT,
  buildAssistantSystemPrompt,
  buildAssessmentSystemPrompt,
  buildActionPreparationPrompt,
  type OpportunityContext,
  type UserProfileContext,
  type VoiceProfileContext,
  type ConversationMessage,
  type AssessmentResult,
} from './context-builder.ts';
import {
  captureAiGeneration,
  createAiObservationContext,
  type AiObservationContext,
} from './posthog-ai.ts';

export interface StructuredExtraction {
  title: string;
  organization: string;
  category: string;
  requirements: string[];
  deadline?: string;
  deadline_text?: string;
  location?: string;
  description: string;
  award_value?: string;
  eligibility_regions?: string[];
  application_url?: string;
  link: string;
  page_content?: string;
  source: string;
}

export interface PreparedActionData {
  id: string;
  actionType: 'status_change' | 'draft_answer' | 'application_step' | 'checklist_item';
  title: string;
  description: string;
  targetPayload: Record<string, unknown>;
  consequence: string;
  status: 'pending_approval' | 'approved' | 'rejected';
  createdAt: string;
}

export function getGeminiApiKey(): string {
  return (
    process.env.GEMINI_API_KEY ||
    process.env.API_KEY ||
    process.env.GOOGLE_API_KEY ||
    ''
  ).trim();
}

export function isGeminiAvailable(): boolean {
  return Boolean(getGeminiApiKey());
}

let genAiClient: GoogleGenAI | null = null;
let lastApiKeyUsed = '';

function getAiClient(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return null;
  }
  if (!genAiClient || lastApiKeyUsed !== apiKey) {
    genAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
    lastApiKeyUsed = apiKey;
  }
  return genAiClient;
}

// Resilient active candidate models according to @google/genai guidelines
const CANDIDATE_MODELS = [
  'gemini-3.8-flash',
  'gemini-3.1-flash-lite',
];

async function generateWithFallback(
  contents: string | any[],
  isJson = false,
  observation = createAiObservationContext()
): Promise<string | null> {
  const ai = getAiClient();
  if (!ai) {
    return null;
  }
  let lastError: unknown;

  for (const model of CANDIDATE_MODELS) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const startedAt = performance.now();
      try {
        const response = await ai.models.generateContent({
          model,
          contents: contents as any,
          config: {
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            ...(isJson ? { responseMimeType: 'application/json' } : {}),
          },
        });

        const text = response.text?.trim();
        captureAiGeneration({
          context: observation,
          model,
          input: contents,
          output: text,
          inputTokens: response.usageMetadata?.promptTokenCount,
          outputTokens: response.usageMetadata?.candidatesTokenCount,
          latency: (performance.now() - startedAt) / 1000,
        });
        if (text) return text;
      } catch (err: unknown) {
        captureAiGeneration({
          context: observation,
          model,
          input: contents,
          latency: (performance.now() - startedAt) / 1000,
          error: err,
        });
        lastError = err;
        const status = (err as { status?: number })?.status;
        const errStr = String(err);
        const isQuotaExhausted =
          status === 429 ||
          errStr.includes('resource_exhausted') ||
          errStr.includes('quota') ||
          errStr.includes('RESOURCE_EXHAUSTED');

        console.warn(
          `[CLNCH AI] Model ${model} (attempt ${attempt}) failed (status: ${status || 'unknown'}, quota: ${isQuotaExhausted}):`,
          err instanceof Error ? err.message : errStr
        );

        if (status === 404 || status === 400 || isQuotaExhausted) {
          // Break inner loop immediately and try next candidate model
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
      }
    }
  }

  console.warn(
    `[CLNCH AI] AI generation across fallback models encountered: ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`
  );
  return null;
}

/**
 * Deterministic structural extraction from webpage markdown and metadata.
 * Ensures opportunity extraction never crashes even when an AI key is not configured or rate-limited.
 */
function extractHeuristically(
  url: string,
  markdown: string,
  metadata: { title?: string; description?: string; ogSiteName?: string },
  contextHints?: { description?: string; categoryHints?: string[] }
): StructuredExtraction {
  // Title extraction
  let title = metadata.title?.trim();
  if (!title) {
    const h1Match = markdown.match(/^#\s+(.+)$/m);
    if (h1Match) title = h1Match[1].trim();
  }
  if (!title) {
    try {
      const u = new URL(url);
      const slug = u.pathname.split('/').filter(Boolean).pop();
      title = slug ? slug.replace(/[-_]/g, ' ') : u.hostname;
      title = title.charAt(0).toUpperCase() + title.slice(1);
    } catch {
      title = 'Captured Opportunity';
    }
  }
  title = title.replace(/\s*[|\-–—]\s*(?:Apply Now|Home|Official Site).*$/i, '').trim();

  // Organization extraction
  let organization = metadata.ogSiteName?.trim();
  if (!organization) {
    try {
      organization = new URL(url).hostname.replace(/^www\./, '');
    } catch {
      organization = 'Opportunity Host';
    }
  }

  // Description extraction
  let description = metadata.description?.trim();
  if (!description || description.length < 30) {
    const paragraphs = markdown
      .split(/\n\n+/)
      .map((p) => p.replace(/[#*`[\]]/g, '').trim())
      .filter((p) => p.length > 40 && !p.startsWith('http') && !/cookie|privacy|copyright/i.test(p));
    description = paragraphs.slice(0, 2).join('\n\n') || markdown.slice(0, 400);
  }

  // Category inference
  const lowerText = `${title} ${description} ${contextHints?.description || ''}`.toLowerCase();
  let category = 'grant';
  if (contextHints?.categoryHints && contextHints.categoryHints.length > 0) {
    category = contextHints.categoryHints[0];
  } else if (/grant|funding|award|capital|equity/i.test(lowerText)) {
    category = 'grant';
  } else if (/fellowship|scholarship|residency/i.test(lowerText)) {
    category = 'fellowship';
  } else if (/internship|apprentice/i.test(lowerText)) {
    category = 'internship';
  } else if (/hackathon|competition|challenge/i.test(lowerText)) {
    category = 'competition';
  } else if (/accelerator|incubator|venture/i.test(lowerText)) {
    category = 'accelerator';
  } else if (/course|workshop|bootcamp|masterclass|coursework/i.test(lowerText)) {
    category = 'course';
  } else if (/job|engineer|developer|designer|manager|specialist|analyst/i.test(lowerText)) {
    category = 'job';
  }

  // Requirements extraction
  const requirements: string[] = [];
  const reqSectionMatch = markdown.match(
    /(?:eligibility|requirements|qualifications|who should apply|who can apply)[\s\S]{1,1500}?(?=\n#{1,3}\s|\n\n\n|$)/i
  );
  const targetTextForReqs = reqSectionMatch ? reqSectionMatch[0] : markdown;
  const bulletMatches = targetTextForReqs.match(/^[\*\-•]\s+(.{10,180})/gm);
  if (bulletMatches) {
    for (const b of bulletMatches.slice(0, 6)) {
      const cleaned = b.replace(/^[\*\-•]\s+/, '').trim();
      if (
        cleaned &&
        !/cookie|terms|privacy|all rights/i.test(cleaned) &&
        !requirements.includes(cleaned)
      ) {
        requirements.push(cleaned);
      }
    }
  }

  // Deadline extraction
  let deadline: string | undefined;
  let deadline_text: string | undefined;
  const deadlineMatch = markdown.match(
    /(?:deadline|due\s+date|apply\s+by|closing\s+date|applications\s+close)[\s:]*([A-Za-z0-9,\.\s]{4,30})(?:\n|\.|$)/i
  );
  if (deadlineMatch) {
    deadline_text = deadlineMatch[1].trim();
    const parsedDate = new Date(deadline_text);
    if (!isNaN(parsedDate.getTime()) && parsedDate.getFullYear() >= 2024) {
      deadline = parsedDate.toISOString().slice(0, 10);
    }
  }

  // Award value
  let award_value: string | undefined;
  const awardMatch = markdown.match(
    /(\$[\d,]+(?:\s*(?:k|thousand|million|M|USD))?|€[\d,]+|£[\d,]+|\b\d+[\d,]*\s*USD\b)/i
  );
  if (awardMatch) {
    award_value = awardMatch[0].trim();
  }

  // Location
  let location = 'Global';
  if (/remote/i.test(lowerText)) {
    location = 'Remote';
  } else if (/hybrid/i.test(lowerText)) {
    location = 'Hybrid';
  }

  return {
    title,
    organization,
    category,
    requirements,
    deadline,
    deadline_text,
    location,
    description: description.slice(0, 1500),
    award_value,
    eligibility_regions: ['Global'],
    application_url: url,
    link: url,
    page_content: markdown.slice(0, 16000),
    source: 'firecrawl_structural',
  };
}

export async function extractOpportunityFromContent(
  url: string,
  markdown: string,
  metadata: { title?: string; description?: string; ogSiteName?: string },
  contextHints?: { description?: string; categoryHints?: string[] },
  observation?: AiObservationContext
): Promise<StructuredExtraction> {
  const apiKey = getGeminiApiKey();

  if (apiKey) {
    try {
      const hintText = [
        contextHints?.description ? `User note: ${contextHints.description}` : '',
        contextHints?.categoryHints?.length
          ? `User proposed categories: ${contextHints.categoryHints.join(', ')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n');

      const metaText = [
        metadata.title ? `Title from page metadata: ${metadata.title}` : '',
        metadata.ogSiteName ? `Site name: ${metadata.ogSiteName}` : '',
        metadata.description ? `Description from page metadata: ${metadata.description}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const prompt = `${EXTRACTION_SYSTEM_PROMPT}

URL: ${url}
${metaText ? `\nMetadata:\n${metaText}` : ''}
${hintText ? `\nUser Context:\n${hintText}` : ''}

=== EXTRACTED WEBPAGE CONTENT ===
${markdown.slice(0, 24000)}
`;

      const rawJson = await generateWithFallback(prompt, true, observation);
      if (rawJson) {
        const jsonMatch = rawJson.match(/\{[\s\S]*\}/);
        const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : JSON.parse(rawJson);

        return {
          title: parsed.title || metadata.title || 'Untitled Opportunity',
          organization:
            parsed.organization ||
            metadata.ogSiteName ||
            new URL(url).hostname.replace(/^www\./, ''),
          category: parsed.category || 'grant',
          requirements: Array.isArray(parsed.requirements) ? parsed.requirements : [],
          deadline: parsed.deadline || undefined,
          deadline_text: parsed.deadline_text || undefined,
          location: parsed.location || 'Global',
          description: parsed.description || metadata.description || '',
          award_value: parsed.award_value || undefined,
          eligibility_regions: Array.isArray(parsed.eligibility_regions)
            ? parsed.eligibility_regions
            : ['Global'],
          application_url: parsed.application_url || undefined,
          link: url,
          page_content: markdown.slice(0, 16000),
          source: 'gemini',
        };
      }
    } catch (err) {
      console.warn('[CLNCH Pipeline] Gemini extraction encountered an issue, using structural fallback:', err);
    }
  } else {
    console.warn('[CLNCH Pipeline] GEMINI_API_KEY is not set in server environment. Using high-fidelity structural extraction from page content.');
  }

  // Graceful structural fallback ensures capture NEVER crashes even without an API key
  return extractHeuristically(url, markdown, metadata, contextHints);
}

export async function chatWithOpportunityCoach(
  message: string,
  opportunity: OpportunityContext,
  conversationHistory: ConversationMessage[] = [],
  pageContent?: string,
  userProfile?: UserProfileContext,
  voiceProfile?: VoiceProfileContext,
  assessment?: AssessmentResult,
  attachments?: Array<{ name?: string; type?: string; dataUrl?: string }>,
  observation?: AiObservationContext
): Promise<{ reply: string; source: string }> {
  const systemPrompt = buildAssistantSystemPrompt({
    opportunity,
    userProfile,
    voiceProfile,
    pageContent,
    assessment,
  });

  const historyFormatted = conversationHistory
    .slice(-10)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n\n');

  const fullPrompt = `${systemPrompt}

=== CONVERSATION HISTORY ===
${historyFormatted || 'None yet.'}

User: ${message}
Assistant:`;

  // Multimodal image support if attachments are provided
  let requestContents: string | any[] = fullPrompt;
  if (attachments && attachments.length > 0) {
    const inlineParts = attachments
      .filter((att) => att.dataUrl && att.dataUrl.includes(','))
      .map((att) => {
        const parts = att.dataUrl!.split(',');
        const header = parts[0];
        const base64Data = parts[1];
        const mimeMatch = header.match(/:(.*?);/);
        const mimeType = mimeMatch ? mimeMatch[1] : att.type || 'image/png';
        return {
          inlineData: {
            mimeType,
            data: base64Data,
          },
        };
      });

    if (inlineParts.length > 0) {
      requestContents = [{ text: fullPrompt }, ...inlineParts];
    }
  }

  const reply = await generateWithFallback(requestContents, false, observation);
  if (!reply) {
    const oppTitle = opportunity.title || 'this opportunity';
    const org = opportunity.org ? ` by ${opportunity.org}` : '';
    const dl = opportunity.deadline ? ` (Deadline: ${opportunity.deadline})` : '';
    return {
      reply: `I have loaded context for **${oppTitle}**${org}.${dl}\n\nTo enable live interactive AI analysis, please attach a Gemini API key in the AI Studio **Settings > Secrets** panel. In the meantime, you can review requirements, schedule deadlines, and prepare your next action.`,
      source: 'system_context',
    };
  }

  return {
    reply: reply.trim(),
    source: 'gemini',
  };
}

export async function assessOpportunityEligibility(
  opportunity: OpportunityContext,
  userProfile?: UserProfileContext,
  observation?: AiObservationContext
): Promise<{ assessment: AssessmentResult; source: string }> {
  const systemPrompt = buildAssessmentSystemPrompt({
    opportunity,
    userProfile,
  });

  const rawJson = await generateWithFallback(systemPrompt, true, observation);

  if (!rawJson) {
    const hasReqs = Array.isArray(opportunity.requirements) && opportunity.requirements.length > 0;
    return {
      assessment: {
        fit_rating: 'moderate',
        summary: `Preliminary evaluation for ${opportunity.title || 'opportunity'}. ${
          hasReqs ? `${opportunity.requirements.length} eligibility criteria noted.` : 'Open criteria.'
        }`,
        matching_criteria: opportunity.requirements?.slice(0, 3) || ['General domain background'],
        missing_criteria: [],
        recommendations: [
          'Review the application guidelines and verify submission requirements prior to deadline.',
        ],
      },
      source: 'structural_assessment',
    };
  }

  try {
    const jsonMatch = rawJson.match(/\{[\s\S]*\}/);
    const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : JSON.parse(rawJson);

    return {
      assessment: {
        fit_rating: ['strong', 'moderate', 'weak'].includes(parsed.fit_rating)
          ? parsed.fit_rating
          : 'moderate',
        summary: parsed.summary || 'Fit assessed based on available requirements and profile.',
        matching_criteria: Array.isArray(parsed.matching_criteria)
          ? parsed.matching_criteria
          : [],
        missing_criteria: Array.isArray(parsed.missing_criteria)
          ? parsed.missing_criteria
          : [],
        recommendations: Array.isArray(parsed.recommendations)
          ? parsed.recommendations
          : [],
      },
      source: 'gemini',
    };
  } catch (err) {
    console.warn('Failed to parse assessment JSON, using fallback assessment:', err);
    return {
      assessment: {
        fit_rating: 'moderate',
        summary: `Evaluation for ${opportunity.title || 'opportunity'}.`,
        matching_criteria: opportunity.requirements?.slice(0, 2) || [],
        missing_criteria: [],
        recommendations: ['Review guidelines before preparing application step.'],
      },
      source: 'structural_assessment',
    };
  }
}

export async function prepareActionFromIntent(
  opportunity: OpportunityContext,
  actionType: 'status_change' | 'draft_answer' | 'application_step' | 'checklist_item',
  userGoal: string,
  userProfile?: UserProfileContext,
  voiceProfile?: VoiceProfileContext,
  parameters?: Record<string, unknown>,
  observation?: AiObservationContext
): Promise<{ preparedAction: PreparedActionData; source: string }> {
  const prompt = buildActionPreparationPrompt({
    opportunity,
    userGoal,
    actionType,
    userProfile,
    voiceProfile,
    parameters,
  });

  const rawJson = await generateWithFallback(prompt, true, observation);

  if (!rawJson) {
    return {
      preparedAction: {
        id: `act_${Date.now()}`,
        actionType,
        title: `Prepare ${actionType.replace('_', ' ')} for ${opportunity.title || 'opportunity'}`,
        description: userGoal || `Planned step for ${opportunity.title || 'opportunity'}`,
        targetPayload: parameters || {},
        consequence: 'Executing this will record your planned next step.',
        status: 'pending_approval',
        createdAt: new Date().toISOString(),
      },
      source: 'default_prepared',
    };
  }

  try {
    const jsonMatch = rawJson.match(/\{[\s\S]*\}/);
    const parsed = jsonMatch ? JSON.parse(jsonMatch[0]) : JSON.parse(rawJson);

    return {
      preparedAction: {
        id: `act_${Date.now()}`,
        actionType,
        title: parsed.title || `Prepared ${actionType.replace('_', ' ')}`,
        description: parsed.description || userGoal,
        targetPayload: parsed.targetPayload || parameters || {},
        consequence: parsed.consequence || 'Executing this will update your opportunity record.',
        status: 'pending_approval',
        createdAt: new Date().toISOString(),
      },
      source: 'gemini',
    };
  } catch (err) {
    console.warn('Failed to parse action preparation JSON, using fallback action:', err);
    return {
      preparedAction: {
        id: `act_${Date.now()}`,
        actionType,
        title: `Prepared ${actionType.replace('_', ' ')}`,
        description: userGoal,
        targetPayload: parameters || {},
        consequence: 'Executing this will record your planned action.',
        status: 'pending_approval',
        createdAt: new Date().toISOString(),
      },
      source: 'default_prepared',
    };
  }
}
