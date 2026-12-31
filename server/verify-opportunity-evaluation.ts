/**
 * Opportunity evaluation verification:
 * schema/prompt, provider fallback with mocks, API auth, no-save-without-accept.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { EVALUATION_SYSTEM_PROMPT, PROMPT_VERSION, buildEvaluationUserPrompt } from './evaluation/prompt.ts';
import {
  EvaluationSchemaError,
  computeOverallScore,
  parseOpportunityEvaluation,
  type DimensionKey,
  type DimensionScore,
} from './evaluation/schema.ts';
import { extractJsonObject } from './llm/json.ts';
import {
  completeJsonWithFallback,
  setLlmProvidersForTesting,
  type LlmProvider,
} from './llm/index.ts';
import { runOpportunityEvaluation } from './evaluation/run.ts';
import { handleSaveOpportunityEvaluation } from './evaluation/http.ts';

process.env.CLNCH_NO_LISTEN = 'true';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string, detail?: string): void {
  if (condition) {
    console.log(`[PASS] ${label}`);
    passed += 1;
  } else {
    console.error(`[FAIL] ${label}${detail ? ` — ${detail}` : ''}`);
    failed += 1;
  }
}

function dim(score: number | null, evidence: string[], notStated = false): DimensionScore {
  return {
    score,
    confidence: 0.7,
    evidence,
    not_stated: notStated,
    notes: notStated ? 'not stated' : '',
  };
}

function validRaw() {
  return {
    summary: 'Partial fit based on stated backend experience.',
    dimensions: {
      skills: dim(70, ['Requires TypeScript']),
      experience: dim(60, ['3 years backend']),
      eligibility: dim(50, ['Must be authorized to work in Canada']),
      mission: dim(40, ['We build climate software']),
      goal_alignment: dim(80, ['Saved this opportunity to review later']),
      compensation: dim(null, [], true),
    },
    strengths: [{ claim: 'Has TypeScript experience', evidence: ['Skills: TypeScript'] }],
    gaps: [{ claim: 'Canada work authorization is not stated', evidence: ['Must be authorized to work in Canada'] }],
    unknowns: ['Salary is not stated'],
    red_flags: [],
    next_steps: ['Confirm work authorization before applying'],
  };
}

async function main() {
  assert(PROMPT_VERSION === 'opportunity-eval-v1', 'prompt version is pinned');
  assert(EVALUATION_SYSTEM_PROMPT.includes('never invent facts'), 'prompt forbids invented facts');
  assert(EVALUATION_SYSTEM_PROMPT.includes('not stated'), 'prompt keeps unknowns as not stated');

  const userPrompt = buildEvaluationUserPrompt({
    profileSummary: 'Skills: TypeScript',
    confirmedMemories: 'not stated',
    userReason: 'Check if I should apply',
    opportunityContent: 'Backend engineer. Requires TypeScript.',
    sourceUrl: 'https://example.com/jobs/1',
  });
  assert(userPrompt.includes('Check if I should apply'), 'user prompt includes the explicit reason');
  assert(userPrompt.includes('https://example.com/jobs/1'), 'user prompt includes the source URL');

  const parsed = parseOpportunityEvaluation(validRaw(), {
    prompt_version: PROMPT_VERSION,
    model_provider: 'xai',
    model_name: 'grok-4.7',
    evaluated_at: '2026-12-31T00:00:00.000Z',
  });
  assert(parsed.overall_score === computeOverallScore(parsed.dimensions), 'overall score is recomputed from dimensions');
  assert(parsed.dimensions.compensation.not_stated, 'unstated compensation stays not stated');
  assert(parsed.label.length > 0, 'label is assigned from the overall score');

  let rejected = false;
  try {
    parseOpportunityEvaluation(
      {
        ...validRaw(),
        strengths: [{ claim: 'Invented skill', evidence: [] }],
      },
      parsed.metadata,
    );
  } catch (err) {
    rejected = err instanceof EvaluationSchemaError;
  }
  assert(rejected, 'strengths without evidence are rejected');

  const repaired = extractJsonObject('```json\n{"ok":true}\n```');
  assert(Boolean(repaired && typeof repaired === 'object' && (repaired as { ok: boolean }).ok), 'JSON repair extracts fenced objects');

  const failing: LlmProvider = {
    id: 'xai',
    isConfigured: () => true,
    completeJson: async () => {
      throw new Error('primary down');
    },
  };
  const fallback: LlmProvider = {
    id: 'gemini',
    isConfigured: () => true,
    completeJson: async () => ({
      text: JSON.stringify(validRaw()),
      provider: 'gemini',
      model: 'gemini-3.8-flash',
    }),
  };
  setLlmProvidersForTesting([failing, fallback]);
  const completion = await completeJsonWithFallback({
    system: 's',
    user: 'u',
    schemaName: 'opportunity_evaluation',
    schema: {},
  });
  assert(completion.provider === 'gemini', 'fallback provider is used when the primary fails');

  const evaluated = await runOpportunityEvaluation({
    userReason: 'Check if I should apply',
    opportunityContent: 'Backend engineer. Requires TypeScript. Must be authorized to work in Canada.',
    sourceUrl: 'https://example.com/jobs/1',
    userProfile: { skills: ['TypeScript'] },
  });
  assert(evaluated.evaluation.metadata.model_provider === 'gemini', 'evaluation records the model that actually ran');
  assert(evaluated.evaluation.overall_score > 0, 'mocked evaluation returns a score');

  let missingReason = false;
  try {
    await runOpportunityEvaluation({
      userReason: '  ',
      opportunityContent: 'A job posting',
    });
  } catch (err) {
    missingReason = err instanceof EvaluationSchemaError;
  }
  assert(missingReason, 'evaluation refuses to run without an explicit reason');

  setLlmProvidersForTesting([
    {
      id: 'xai',
      isConfigured: () => true,
      completeJson: async () => ({ text: 'not-json', provider: 'xai', model: 'grok-4.7' }),
    },
  ]);
  let invalidFailed = false;
  try {
    await runOpportunityEvaluation({
      userReason: 'Check fit',
      opportunityContent: 'A job posting with enough text',
    });
  } catch {
    invalidFailed = true;
  }
  assert(invalidFailed, 'invalid model JSON fails instead of fabricating an evaluation');
  setLlmProvidersForTesting(undefined);

  const { app } = await import('../server.ts');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  const unauth = await fetch(`http://127.0.0.1:${port}/api/opportunities/evaluate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'Check fit', content: 'Job posting' }),
  });
  assert(unauth.status === 401, 'evaluate API requires a Bearer token', `status ${unauth.status}`);

  const saveUnauth = await fetch(`http://127.0.0.1:${port}/api/opportunities/evaluations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ accept: true, reason: 'x', content: 'y', evaluation: parsed }),
  });
  assert(saveUnauth.status === 401, 'save API requires a Bearer token', `status ${saveUnauth.status}`);

  const fakeRes = {
    statusCode: 200,
    body: null as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  await handleSaveOpportunityEvaluation(
    { body: { accept: false, reason: 'x', content: 'y', evaluation: parsed } } as never,
    fakeRes as never,
    { userId: 'user-1' },
  );
  assert(fakeRes.statusCode === 400, 'save without accept is rejected');
  assert(
    Boolean(fakeRes.body && typeof fakeRes.body === 'object' && (fakeRes.body as { saved?: boolean }).saved === false),
    'rejected save does not persist',
  );

  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
