/**
 * Honest Clyde core verification:
 * - confirmed memories are injected into the assistant prompt
 * - Saved Memories toggle can exclude them
 * - unknown location/eligibility are not defaulted to Global
 * - prepare_action generates a draft before the approval gate
 */
import { buildAssistantSystemPrompt } from './context-builder.ts';
import { extractOpportunityFromContent } from './ai-service.ts';
import { ClnchAgent } from './agent/agent.ts';
import { ToolRegistry } from './agent/registry.ts';
import { registerAllClnchTools } from './agent/tools/index.ts';
import { formatConfirmedMemoriesForPrompt } from './workspace/user-memory.ts';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string, detail?: string) {
  if (condition) {
    passed += 1;
    console.log(`  ✓ PASS: ${label}`);
  } else {
    failed += 1;
    console.error(`  ✗ FAIL: ${label}${detail ? ` -> ${detail}` : ''}`);
  }
}

async function run() {
  console.log('=== Honest Clyde core verification ===');

  const promptWithMemory = buildAssistantSystemPrompt({
    opportunity: { title: 'Storage grant' },
    includeMemoryContext: true,
    confirmedMemories: [
      {
        title: 'Final-year project',
        content: 'Working on a campus battery storage prototype.',
        sourceName: 'User note',
      },
    ],
    activeCapture: {
      title: 'Grid storage briefing',
      sourceUrl: 'https://example.org/brief',
      why: 'Check if this fits my final-year storage project.',
    },
  });

  assert(promptWithMemory.includes('CONFIRMED USER MEMORIES'), 'Prompt includes confirmed memories section');
  assert(promptWithMemory.includes('campus battery storage prototype'), 'Prompt injects the confirmed memory fact');
  assert(promptWithMemory.includes('Check if this fits my final-year storage project.'), 'Prompt keeps the capture why');
  assert(promptWithMemory.includes('https://example.org/brief'), 'Prompt cites the capture source URL');

  const promptWithoutMemory = buildAssistantSystemPrompt({
    opportunity: { title: 'Storage grant' },
    includeMemoryContext: false,
    confirmedMemories: [
      {
        title: 'Final-year project',
        content: 'Working on a campus battery storage prototype.',
      },
    ],
  });
  assert(!promptWithoutMemory.includes('campus battery storage prototype'), 'Saved Memories toggle excludes memory facts');
  assert(!promptWithoutMemory.includes('CONFIRMED USER MEMORIES'), 'Saved Memories toggle omits the memories section');

  const formatted = formatConfirmedMemoriesForPrompt([
    {
      id: 'mem-live',
      title: 'Confirmed city',
      content: 'Lives in Accra.',
      confirmed: true,
    },
  ]);
  assert(formatted.includes('Lives in Accra.'), 'Memory formatter keeps confirmed facts');

  const extracted = await extractOpportunityFromContent(
    'https://example.org/plain-page',
    '# Community workshop\n\nA free evening workshop about note taking. No location or eligibility is stated.',
    { title: 'Community workshop', description: 'Note taking workshop' }
  );
  assert(!extracted.location || extracted.location !== 'Global', 'Unknown location is not defaulted to Global', `location=${extracted.location}`);
  assert(
    !extracted.eligibility_regions || extracted.eligibility_regions.length === 0,
    'Unknown eligibility is not defaulted to Global',
    `eligibility=${JSON.stringify(extracted.eligibility_regions)}`
  );

  const registry = new ToolRegistry();
  registerAllClnchTools(registry);
  const agent = new ClnchAgent({ registry });
  const draftResult = await agent.execute({
    inquiry: 'Please draft my application statement for this opportunity',
    userId: 'usr_honest_clyde',
    opportunityContext: {
      title: 'Thiel Fellowship 2026',
      org: 'Thiel Foundation',
      category: 'fellowship',
    },
  });

  assert(draftResult.status === 'WAITING_FOR_APPROVAL', 'Drafting pauses for human approval');
  assert(Boolean(draftResult.pendingApproval), 'Approval payload is returned');
  const draftBlob = `${draftResult.responseMessage || ''} ${draftResult.pendingApproval?.description || ''} ${JSON.stringify(draftResult.pendingApproval?.targetPayload || {})}`;
  assert(
    Boolean(draftResult.artifacts?.some((artifact) => artifact.category === 'drafts' && (artifact.content || '').length > 20)),
    'A real draft artifact is produced before approval'
  );
  assert(draftBlob.length > 40, 'Approval modal receives the generated draft text', draftBlob.slice(0, 80));
  assert(
    !/Approve execution of prepare_action/.test(draftResult.pendingApproval?.title || ''),
    'Approval title is the prepared draft, not a raw tool name'
  );

  const failedUrl = await agent.execute({
    inquiry: 'https://this-domain-should-not-resolve-clnch-test.invalid/page',
    userId: 'usr_honest_clyde',
  });
  assert(
    failedUrl.status === 'COMPLETED' || failedUrl.status === 'FAILED',
    'Failed URL retrieval still completes honestly'
  );
  assert(
    /could not retrieve the live page/i.test(failedUrl.responseMessage || failedUrl.error || ''),
    'Failed retrieval says so instead of guessing from the URL'
  );
  assert(
    !/portfolio showcase|these initial observations come only from the URL/i.test(failedUrl.responseMessage || ''),
    'Failed retrieval does not invent page facts from URL shape'
  );

  console.log(`\nHonest Clyde summary: ${passed} passed, ${failed} failed`);
  if (failed > 0) {
    throw new Error(`Honest Clyde verification failed with ${failed} failure(s).`);
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
