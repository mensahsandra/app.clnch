import { completeJsonWithFallback } from '../../llm/index.ts';
import { extractJsonObject } from '../../llm/json.ts';
import { HELPER_IDS, type HelperId, type HelperRoute } from './types.ts';

export const ROUTER_PROMPT_VERSION = 'helper-router-v1';
export const LOW_CONFIDENCE = 0.55;

const ROUTER_SYSTEM = `You route one CLNCH user message to exactly one helper.
Helpers:
- jobs: job search, roles, applications, fit for a job
- scholarships: MSc programmes, scholarships, university admissions
- funding: grants, accelerators, fellowships that fund work
- interview: interview prep, questions, stories
- direct: anything else that should be answered without a specialist

Return ONLY JSON:
{ "helper": "jobs|scholarships|funding|interview|direct", "confidence": 0-1, "reason": "short reason" }

If the message is ambiguous, still pick the closest helper and lower confidence.
Never invent facts about the user.`;

export function deterministicRoute(inquiry: string): HelperRoute {
  const text = inquiry.toLowerCase();
  if (/\b(interview|star stor(?:y|ies)|behavioural|behavioral)\b/.test(text)) {
    return { helper: 'interview', confidence: 0.8, reason: 'The message asks for interview preparation.' };
  }
  if (/\b(scholarship|msc|master'?s|university admission|postgraduate)\b/.test(text)) {
    return { helper: 'scholarships', confidence: 0.78, reason: 'The message is about scholarships or an MSc.' };
  }
  if (/\b(grant|accelerator|funding|fellowship fund)\b/.test(text)) {
    return { helper: 'funding', confidence: 0.76, reason: 'The message is about funding, a grant, or an accelerator.' };
  }
  if (/\b(jobs?|roles?|hiring|vacanc(?:y|ies)|careers?|apply for this position)\b/.test(text) || /https?:\/\/\S*(job|career|greenhouse|lever)/i.test(inquiry)) {
    return { helper: 'jobs', confidence: 0.74, reason: 'The message is about a job or role.' };
  }
  if (text.trim().length < 8) {
    return { helper: 'ask_user', confidence: 0.3, reason: 'The message is too short to route confidently.' };
  }
  return { helper: 'direct', confidence: 0.6, reason: 'No specialist helper matched; using a direct answer.' };
}

function parseRoute(raw: unknown): HelperRoute | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const helper = typeof row.helper === 'string' ? row.helper : '';
  const confidence = typeof row.confidence === 'number' ? row.confidence : Number(row.confidence);
  const reason = typeof row.reason === 'string' ? row.reason.trim() : '';
  if (!HELPER_IDS.includes(helper as HelperId) || !Number.isFinite(confidence) || !reason) return null;
  return {
    helper: helper as HelperId,
    confidence: Math.max(0, Math.min(1, confidence)),
    reason,
  };
}

export async function routeHelper(inquiry: string): Promise<HelperRoute> {
  const fallback = deterministicRoute(inquiry);
  try {
    const completion = await completeJsonWithFallback(
      {
        system: `${ROUTER_SYSTEM}\nPrompt version: ${ROUTER_PROMPT_VERSION}`,
        user: inquiry,
        schemaName: 'helper_route',
        schema: {
          type: 'object',
          required: ['helper', 'confidence', 'reason'],
          properties: {
            helper: { type: 'string' },
            confidence: { type: 'number' },
            reason: { type: 'string' },
          },
        },
      },
      {
        task: 'routing',
        validate: (text) => {
          if (!parseRoute(extractJsonObject(text))) throw new Error('invalid route');
        },
      },
    );
    const parsed = parseRoute(extractJsonObject(completion.text));
    if (!parsed) return fallback;
    if (parsed.confidence < LOW_CONFIDENCE) {
      return {
        helper: 'ask_user',
        confidence: parsed.confidence,
        reason: parsed.reason || 'Confidence is too low to pick a helper.',
        modelProvider: completion.provider,
        modelName: completion.model,
      };
    }
    return { ...parsed, modelProvider: completion.provider, modelName: completion.model };
  } catch {
    if (fallback.confidence < LOW_CONFIDENCE) {
      return { ...fallback, helper: 'ask_user' };
    }
    return fallback;
  }
}
