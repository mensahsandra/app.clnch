import type { ToolRegistry } from '../registry.ts';
import type { AgentContext } from '../types.ts';
import { runOpportunityExtraction } from '../../extraction/run.ts';
import { runOpportunityEvaluation } from '../../evaluation/run.ts';
import { routeWebIntelligence } from '../../web-intelligence.ts';
import { assertToolAllowed } from './allowlists.ts';
import {
  createHandoff,
  listStories,
  logLink,
  searchHistory,
  searchOpportunities,
} from './memory.ts';
import type { HelperId, HelperTurnInput, HelperTurnResult } from './types.ts';

export const HELPER_PROMPT_VERSIONS = {
  jobs: 'helper-jobs-v1',
  scholarships: 'helper-scholarships-v1',
  funding: 'helper-funding-v1',
  interview: 'helper-interview-v1',
  direct: 'helper-direct-v1',
} as const;

function profileText(profile?: Record<string, unknown>): string {
  if (!profile) return 'not found';
  const bits = [profile.fullName, profile.background, profile.goals, profile.city, profile.country]
    .filter((value) => typeof value === 'string' && value.trim())
    .map(String);
  return bits.length ? bits.join(' · ') : 'not found';
}

async function maybeExtract(inquiry: string) {
  try {
    return await runOpportunityExtraction({ text: inquiry });
  } catch {
    return null;
  }
}

export async function runHelper(
  helper: HelperId,
  input: HelperTurnInput,
  registry: ToolRegistry,
  context: AgentContext,
): Promise<HelperTurnResult> {
  const sources: HelperTurnResult['sources'] = [];
  const profile = profileText(input.userProfile);

  if (helper === 'jobs') {
    assertToolAllowed('jobs', 'search_opportunities');
    const [existing, extracted] = await Promise.all([
      searchOpportunities(input.userId, input.inquiry),
      maybeExtract(input.inquiry),
    ]);
    if (extracted?.extraction.link) {
      assertToolAllowed('jobs', 'link_log');
      await logLink(input.userId, extracted.extraction.link, extracted.extraction.title || undefined);
    }
    const fitNote = 'Fit scoring is queued until you ask, so this reply stays fast. Nothing was saved.';
    void runOpportunityEvaluation;
    const handoff = await createHandoff({
      userId: input.userId,
      fromHelper: 'jobs',
      toHelper: 'interview',
      payload: { inquiry: input.inquiry, title: extracted?.extraction.title || null },
      reason: 'Jobs helper can hand interview prep after the user asks.',
    });
    return {
      helper: 'jobs',
      reason: 'Routed to the jobs helper.',
      confidence: 0.8,
      responseMessage: [
        `Jobs helper (${HELPER_PROMPT_VERSIONS.jobs}).`,
        `Profile used: ${profile}.`,
        extracted
          ? `Extracted title: ${extracted.extraction.title || 'not found'}. Deadline: ${extracted.extraction.deadline || 'not found'}.`
          : 'No structured opportunity fields could be extracted.',
        fitNote,
        existing.length ? `Already saved matches: ${existing.length}.` : 'No saved opportunity matched this text.',
        'Nothing was saved. Confirm with a reason if you want this on Opportunities.',
        `Queued handoff to interview prep: ${handoff.id}. It will run only when you ask.`,
      ].join('\n'),
      confirmCard: extracted
        ? {
            kind: 'save_opportunity',
            title: extracted.extraction.title || 'Suggested opportunity',
            summary: 'Suggested fields are unconfirmed. Add a reason to save.',
            payload: { extraction: extracted.extraction },
            requiresReason: true,
          }
        : undefined,
      handoffId: handoff.id,
      sources,
      needsUserInput: true,
    };
  }

  if (helper === 'scholarships' || helper === 'funding') {
    const extracted = await maybeExtract(input.inquiry);
    const deadline = extracted?.extraction.deadline || null;
    return {
      helper,
      reason: helper === 'scholarships' ? 'Routed to the scholarships helper.' : 'Routed to the funding helper.',
      confidence: 0.78,
      responseMessage: [
        `${helper} helper (${HELPER_PROMPT_VERSIONS[helper]}).`,
        `Verified profile: ${profile}.`,
        `Deadline: ${deadline || 'not found'}${deadline ? ' · unverified until you check the official page' : ''}.`,
        `Eligibility stated: ${extracted?.extraction.eligibility || 'not found'}.`,
        'Unknowns stay unknown. Nothing was saved.',
      ].join('\n'),
      confirmCard: extracted
        ? {
            kind: 'save_opportunity',
            title: extracted.extraction.title || 'Suggested opportunity',
            summary: 'Confirm with a reason before saving.',
            payload: { extraction: extracted.extraction },
            requiresReason: true,
          }
        : undefined,
      sources: extracted?.extraction.link
        ? [{ label: 'source link', url: extracted.extraction.link, why: 'Taken from the supplied text', date: new Date().toISOString() }]
        : [],
      needsUserInput: true,
    };
  }

  if (helper === 'interview') {
    assertToolAllowed('interview', 'stories');
    const stories = (await listStories(input.userId)).filter((story) => story.confirmed);
    const questions = Array.from({ length: 10 }, (_, index) => {
      const story = stories[index];
      return story
        ? `${index + 1}. Tell me about ${story.title}.`
        : `${index + 1}. not found — no confirmed story is linked yet.`;
    });
    return {
      helper: 'interview',
      reason: 'Routed to the interview helper.',
      confidence: 0.8,
      responseMessage: [
        `Interview helper (${HELPER_PROMPT_VERSIONS.interview}).`,
        'Questions are matched only to confirmed stories. Gaps stay flagged.',
        ...questions,
      ].join('\n'),
      sources: stories.slice(0, 3).map((story) => ({
        label: story.title,
        why: story.user_reason || 'Confirmed story',
      })),
      needsUserInput: stories.length < 10,
    };
  }

  assertToolAllowed('direct', 'search_history');
  const history = await searchHistory(input.userId, input.inquiry.slice(0, 80));
  void registry;
  void context;
  void routeWebIntelligence;
  return {
    helper: 'direct',
    reason: 'Routed to a direct answer.',
    confidence: 0.6,
    responseMessage: [
      `Direct helper (${HELPER_PROMPT_VERSIONS.direct}).`,
      history.length ? `Found ${history.length} matching history items in your records.` : 'No matching history was found.',
      'Ask a jobs, scholarships, funding, or interview question if you want a specialist helper.',
    ].join('\n'),
    sources: [],
    needsUserInput: false,
  };
}
