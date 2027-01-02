/**
 * Simulated before/after timings for chat and link ingestion.
 * Delays are scripted. This does not call live providers.
 */
import { StepTimer } from './perf/timing.ts';
import { selectRelevantMemories } from './perf/budget.ts';
import { resolveTaskRoute } from './llm/routing.ts';
import { resetLinkCacheForTesting, readLinkCache, writeLinkCache } from './perf/link-cache.ts';
import { enqueueHelperJob, getHelperJob, processHelperJob, resetHelperJobsForTesting } from './perf/jobs.ts';
import { setLlmProvidersForTesting } from './llm/index.ts';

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  const before = new StepTimer();
  await before.time('auth_profile', () => sleep(120));
  await before.time('auth_voice', () => sleep(120));
  await before.time('gemini_full_reply', () => sleep(80));
  const beforeSnap = before.snapshot();

  const after = new StepTimer();
  await after.time('auth_parallel', () => Promise.all([sleep(120), sleep(120)]).then(() => undefined));
  after.mark('ack', 5);
  await after.time('first_token', () => sleep(20));
  const afterSnap = after.snapshot();

  console.log('SIMULATED before', before.headerValue());
  console.log('SIMULATED after', after.headerValue());
  assert(afterSnap.totalMs < beforeSnap.totalMs, 'parallel auth plus early ack is faster than the sequential baseline');

  const memories = Array.from({ length: 40 }, (_, index) => ({
    title: index === 3 ? 'Backend role notes' : `Memory ${index}`,
    content: index === 3 ? 'Saved a backend job and the reason was interview practice.' : `Unrelated note ${index} `.repeat(20),
  }));
  const selected = selectRelevantMemories('backend job interview', memories);
  assert(selected.length <= 8, 'memory budget keeps at most 8 snippets');
  assert(selected[0]?.title === 'Backend role notes', 'relevant memory is ranked first');

  delete process.env.ROUTE_ROUTING;
  assert(resolveTaskRoute('routing')[0]?.provider === 'groq', 'routing defaults to Groq');
  assert(resolveTaskRoute('extraction')[0]?.provider === 'groq', 'extraction defaults to Groq');
  assert(resolveTaskRoute('evaluation')[0]?.provider === 'xai', 'evaluation still defaults to Grok');

  resetLinkCacheForTesting();
  await writeLinkCache({
    userId: 'user-1',
    url: 'https://www.example.com/jobs/1/',
    title: 'Role',
    markdown: 'Cached role text',
  });
  const cached = await readLinkCache('user-1', 'https://example.com/jobs/1');
  assert(cached?.markdown === 'Cached role text', 'normalised URL cache returns the stored page');
  const otherUser = await readLinkCache('user-2', 'https://example.com/jobs/1');
  assert(otherUser === null, 'link cache is user-scoped');

  resetHelperJobsForTesting();
  const job = await enqueueHelperJob({
    userId: 'user-1',
    kind: 'noop',
    payload: {},
  });
  assert(job.status === 'queued', 'background jobs start queued');
  const processed = await processHelperJob('user-1', job.id);
  assert(processed?.status === 'done', 'follow-up processing finishes a queued job');
  const hidden = await getHelperJob('user-2', job.id);
  assert(hidden === null, 'jobs stay scoped to the owner in the memory adapter');

  setLlmProvidersForTesting([
    {
      id: 'groq',
      isConfigured: () => true,
      completeJson: async () => {
        throw new Error('groq request failed with HTTP 429');
      },
    },
    {
      id: 'gemini',
      isConfigured: () => true,
      completeJson: async () => ({
        text: '{"ok":true}',
        provider: 'gemini',
        model: 'gemini-3.1-flash-lite',
      }),
    },
  ]);
  const { completeJsonWithFallback } = await import('./llm/index.ts');
  const started = Date.now();
  const completion = await completeJsonWithFallback(
    { system: 's', user: 'u', schemaName: 't', schema: { type: 'object' } },
    { task: 'routing' },
  );
  assert(completion.provider === 'gemini', '429 falls through to the next provider');
  assert(Date.now() - started < 500, '429 fallback does not wait on Retry-After');
  setLlmProvidersForTesting(undefined);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
