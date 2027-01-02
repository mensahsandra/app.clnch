/**
 * Free-provider routing + opportunity extraction verification.
 * Uses mocked fetch / providers. No live keys.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  completeJsonWithFallback,
  resolveTaskRoute,
  setLlmProvidersForTesting,
  setOpenAiCompatFetchForTesting,
} from './llm/index.ts';
import { createGroqProvider, createOpenRouterProvider, createBlockRunProvider, isFreeOpenRouterModel } from './llm/openai-compat.ts';
import { parseOpportunityExtraction, ExtractionSchemaError } from './extraction/schema.ts';
import { runOpportunityExtraction } from './extraction/run.ts';
import {
  buildSuggestedTrackerRecord,
  confirmSuggestedSave,
  findDuplicateOpportunity,
} from './extraction/suggest.ts';
import { redditJsonUrl, textFromRedditJson } from './extraction/urls.ts';
import { handleConfirmExtractedOpportunity } from './extraction/http.ts';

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

function jsonResponse(model: string, content: string | null, status = 200): Response {
  return new Response(
    JSON.stringify({
      choices: [{ message: { content } }],
      model,
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

async function main() {
  const previous = {
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    OPENROUTER_API_KEY: process.env.OPENROUTER_API_KEY,
    LLM_ALLOW_KEYLESS: process.env.LLM_ALLOW_KEYLESS,
    ROUTE_EXTRACTION: process.env.ROUTE_EXTRACTION,
    ROUTE_EVALUATION: process.env.ROUTE_EVALUATION,
    OPENROUTER_ALLOW_PAID: process.env.OPENROUTER_ALLOW_PAID,
  };

  delete process.env.ROUTE_EVALUATION;
  delete process.env.ROUTE_EXTRACTION;
  delete process.env.LLM_ALLOW_KEYLESS;
  process.env.LLM_PROVIDER = 'xai';
  process.env.LLM_FALLBACK = 'gemini';

  const evaluationRoute = resolveTaskRoute('evaluation');
  assert(evaluationRoute[0]?.provider === 'xai', 'evaluation still starts with Grok');
  assert(evaluationRoute.some((hop) => hop.provider === 'groq'), 'evaluation fallback chain includes Groq');
  assert(evaluationRoute.some((hop) => hop.provider === 'openrouter'), 'evaluation fallback chain includes OpenRouter');
  assert(!evaluationRoute.some((hop) => hop.provider === 'blockrun'), 'evaluation default chain excludes BlockRun');

  const extractionRoute = resolveTaskRoute('extraction');
  assert(extractionRoute.map((hop) => hop.provider).join('>') === 'groq>gemini>openrouter', 'ROUTE_EXTRACTION defaults to groq, gemini, openrouter');

  assert(isFreeOpenRouterModel('google/gemma-4-31b-it:free'), 'free OpenRouter models are recognised');
  assert(!isFreeOpenRouterModel('google/gemma-4-31b-it'), 'paid OpenRouter models are not treated as free');

  const blockrun = createBlockRunProvider();
  assert(blockrun.isConfigured() === false, 'BlockRun stays off unless LLM_ALLOW_KEYLESS is enabled');
  process.env.LLM_ALLOW_KEYLESS = 'true';
  assert(createBlockRunProvider().isConfigured() === true, 'BlockRun can be enabled explicitly');
  delete process.env.LLM_ALLOW_KEYLESS;

  const calls: string[] = [];
  process.env.GROQ_API_KEY = 'fake-groq';
  process.env.GEMINI_API_KEY = 'fake-gemini';
  process.env.OPENROUTER_API_KEY = 'fake-openrouter';
  setOpenAiCompatFetchForTesting(async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('groq.com')) return jsonResponse('openai/gpt-oss-120b', null);
    if (url.includes('openrouter.ai')) {
      return jsonResponse('google/gemma-4-31b-it:free', JSON.stringify({ title: 'Example Grant', deadline: null }));
    }
    return jsonResponse('unknown', '{"ok":true}');
  });

  const groq = createGroqProvider();
  let groqEmpty = false;
  try {
    await groq.completeJson({ system: 's', user: 'u', schemaName: 't', schema: {} });
  } catch {
    groqEmpty = true;
  }
  assert(groqEmpty, 'empty Groq output is treated as a failure');

  delete process.env.GROQ_API_KEY;
  const skipped = createGroqProvider();
  assert(skipped.isConfigured() === false, 'Groq is skipped when GROQ_API_KEY is missing');

  process.env.OPENROUTER_API_KEY = 'fake-openrouter';
  const openrouter = createOpenRouterProvider();
  let paidBlocked = false;
  try {
    await openrouter.completeJson({
      system: 's',
      user: 'u',
      schemaName: 't',
      schema: {},
      model: 'openai/gpt-4o',
    });
  } catch (err) {
    paidBlocked = err instanceof Error && /not a :free model/.test(err.message);
  }
  assert(paidBlocked, 'OpenRouter refuses paid models by default');

  setLlmProvidersForTesting([
    {
      id: 'groq',
      isConfigured: () => false,
      completeJson: async () => {
        throw new Error('should skip');
      },
    },
    {
      id: 'gemini',
      isConfigured: () => true,
      completeJson: async () => ({
        text: JSON.stringify({
          title: 'Example Energy Innovation Grant',
          organisation: null,
          programme: 'Example Energy Innovation Grant',
          type: 'Grant',
          deadline: '2027-02-15',
          deadline_text: '15 February 2027',
          eligibility: 'founders in Ghana',
          funding: null,
          link: 'https://example.com/energy-grant',
          location: null,
          evidence: {
            title: ['Example Energy Innovation Grant'],
            deadline: ['15 February 2027'],
            eligibility: ['founders in Ghana'],
            link: ['https://example.com/energy-grant'],
          },
        }),
        provider: 'gemini',
        model: 'gemini-3.8-flash',
      }),
    },
  ]);

  const extracted = await runOpportunityExtraction({
    text: 'Applications are open for the Example Energy Innovation Grant. The deadline is 15 February 2027. It is open to founders in Ghana. Apply at https://example.com/energy-grant.',
  });
  assert(extracted.extraction.deadline === '2027-02-15', 'explicit deadlines are kept');
  assert(extracted.extraction.funding === null, 'missing funding stays null');
  assert(extracted.modelProvider === 'gemini', 'extraction records the provider that answered');

  let inventedRejected = false;
  try {
    parseOpportunityExtraction(
      {
        title: 'Grant',
        organisation: null,
        programme: null,
        type: null,
        deadline: '2027-12-01',
        deadline_text: null,
        eligibility: null,
        funding: null,
        link: null,
        location: null,
        evidence: {},
      },
      'A grant with no date in the post.',
    );
  } catch (err) {
    inventedRejected = err instanceof ExtractionSchemaError;
  }
  const invented = parseOpportunityExtraction(
    {
      title: 'Grant',
      organisation: null,
      programme: null,
      type: null,
      deadline: '2027-12-01',
      deadline_text: null,
      eligibility: null,
      funding: null,
      link: null,
      location: null,
      evidence: {},
    },
    'A grant with no date in the post.',
  );
  assert(invented.deadline === null, 'invented dates are dropped when the source does not state them');
  assert(!inventedRejected, 'invented dates become null instead of crashing the parser');

  const suggestion = buildSuggestedTrackerRecord({
    extraction: extracted.extraction,
    capturedText: 'post',
    sourceUrl: 'https://example.com/energy-grant',
  });
  assert(suggestion.status === 'Interested', 'suggested tracker status is Interested');
  assert(suggestion.deadlineVerified === false, 'suggested deadlines stay unverified');

  const noConfirm = confirmSuggestedSave({ confirm: false, reason: 'Review later' });
  assert(noConfirm.ok === false, 'save is refused without confirm');
  const noReason = confirmSuggestedSave({ confirm: true, reason: '  ' });
  assert(noReason.ok === false, 'save is refused without an explicit reason');

  const duplicate = findDuplicateOpportunity(
    [{ id: 'opp-1', title: 'Example Energy Innovation Grant', organization: 'not stated', link: 'https://example.com/energy-grant/' }],
    suggestion,
  );
  assert(duplicate?.id === 'opp-1', 'dedupe matches an existing opportunity URL');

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
  await handleConfirmExtractedOpportunity(
    { body: { confirm: false, reason: 'x', suggestion } } as never,
    fakeRes as never,
    { userId: 'user-1' },
  );
  assert(fakeRes.statusCode === 400, 'confirm API rejects unconfirmed saves');

  assert(
    redditJsonUrl('https://www.reddit.com/r/jobs/comments/abc/example/') ===
      'https://old.reddit.com/r/jobs/comments/abc/example.json',
    'Reddit posts are rewritten to old.reddit JSON',
  );
  assert(
    Boolean(textFromRedditJson(JSON.stringify([{ data: { children: [{ data: { title: 'Grant', selftext: 'Apply now' } }] } }]))?.includes('Grant')),
    'Reddit JSON text is extracted',
  );

  setLlmProvidersForTesting(undefined);
  setOpenAiCompatFetchForTesting(undefined);

  const { app } = await import('../server.ts');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const unauth = await fetch(`http://127.0.0.1:${port}/api/opportunities/extract`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: 'A grant post' }),
  });
  assert(unauth.status === 401, 'extract API requires a Bearer token', `status ${unauth.status}`);
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));

  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
