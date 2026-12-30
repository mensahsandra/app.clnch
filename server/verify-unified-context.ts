import assert from 'node:assert/strict';

// Polyfill browser window.localStorage for Node execution before importing client service modules
const memoryStorage = new Map<string, string>();
const localStorageMock = {
  getItem(key: string): string | null {
    return memoryStorage.has(key) ? memoryStorage.get(key)! : null;
  },
  setItem(key: string, value: string): void {
    memoryStorage.set(key, String(value));
  },
  removeItem(key: string): void {
    memoryStorage.delete(key);
  },
  clear(): void {
    memoryStorage.clear();
  },
};
(globalThis as unknown as { window: unknown; localStorage: unknown }).window = {
  localStorage: localStorageMock,
};
(globalThis as unknown as { localStorage: unknown }).localStorage = localStorageMock;

async function runVerification() {
  const unified = await import('../src/services/unifiedContextService.ts');
  const workspace = await import('../src/services/threadWorkspaceService.ts');
  const contextBuilder = await import('./context-builder.ts');

  const USER_A = 'user-alpha-001';
  const USER_B = 'user-beta-999';
  memoryStorage.clear();

  // 1. Save Capture without connecting to a Thread
  const standaloneCap = unified.createStandaloneCapture(USER_A, {
    captureType: 'link',
    title: 'Transformer Monitoring Whitepaper',
    sourceUrl: 'https://energy.example.org/transformer-monitoring',
    sourceLabel: 'Energy Institute',
    rawContent: 'Acoustic and thermal telemetry across substation transformers improves grid reliability.',
    userReason: 'Check whether substation sensor benchmarks fit GridLens telemetry pipeline.',
    aiInterpretation: 'Summary derived from source: covers real-time transformer anomaly sensing.',
  });

  let graphA = unified.buildUnifiedContextGraph({
    userId: USER_A,
    sessions: [],
    opportunities: [],
    imports: [],
  });
  assert.equal(graphA.captures.length, 1, 'Scenario 1: Capture should exist standalone');
  assert.equal(
    graphA.captures[0].connectedThreadIds.length,
    0,
    'Scenario 1: Standalone Capture must start with 0 connected threads'
  );
  assert.equal(
    graphA.captures[0].userReason,
    'Check whether substation sensor benchmarks fit GridLens telemetry pipeline.',
    'Scenario 1: User reason preserved verbatim'
  );
  console.log('✓ Scenario 1 passed: Save Capture without connecting to a Thread');

  // 2. Create Thread without any Captures
  const threadGrid = unified.createThreadRecord(USER_A, {
    title: 'GridLens Development',
    purpose: 'Design substation telemetry monitoring product architecture.',
    threadType: 'product',
  });
  const threadEnergy = unified.createThreadRecord(USER_A, {
    title: 'Energy Infrastructure Research',
    purpose: 'Investigate transformer reliability and grid sensing papers.',
    threadType: 'research',
  });

  graphA = unified.buildUnifiedContextGraph({
    userId: USER_A,
    sessions: [],
    opportunities: [],
    imports: [],
  });
  assert.equal(graphA.threads.length, 2, 'Scenario 2: Two empty Threads created');
  const gridFromGraph = graphA.threads.find((t) => t.id === threadGrid.id)!;
  assert.equal(
    gridFromGraph.connectedCaptureIds.length,
    0,
    'Scenario 2: Empty Thread has 0 connected captures'
  );
  console.log('✓ Scenario 2 passed: Create Thread without any Captures');

  // 10 (checked before connecting!): Explainable suggestions without auto-linking
  const suggestions = unified.computeThreadSuggestionsForCapture({
    userId: USER_A,
    capture: graphA.captures[0],
    threads: graphA.threads,
    allCaptures: graphA.captures,
  });
  assert.ok(
    suggestions.length >= 1,
    'Scenario 10: Capture should match relevant Threads via explainable topic overlap'
  );
  assert.ok(
    suggestions.some((s) => s.threadId === threadGrid.id || s.threadId === threadEnergy.id),
    'Scenario 10: Suggested Threads reference GridLens or Energy Infrastructure'
  );
  assert.ok(
    suggestions.every((s) => s.reason.length > 0 && s.matchedTerms.length > 0),
    'Scenario 10: Suggestions provide transparent reason and matched terms'
  );
  assert.equal(
    graphA.captures[0].connectedThreadIds.length,
    0,
    'Scenario 10: Suggestions must NEVER auto-connect without user approval'
  );
  console.log('✓ Scenario 10 passed: Explainable suggestions stay approval-gated (no auto-link)');

  // 3. Connect an existing Capture to a Thread
  unified.linkCaptureToThread(USER_A, standaloneCap.id, threadGrid.id, {
    linkReason: 'User accepted suggestion for GridLens',
    linkedBy: 'suggestion_accepted',
  });

  graphA = unified.buildUnifiedContextGraph({
    userId: USER_A,
    sessions: [],
    opportunities: [],
    imports: [],
  });
  assert.deepEqual(
    graphA.captures[0].connectedThreadIds,
    [threadGrid.id],
    'Scenario 3: Capture now links to GridLens Thread'
  );
  assert.deepEqual(
    graphA.threads.find((t) => t.id === threadGrid.id)!.connectedCaptureIds,
    [standaloneCap.id],
    'Scenario 3: Thread now lists the connected Capture'
  );
  console.log('✓ Scenario 3 passed: Connect an existing Capture to a Thread');

  // 4. Connect one Capture to two Threads (M:N without duplication)
  unified.linkCaptureToThread(USER_A, standaloneCap.id, threadEnergy.id, {
    linkReason: 'Also supports Energy Infrastructure Research',
    linkedBy: 'user',
  });

  graphA = unified.buildUnifiedContextGraph({
    userId: USER_A,
    sessions: [],
    opportunities: [],
    imports: [],
  });
  assert.equal(
    graphA.captures.length,
    1,
    'Scenario 4: Connecting to multiple Threads must NOT duplicate the Capture'
  );
  assert.equal(
    graphA.captures[0].connectedThreadIds.length,
    2,
    'Scenario 4: Single Capture references both Threads'
  );
  assert.ok(
    graphA.threads
      .find((t) => t.id === threadEnergy.id)!
      .connectedCaptureIds.includes(standaloneCap.id),
    'Scenario 4: Second Thread references the exact same Capture ID'
  );
  console.log('✓ Scenario 4 passed: Connect 1 Capture to 2 Threads without duplication');

  // 5. Open Capture from within a Thread (same canonical provenance preserved)
  const capIdInsideThread = graphA.threads.find((t) => t.id === threadEnergy.id)!
    .connectedCaptureIds[0];
  const canonicalOpened = graphA.captures.find((c) => c.id === capIdInsideThread)!;
  assert.equal(canonicalOpened.id, standaloneCap.id, 'Scenario 5: Same canonical Capture ID');
  assert.equal(
    canonicalOpened.sourceUrl,
    'https://energy.example.org/transformer-monitoring',
    'Scenario 5: Original URL preserved'
  );
  assert.equal(
    canonicalOpened.aiInterpretation,
    'Summary derived from source: covers real-time transformer anomaly sensing.',
    'Scenario 5: AI interpretation separated cleanly from user reason'
  );
  console.log('✓ Scenario 5 passed: Open Capture from inside Thread resolves same canonical record');

  // 6. Unlink Capture from Thread without deleting the Capture
  unified.unlinkCaptureFromThread(USER_A, standaloneCap.id, threadGrid.id);
  graphA = unified.buildUnifiedContextGraph({
    userId: USER_A,
    sessions: [],
    opportunities: [],
    imports: [],
  });
  assert.equal(graphA.captures.length, 1, 'Scenario 6: Capture intact after unlink');
  assert.deepEqual(
    graphA.captures[0].connectedThreadIds,
    [threadEnergy.id],
    'Scenario 6: Unlinked only the targeted Thread edge'
  );
  assert.equal(
    graphA.threads.find((t) => t.id === threadGrid.id)!.connectedCaptureIds.length,
    0,
    'Scenario 6: Target Thread remains alive with 0 captures'
  );
  console.log('✓ Scenario 6 passed: Unlink Capture from Thread keeps both intact');

  // 7. Delete a Thread without deleting its Captures (both standalone AND session-backed captures)
  const mockSession = {
    id: 'sess-xyz-1',
    user_id: USER_A,
    opportunity_title: 'Substation Acoustic Sensing Call',
    opportunity_org: 'Department of Energy',
    opportunity_link: 'https://energy.gov/call',
    inquiry_query: 'Explore DOE acoustic transformer grant fit',
    current_stage: 'understand' as const,
    status: 'active' as const,
    last_message_preview: 'Discussed eligibility window for grid sensors.',
    last_active_at: new Date().toISOString(),
    created_at: new Date().toISOString(),
  };

  unified.deleteThreadWithoutDeletingCaptures(USER_A, threadEnergy.id);
  unified.deleteThreadWithoutDeletingCaptures(USER_A, 'sess-sess-xyz-1');

  graphA = unified.buildUnifiedContextGraph({
    userId: USER_A,
    sessions: [mockSession],
    opportunities: [],
    imports: [],
  });
  assert.ok(
    !graphA.threads.some((t) => t.id === threadEnergy.id || t.id === 'sess-sess-xyz-1'),
    'Scenario 7: Deleted Threads do not appear in graph'
  );
  assert.ok(
    graphA.captures.some((c) => c.id === standaloneCap.id) &&
      graphA.captures.some((c) => c.id === 'sess-sess-xyz-1'),
    'Scenario 7: All connected Captures (standalone + session-backed) survive Thread deletion'
  );
  console.log('✓ Scenario 7 passed: Delete Thread preserves all Captures intact');

  // 8. Cross-record grounded retrieval & search across Captures, Notes, Decisions, Next Steps & AI prompt
  const wsGrid = workspace.getThreadWorkspaceState(USER_A, threadGrid.id);
  workspace.saveThreadWorkspaceState(USER_A, threadGrid.id, {
    ...wsGrid,
    notes: [
      {
        id: 'n1',
        title: 'Acoustic Sampling Budget',
        body: 'Confirm edge DSP latency target stays below 15ms.',
        updatedAt: new Date().toISOString(),
      },
    ],
    decisions: [
      {
        id: 'd1',
        title: 'Adopt LoRaWAN backhaul for remote substations',
        rationale: 'Lower standby draw vs cellular modems.',
        outcome: 'decided',
        createdAt: new Date().toISOString(),
      },
    ],
    nextSteps: [
      {
        id: 's1',
        label: 'Benchmark FFT anomaly detector on thermal dataset',
        completed: false,
        createdAt: new Date().toISOString(),
      },
    ],
  });

  unified.linkCaptureToThread(USER_A, standaloneCap.id, threadGrid.id, {
    linkedBy: 'user',
    linkReason: 'Reference telemetry benchmark',
  });
  graphA = unified.buildUnifiedContextGraph({
    userId: USER_A,
    sessions: [mockSession],
    opportunities: [],
    imports: [],
  });

  const noteSearch = unified.searchAcrossThreadsAndCaptures({
    query: 'LoRaWAN',
    threads: graphA.threads,
    captures: graphA.captures,
    userId: USER_A,
  });
  assert.ok(
    noteSearch.matchedThreads.some((t) => t.id === threadGrid.id),
    'Scenario 8: Search retrieves Thread via Decision content'
  );

  const retrievalBundle = unified.buildGroundedThreadRetrievalBundle({
    userId: USER_A,
    thread: graphA.threads.find((t) => t.id === threadGrid.id)!,
    allCaptures: graphA.captures,
    sessions: [mockSession],
  });
  assert.equal(retrievalBundle.captures.length, 1);
  assert.equal(retrievalBundle.notes.length, 1);
  assert.equal(retrievalBundle.decisions.length, 1);
  assert.equal(retrievalBundle.nextSteps.length, 1);

  const sysPrompt = contextBuilder.buildAssistantSystemPrompt({
    opportunity: { title: retrievalBundle.thread.title, description: retrievalBundle.thread.purpose },
    threadContext: {
      id: retrievalBundle.thread.id,
      title: retrievalBundle.thread.title,
      purpose: retrievalBundle.thread.purpose,
      threadType: retrievalBundle.thread.threadType,
      status: retrievalBundle.thread.status,
      captures: retrievalBundle.captures.map((c) => ({
        id: c.id,
        title: c.title,
        captureType: c.captureType,
        sourceLabel: c.sourceLabel,
        sourceUrl: c.sourceUrl,
        userReason: c.userReason,
        aiInterpretation: c.aiInterpretation,
        rawContent: c.rawContent,
      })),
      notes: retrievalBundle.notes.map((n) => ({ title: n.title, body: n.body })),
      decisions: retrievalBundle.decisions.map((d) => ({
        title: d.title,
        rationale: d.rationale,
        outcome: d.outcome,
      })),
      nextSteps: retrievalBundle.nextSteps.map((s) => ({
        label: s.label,
        completed: s.completed,
      })),
    },
  });

  assert.ok(sysPrompt.includes('CONNECTED THREAD CONTEXT (TRACEABLE RECORDS)'));
  assert.ok(sysPrompt.includes('Transformer Monitoring Whitepaper'));
  assert.ok(sysPrompt.includes('User-provided reason:'));
  assert.ok(sysPrompt.includes('AI interpretation (unconfirmed unless verified by user):'));
  assert.ok(sysPrompt.includes('Acoustic Sampling Budget'));
  assert.ok(sysPrompt.includes('Adopt LoRaWAN backhaul'));
  assert.ok(
    sysPrompt.includes('state clearly what is missing instead of guessing or fabricating details')
  );
  console.log('✓ Scenario 8 passed: Cross-record grounded retrieval & epistemic AI context');

  // 9. Strict user scoping / isolation
  const graphB = unified.buildUnifiedContextGraph({
    userId: USER_B,
    sessions: [],
    opportunities: [],
    imports: [],
  });
  assert.equal(graphB.captures.length, 0, 'Scenario 9: User B cannot see User A captures');
  assert.equal(graphB.threads.length, 0, 'Scenario 9: User B cannot see User A threads');
  assert.equal(graphB.links.length, 0, 'Scenario 9: User B cannot see User A links');
  console.log('✓ Scenario 9 passed: User isolation enforced across captures, threads, and links');

  console.log('\nAll 10 unified Capture <-> Thread verification scenarios PASSED.');
}

runVerification().catch((err) => {
  console.error('Verification failed:', err);
  process.exit(1);
});
