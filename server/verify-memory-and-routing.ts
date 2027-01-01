/**
 * Mem0 + routing verification:
 * memory off by default, confirm-gated writes, labelled search hits,
 * delete/purge sync, route order, and provider fallback.
 */
import {
  completeJsonWithFallback,
  parseRouteChain,
  resolveTaskRoute,
  setLlmProvidersForTesting,
  type LlmProvider,
} from './llm/index.ts';
import { xaiChatCompletionsUrl, getGatewayConfig } from './llm/gateway.ts';
import {
  InMemoryMemoryLayer,
  forgetSupabaseRecord,
  getMemoryLayer,
  recallConfirmedContext,
  rememberConfirmedAction,
  resolveMemoryLayerId,
  setMemoryLayerForTesting,
  setUserMemorySettingsForTesting,
} from './memory/index.ts';
import { handleConfirmMemory, handlePurgeMemory } from './memory/http.ts';
import { runOpportunityEvaluation } from './evaluation/run.ts';
import { buildEvaluationUserPrompt } from './evaluation/prompt.ts';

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

function fakeRes() {
  return {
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
}

async function main() {
  const previousLayer = process.env.MEMORY_LAYER;
  delete process.env.MEMORY_LAYER;
  setMemoryLayerForTesting(undefined);
  setUserMemorySettingsForTesting(undefined);

  assert(resolveMemoryLayerId() === 'off', 'memory layer is off by default');
  assert(getMemoryLayer().id === 'off', 'default implementation is the noop layer');

  const skippedOff = await rememberConfirmedAction({
    confirmed: true,
    userId: 'user-1',
    content: 'Saved a climate fellowship posting',
    reason: 'Review later',
    source: 'clipboard',
    supabaseTable: 'items',
    supabaseId: 'item-1',
  });
  assert(skippedOff.written === false && skippedOff.skippedReason === 'layer_off', 'confirmed writes stay off while MEMORY_LAYER is off');

  const store = new InMemoryMemoryLayer();
  setMemoryLayerForTesting(store);
  setUserMemorySettingsForTesting({ 'user-1': true, 'user-2': false });

  const unconfirmed = await rememberConfirmedAction({
    confirmed: false,
    userId: 'user-1',
    content: 'Should not be stored',
    reason: 'Nope',
    source: 'clipboard',
    supabaseTable: 'items',
    supabaseId: 'item-x',
  });
  assert(unconfirmed.written === false && unconfirmed.skippedReason === 'unconfirmed', 'Mem0 add is skipped without confirmation');
  assert(store.snapshot().length === 0, 'unconfirmed content is not stored');

  const disabledUser = await rememberConfirmedAction({
    confirmed: true,
    userId: 'user-2',
    content: 'User has not opted in',
    reason: 'Review later',
    source: 'clipboard',
    supabaseTable: 'items',
    supabaseId: 'item-2',
  });
  assert(disabledUser.written === false && disabledUser.skippedReason === 'user_disabled', 'opt-in is required even when the layer is on');

  const written = await rememberConfirmedAction({
    confirmed: true,
    userId: 'user-1',
    content: 'Backend engineer role requiring TypeScript',
    reason: 'Check if I should apply',
    source: 'https://example.com/jobs/1',
    supabaseTable: 'items',
    supabaseId: 'item-42',
  });
  assert(written.written === true && written.memoryIds.length === 1, 'confirmed save writes one memory');

  const hits = await recallConfirmedContext('user-1', 'TypeScript');
  assert(hits.length === 1, 'search returns the confirmed memory');
  assert(hits[0].supabaseId === 'item-42', 'search results keep the backing Supabase id');
  assert(hits[0].supabaseTable === 'items', 'search results keep the backing Supabase table');
  assert(hits[0].label.includes('items:item-42'), 'search results are labelled with the source id');

  const prompt = buildEvaluationUserPrompt({
    profileSummary: 'Skills: TypeScript',
    confirmedMemories: 'not stated',
    recalledContext: `- [items:item-42] ${hits[0].text}`,
    userReason: 'Check if I should apply',
    opportunityContent: 'Backend engineer. Requires TypeScript.',
  });
  assert(prompt.includes('RECALLED CONTEXT'), 'evaluation prompt labels recalled context');
  assert(prompt.includes('items:item-42'), 'evaluation prompt includes the backing Supabase id');

  setLlmProvidersForTesting([
    {
      id: 'xai',
      isConfigured: () => true,
      completeJson: async (request) => {
        assert(request.user.includes('items:item-42'), 'evaluation model call receives labelled recalled context');
        return {
          text: JSON.stringify({
            summary: 'Partial fit based on stated TypeScript experience.',
            dimensions: {
              skills: { score: 70, confidence: 0.7, evidence: ['Requires TypeScript'], not_stated: false, notes: '' },
              experience: { score: 60, confidence: 0.7, evidence: ['Backend engineer'], not_stated: false, notes: '' },
              eligibility: { score: 50, confidence: 0.6, evidence: ['not stated'], not_stated: false, notes: '' },
              mission: { score: 40, confidence: 0.5, evidence: ['Backend engineer'], not_stated: false, notes: '' },
              goal_alignment: { score: 80, confidence: 0.7, evidence: ['Check if I should apply'], not_stated: false, notes: '' },
              compensation: { score: null, confidence: 0.4, evidence: [], not_stated: true, notes: 'not stated' },
            },
            strengths: [{ claim: 'Has TypeScript experience', evidence: ['Skills: TypeScript'] }],
            gaps: [{ claim: 'Eligibility is not stated', evidence: ['not stated'] }],
            unknowns: ['Salary is not stated'],
            red_flags: [],
            next_steps: ['Confirm eligibility before applying'],
          }),
          provider: 'xai',
          model: 'grok-4.7',
        };
      },
    },
  ]);
  const evaluated = await runOpportunityEvaluation({
    userReason: 'Check if I should apply',
    opportunityContent: 'Backend engineer. Requires TypeScript.',
    recalledContext: hits,
  });
  assert(evaluated.evaluation.metadata.model_provider === 'xai', 'evaluation still records the model that answered');
  setLlmProvidersForTesting(undefined);

  const deleted = await forgetSupabaseRecord('user-1', 'items', 'item-42');
  assert(deleted === 1, 'deleting a Supabase item deletes its Mem0 memories');
  assert((await recallConfirmedContext('user-1', 'TypeScript')).length === 0, 'deleted memories are no longer recalled');

  await rememberConfirmedAction({
    confirmed: true,
    userId: 'user-1',
    content: 'Second confirmed note',
    reason: 'Keep for later',
    source: 'manual',
    supabaseTable: 'items',
    supabaseId: 'item-99',
  });
  const purged = await store.purgeUser('user-1');
  assert(purged === 1, 'purge removes every memory for that user');

  const confirmRes = fakeRes();
  await handleConfirmMemory(
    { body: { confirmed: false, content: 'x', reason: 'y', source: 'z', supabaseTable: 'items', supabaseId: '1' } } as never,
    confirmRes as never,
    'user-1',
  );
  assert(confirmRes.statusCode === 400, 'confirm API rejects unconfirmed writes');

  const purgeRes = fakeRes();
  await handlePurgeMemory({ body: { confirm: false } } as never, purgeRes as never, 'user-1');
  assert(purgeRes.statusCode === 400, 'purge API requires explicit confirm');

  const hops = parseRouteChain('xai:grok-4.7,gemini:gemini-3.8-flash,workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast');
  assert(hops.map((hop) => hop.provider).join('>') === 'xai>gemini>workers-ai', 'route parser keeps provider order');
  assert(hops[0].model === 'grok-4.7', 'route parser keeps the requested model');

  const previousEval = process.env.ROUTE_EVALUATION;
  process.env.ROUTE_EVALUATION = 'gemini:gemini-3.8-flash,xai:grok-4.7';
  assert(resolveTaskRoute('evaluation')[0].provider === 'gemini', 'ROUTE_EVALUATION can swap the primary model');
  if (previousEval === undefined) delete process.env.ROUTE_EVALUATION;
  else process.env.ROUTE_EVALUATION = previousEval;

  const previousDefault = process.env.LLM_PROVIDER;
  delete process.env.ROUTE_EVALUATION;
  delete process.env.ROUTE_DEFAULT;
  process.env.LLM_PROVIDER = 'xai';
  process.env.LLM_FALLBACK = 'gemini';
  assert(resolveTaskRoute('evaluation')[0].provider === 'xai', 'evaluation defaults to Grok when no route is set');
  if (previousDefault === undefined) delete process.env.LLM_PROVIDER;
  else process.env.LLM_PROVIDER = previousDefault;

  const failing: LlmProvider = {
    id: 'xai',
    isConfigured: () => true,
    completeJson: async () => {
      throw new Error('primary down');
    },
  };
  const fallback: LlmProvider = {
    id: 'workers-ai',
    isConfigured: () => true,
    completeJson: async () => ({
      text: '{"ok":true}',
      provider: 'workers-ai',
      model: '@cf/meta/llama-3.3-70b-instruct-fp8-fast',
    }),
  };
  setLlmProvidersForTesting([failing, fallback]);
  const completion = await completeJsonWithFallback({
    system: 's',
    user: 'u',
    schemaName: 'test',
    schema: {},
  });
  assert(completion.provider === 'workers-ai', 'fallback provider is used when the primary fails');
  setLlmProvidersForTesting(undefined);

  const previousGateway = process.env.CF_AI_GATEWAY_ENABLED;
  delete process.env.CF_AI_GATEWAY_ENABLED;
  assert(getGatewayConfig().enabled === false, 'AI Gateway stays off by default');
  assert(xaiChatCompletionsUrl() === 'https://api.x.ai/v1/chat/completions', 'xAI stays on the direct endpoint when the gateway is off');
  process.env.CF_AI_GATEWAY_ENABLED = 'true';
  process.env.CF_ACCOUNT_ID = 'acct';
  process.env.CF_AI_GATEWAY_ID = 'clnch';
  assert(
    xaiChatCompletionsUrl() === 'https://gateway.ai.cloudflare.com/v1/acct/clnch/grok/v1/chat/completions',
    'enabled gateway rewrites xAI through the Grok provider path',
  );
  assert(getGatewayConfig().collectLog === false, 'gateway prompt logging defaults off');
  if (previousGateway === undefined) delete process.env.CF_AI_GATEWAY_ENABLED;
  else process.env.CF_AI_GATEWAY_ENABLED = previousGateway;
  delete process.env.CF_ACCOUNT_ID;
  delete process.env.CF_AI_GATEWAY_ID;

  setMemoryLayerForTesting(undefined);
  setUserMemorySettingsForTesting(undefined);
  if (previousLayer === undefined) delete process.env.MEMORY_LAYER;
  else process.env.MEMORY_LAYER = previousLayer;

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
