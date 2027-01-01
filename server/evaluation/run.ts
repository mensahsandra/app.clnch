import { createHash } from 'crypto';
import type { UserProfileContext } from '../context-builder.ts';
import { completeJsonWithFallback } from '../llm/index.ts';
import type { MemorySearchHit } from '../memory/types.ts';
import { formatRecalledContext } from '../memory/types.ts';
import { extractJsonObject } from '../llm/json.ts';
import {
  EVALUATION_JSON_SCHEMA,
  EvaluationSchemaError,
  PROMPT_VERSION,
  parseOpportunityEvaluation,
  type OpportunityEvaluation,
} from './schema.ts';
import {
  EVALUATION_SYSTEM_PROMPT,
  buildEvaluationUserPrompt,
  buildProfileSummary,
} from './prompt.ts';

export interface RunEvaluationInput {
  userReason: string;
  opportunityContent: string;
  sourceUrl?: string;
  userProfile?: UserProfileContext;
  confirmedMemories?: string[];
  recalledContext?: MemorySearchHit[];
}

export interface RunEvaluationResult {
  evaluation: OpportunityEvaluation;
  contentHash: string;
  retrievedContent: string;
}

function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

async function completeAndParse(
  userPrompt: string,
  evaluatedAt: string,
): Promise<OpportunityEvaluation> {
  const first = await completeJsonWithFallback({
    system: EVALUATION_SYSTEM_PROMPT,
    user: userPrompt,
    schemaName: 'opportunity_evaluation',
    schema: EVALUATION_JSON_SCHEMA as unknown as Record<string, unknown>,
  }, { task: 'evaluation' });

  const tryParse = (text: string, provider: string, model: string) =>
    parseOpportunityEvaluation(extractJsonObject(text), {
      prompt_version: PROMPT_VERSION,
      model_provider: provider,
      model_name: model,
      evaluated_at: evaluatedAt,
    });

  try {
    return tryParse(first.text, first.provider, first.model);
  } catch (err) {
    const repairPrompt = [
      userPrompt,
      '',
      '=== PREVIOUS RESPONSE WAS INVALID JSON OR FAILED SCHEMA CHECK ===',
      err instanceof Error ? err.message : 'invalid JSON',
      'Return ONLY a valid JSON object matching the required schema. Do not invent facts.',
    ].join('\n');

    const second = await completeJsonWithFallback({
      system: EVALUATION_SYSTEM_PROMPT,
      user: repairPrompt,
      schemaName: 'opportunity_evaluation',
      schema: EVALUATION_JSON_SCHEMA as unknown as Record<string, unknown>,
    }, { task: 'evaluation' });
    return tryParse(second.text, second.provider, second.model);
  }
}

export async function runOpportunityEvaluation(
  input: RunEvaluationInput,
): Promise<RunEvaluationResult> {
  const reason = input.userReason.trim();
  const content = input.opportunityContent.trim();
  if (!reason) {
    throw new EvaluationSchemaError('An explicit user reason is required before evaluation.');
  }
  if (!content) {
    throw new EvaluationSchemaError('Opportunity content is required. Paste the posting text if the URL could not be fetched.');
  }

  const memories = (input.confirmedMemories || []).filter((item) => item.trim());
  const recalled = input.recalledContext || [];
  const userPrompt = buildEvaluationUserPrompt({
    profileSummary: buildProfileSummary(input.userProfile),
    confirmedMemories: memories.length ? memories.map((item) => `- ${item}`).join('\n') : 'not stated',
    recalledContext: formatRecalledContext(recalled),
    userReason: reason,
    opportunityContent: content.slice(0, 24_000),
    sourceUrl: input.sourceUrl,
  });

  const evaluation = await completeAndParse(userPrompt, new Date().toISOString());
  return {
    evaluation,
    contentHash: hashContent(content),
    retrievedContent: content,
  };
}
