/**
 * Helper router, allowlists, confirm gates, handoffs, RLS, and search scope.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setLlmProvidersForTesting } from './llm/index.ts';
import { deterministicRoute, routeHelper } from './agent/helpers/router.ts';
import { assertToolAllowed, isToolAllowed } from './agent/helpers/allowlists.ts';
import {
  createHandoff,
  listHandoffs,
  resetHelperMemoryForTesting,
  updateHandoffStatus,
  upsertStory,
} from './agent/helpers/memory.ts';
import { executeHelperTurn } from './agent/helpers/orchestrate.ts';
import { ToolRegistry } from './agent/registry.ts';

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

async function main() {
  resetHelperMemoryForTesting();

  assert(deterministicRoute('Prepare interview questions for this role').helper === 'interview', 'deterministic router picks interview');
  assert(deterministicRoute('Am I eligible for this MSc scholarship?').helper === 'scholarships', 'deterministic router picks scholarships');
  assert(deterministicRoute('Does this grant fit my accelerator application?').helper === 'funding', 'deterministic router picks funding');
  assert(deterministicRoute('Find recent backend jobs').helper === 'jobs', 'deterministic router picks jobs');

  setLlmProvidersForTesting([
    {
      id: 'xai',
      isConfigured: () => true,
      completeJson: async () => ({
        text: JSON.stringify({ helper: 'jobs', confidence: 0.91, reason: 'The user asked about a role.' }),
        provider: 'xai',
        model: 'grok-4.7',
      }),
    },
  ]);
  const routed = await routeHelper('Is this backend role a fit?');
  assert(routed.helper === 'jobs', 'LLM router can pick jobs');
  assert(routed.modelProvider === 'xai', 'router records the provider that answered');

  setLlmProvidersForTesting([
    {
      id: 'xai',
      isConfigured: () => true,
      completeJson: async () => ({
        text: JSON.stringify({ helper: 'jobs', confidence: 0.2, reason: 'Unclear.' }),
        provider: 'xai',
        model: 'grok-4.7',
      }),
    },
  ]);
  const low = await routeHelper('hello there friend');
  assert(low.helper === 'ask_user', 'low confidence asks the user which helper');
  setLlmProvidersForTesting(undefined);

  assert(isToolAllowed('jobs', 'assess_fit'), 'jobs may assess fit');
  assert(!isToolAllowed('interview', 'prepare_action'), 'interview cannot prepare unrelated actions');
  let blocked = false;
  try {
    assertToolAllowed('interview', 'suggest_opportunity');
  } catch {
    blocked = true;
  }
  assert(blocked, 'tool allowlists are enforced');

  let storyBlocked = false;
  try {
    await upsertStory('user-1', { title: 'Launch story', confirm: true, user_reason: '' });
  } catch {
    storyBlocked = true;
  }
  assert(storyBlocked, 'stories are not confirmed without a reason');
  const story = await upsertStory('user-1', {
    title: 'Launch story',
    situation: 'A deadline moved',
    confirm: true,
    user_reason: 'Use this in interviews',
  });
  assert(story.confirmed === true, 'confirmed stories store the user reason');

  const handoff = await createHandoff({
    userId: 'user-1',
    fromHelper: 'jobs',
    toHelper: 'interview',
    payload: { inquiry: 'Prep interview' },
    reason: 'Role found',
  });
  assert(handoff.status === 'queued', 'new handoffs start queued');
  const working = await updateHandoffStatus('user-1', handoff.id, 'working');
  assert(working?.status === 'working', 'handoff can move to working');
  const done = await updateHandoffStatus('user-1', handoff.id, 'done', { ok: true });
  assert(done?.status === 'done', 'handoff can finish as done');
  const otherUser = await listHandoffs('user-2');
  assert(otherUser.length === 0, 'handoffs stay scoped to the owner in the memory adapter');

  setLlmProvidersForTesting([
    {
      id: 'groq',
      isConfigured: () => true,
      completeJson: async () => ({
        text: JSON.stringify({
          helper: 'jobs',
          confidence: 0.9,
          reason: 'The user asked about jobs.',
          title: 'Backend role',
          organisation: 'Example',
          programme: 'Backend role',
          type: 'job',
          deadline: null,
          deadline_text: null,
          eligibility: null,
          funding: null,
          link: null,
          location: null,
          evidence: {},
        }),
        provider: 'groq',
        model: 'openai/gpt-oss-120b',
      }),
    },
  ]);
  const registry = new ToolRegistry();
  const turn = await executeHelperTurn({
    inquiry: 'Find recent backend jobs',
    userId: 'user-1',
    sessionId: 'sess-1',
    registry,
    context: {
      sessionId: 'sess-1',
      userId: 'user-1',
      conversationHistory: [],
      currentStage: 'inquiry',
      metadata: {},
    },
  });
  assert(turn.helper === 'jobs', 'orchestrator runs the jobs helper');
  assert(Boolean(turn.confirmCard), 'jobs helper returns a confirm card instead of saving');
  assert(String(turn.responseMessage || '').includes('Nothing was saved'), 'helper response says nothing was saved');
  setLlmProvidersForTesting(undefined);

  const migration = readFileSync(resolve('supabase/migrations/20270102000000_023_helpers_handoffs_stories.sql'), 'utf8');
  assert(migration.includes('ENABLE ROW LEVEL SECURITY'), 'migration enables RLS');
  assert(migration.includes('auth.uid() = user_id'), 'migration policies are owner-only');
  assert(migration.includes('REVOKE ALL ON public.helper_handoffs FROM PUBLIC, anon'), 'anon is revoked from handoffs');
  assert(migration.includes('search_user_history'), 'migration adds user-scoped history search');
  assert(migration.includes('c.user_id = p_user_id'), 'history search filters captures by user');
  assert(migration.includes('helper_jobs'), 'migration adds background jobs');
  assert(migration.includes('REVOKE ALL ON public.helper_jobs FROM PUBLIC, anon'), 'anon is revoked from jobs');

  const analyticsSrc = readFileSync(resolve('src/services/analytics.ts'), 'utf8');
  const posthogAiSrc = readFileSync(resolve('server/posthog-ai.ts'), 'utf8');
  assert(analyticsSrc.includes('autocapture: false'), 'browser PostHog autocapture stays off so chat text is not collected');
  assert(!posthogAiSrc.includes('$ai_input:') && !posthogAiSrc.includes('$ai_output_choices'), 'server AI capture omits prompt and completion text');

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
