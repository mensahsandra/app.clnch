/**
 * Verification Suite: CLNCH Chat Contextual Suggestions Control
 *
 * Tests:
 * 1. Domain-specific suggestion intelligence (scholarship, university programme, job, research task, unrelated topic)
 * 2. Live ToolRegistry + provider capability filtering (unsupported / disconnected tools excluded)
 * 3. Completed-action suppression and state deduplication
 * 4. University programme classification in DeterministicRuleDecisionPolicy
 * 5. Backend endpoint /api/agent/suggestions (auth guard, zero-LLM execution, real ClnchAgent click-through + HumanApprovalModal gate)
 * 6. UI component accessibility, mobile touch sizing, hover tooltip, keyboard/click invariants
 */

import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ToolRegistry } from './registry.ts';
import { registerAllClnchTools } from './tools/index.ts';
import { createComposioAgentTools } from '../integrations/composio.ts';
import { DeterministicRuleDecisionPolicy } from './decision-boundary.ts';
import {
  buildContextualSuggestions,
  evaluateCapabilityStatus,
} from './contextual-suggestions.ts';
import type { WebIntelligenceHealthSnapshot } from '../web/types.ts';
import type { ContextualSuggestionCapabilityFlags } from './types.ts';
import { buildFallbackContextualSuggestions } from '../../src/utils/contextualSuggestions.ts';
import MessageSuggestionsControl from '../../src/components/MessageSuggestionsControl.tsx';

process.env.CLNCH_NO_LISTEN = 'true';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string, detail?: string): void {
  if (condition) {
    console.log(`[PASS] ${label}`);
    passed += 1;
  } else {
    console.error(`[FAIL] ${label}${detail ? ` -> ${detail}` : ''}`);
    failed += 1;
  }
}

function makeWebHealth(overrides?: Partial<{
  firecrawl: boolean;
  tavily: boolean;
  tinyfish: boolean;
  exa: boolean;
}>): WebIntelligenceHealthSnapshot {
  const cfg = {
    firecrawl: overrides?.firecrawl ?? true,
    tavily: overrides?.tavily ?? true,
    tinyfish: overrides?.tinyfish ?? false,
    exa: overrides?.exa ?? false,
  };
  const makeEntry = (provider: string, configured: boolean, capability: 'retrieval' | 'discovery' | 'interaction') => ({
    provider: provider as WebIntelligenceHealthSnapshot['providers'][string]['provider'],
    capability,
    configured,
    status: (configured ? 'available' : 'unconfigured') as 'available' | 'unconfigured',
    totalRequests: 0,
    successCount: 0,
    partialCount: 0,
    failureCount: 0,
    timeoutCount: 0,
    rateLimitCount: 0,
    authErrorCount: 0,
    fallbackCount: 0,
    averageResponseMs: 0,
  });

  return {
    status: cfg.firecrawl || cfg.tavily ? 'ok' : 'unconfigured',
    providers: {
      firecrawl: makeEntry('firecrawl', cfg.firecrawl, 'retrieval'),
      tavily: makeEntry('tavily', cfg.tavily, 'discovery'),
      tinyfish: makeEntry('tinyfish', cfg.tinyfish, 'interaction'),
      exa: makeEntry('exa', cfg.exa, 'discovery'),
    },
    alexandriaUsage: {
      unrestrictedExecution: true,
      discoveryCount: 0,
      executionCount: 0,
      providerCreditsReported: 0,
    },
    usageObservability: {
      persistenceBackend: 'local_dev_file',
      posthogConfigured: false,
      posthogEnabled: false,
      posthogDeliveryFailures: 0,
    },
  };
}

function fullCapabilities(overrides?: Partial<ContextualSuggestionCapabilityFlags>): ContextualSuggestionCapabilityFlags {
  return {
    authenticated: true,
    registeredTools: ['retrieve_web', 'get_context', 'get_profile', 'assess_fit', 'prepare_action', 'request_approval'],
    webDiscoveryReady: true,
    webExtractionReady: true,
    geminiReady: true,
    fitAssessmentReady: true,
    prepareActionReady: true,
    profileContextReady: true,
    composioConnectedApps: [],
    ...overrides,
  };
}

function createMockAuthSupabaseClient() {
  const users: Record<string, { id: string; email: string; app_metadata: Record<string, unknown> }> = {
    token_suggestions_user: {
      id: '33333333-3333-4333-8333-333333333333',
      email: 'suggestions@clnch.test',
      app_metadata: { role: 'user' },
    },
  };

  return {
    auth: {
      async getUser(jwt?: string) {
        if (!jwt || !users[jwt]) {
          return { data: { user: null }, error: { message: 'Invalid JWT' } };
        }
        return { data: { user: users[jwt] }, error: null };
      },
    },
    from(table: string) {
      const chain = {
        select() {
          return chain;
        },
        eq() {
          return chain;
        },
        order() {
          return chain;
        },
        limit() {
          return chain;
        },
        async maybeSingle() {
          if (table === 'user_profiles') {
            return {
              data: {
                full_name: 'Ada Lovelace',
                preferred_name: 'Ada',
                background: 'BSc Computer Science, 2 years urban mobility systems engineering.',
                role_type: 'graduate_applicant',
                goals: 'Find funded European master programmes and scholarships.',
                opportunity_types: ['scholarship', 'university_programme'],
              },
              error: null,
            };
          }
          return { data: null, error: null };
        },
      };
      return chain;
    },
  };
}

async function run(): Promise<void> {
  console.log('====================================================');
  console.log('CLNCH CONTEXTUAL SUGGESTIONS VERIFICATION SUITE');
  console.log('====================================================\n');

  // ----------------------------------------------------
  // SECTION 1: Domain Classification & Contextual Selection
  // ----------------------------------------------------
  console.log('SECTION 1: Contextual Suggestion Selection Across Domains');

  const policy = new DeterministicRuleDecisionPolicy();
  const programmeUnderstanding = await policy.classifyContent({
    title: 'EIT Urban Mobility Master School Programmes',
    text: 'Two-year MSc degree programme across European partner universities. Admissions prerequisites include a Bachelor degree, English proficiency, and tuition fee waiver options.',
    url: 'https://www.eiturbanmobility.eu/academy/master-school/',
  });
  assert(
    programmeUnderstanding.category === 'university_programme',
    'DeterministicRuleDecisionPolicy detects university_programme category',
    `Got: ${programmeUnderstanding.category}`
  );
  assert(programmeUnderstanding.isOpportunity === true, 'University programme is treated as an actionable opportunity');

  const capsAll = fullCapabilities();
  const profileSample = {
    fullName: 'Ada Lovelace',
    background: 'BSc Computer Science, urban data research',
    goals: 'Graduate funding',
  };

  // 1a. Scholarship
  const scholarshipRes = buildContextualSuggestions({
    opportunity: {
      title: 'Gates Cambridge Scholarship 2026',
      category: 'scholarship',
      link: 'https://gatescambridge.org/apply',
      award_value: 'Full tuition + £21,000 stipend',
    },
    contentUnderstanding: {
      category: 'scholarship',
      isOpportunity: true,
      title: 'Gates Cambridge Scholarship 2026',
      summary: 'Full postgraduate scholarship',
      sourceUrl: 'https://gatescambridge.org/apply',
    },
    userProfile: profileSample,
    capabilities: capsAll,
  });

  const schLabels = scholarshipRes.suggestions.map((s) => s.label.toLowerCase());
  assert(
    scholarshipRes.suggestions.length >= 3 && scholarshipRes.suggestions.length <= 5,
    'Scholarship returns between 3 and 5 suggestions',
    `Count: ${scholarshipRes.suggestions.length}`
  );
  assert(
    schLabels.some((l) => l.includes('verify official application requirements')),
    'Scholarship includes verifying official application requirements'
  );
  assert(
    schLabels.some((l) => l.includes('check eligibility against my profile')),
    'Scholarship includes checking eligibility against user profile'
  );
  assert(
    schLabels.some((l) => l.includes('deadlines')),
    'Scholarship includes finding application deadlines'
  );
  assert(
    schLabels.some((l) => l.includes('uncovered costs')),
    'Scholarship includes calculating uncovered costs'
  );
  assert(
    schLabels.some((l) => l.includes('similar scholarships')),
    'Scholarship includes finding similar scholarships'
  );

  // 1b. University Programme
  const uniRes = buildContextualSuggestions({
    opportunity: {
      title: 'EIT Urban Mobility Master School Programmes',
      category: 'university_programme',
      link: 'https://www.eiturbanmobility.eu/academy/master-school/',
    },
    contentUnderstanding: programmeUnderstanding,
    userProfile: profileSample,
    capabilities: capsAll,
  });
  const uniLabels = uniRes.suggestions.map((s) => s.label.toLowerCase());
  assert(
    uniRes.contextKind === 'university_programme',
    'University programme resolves to university_programme contextKind'
  );
  assert(
    uniRes.suggestions.length >= 3 && uniRes.suggestions.length <= 5,
    'University programme returns 3-5 suggestions',
    `Count: ${uniRes.suggestions.length}`
  );
  assert(
    uniLabels.some((l) => l.includes('academic prerequisites')) &&
      uniLabels.some((l) => l.includes('tuition and application fees')) &&
      uniLabels.some((l) => l.includes('available scholarships')) &&
      uniLabels.some((l) => l.includes('admissions enquiry')),
    'University programme suggests prerequisites, tuition comparison, scholarships, and admissions enquiry'
  );

  // 1c. Job
  const jobRes = buildContextualSuggestions({
    opportunity: {
      title: 'Senior ML Engineer',
      category: 'job',
      link: 'https://example.com/jobs/ml',
    },
    userProfile: profileSample,
    capabilities: capsAll,
  });
  const jobLabels = jobRes.suggestions.map((s) => s.label.toLowerCase());
  assert(jobRes.contextKind === 'job', 'Job resolves to job contextKind');
  assert(
    jobLabels.some((l) => l.includes('compare my cv')) &&
      jobLabels.some((l) => l.includes('missing qualifications')) &&
      jobLabels.some((l) => l.includes('application checklist')),
    'Job suggests CV comparison, missing qualifications, and tailored checklist'
  );

  // 1d. Existing Research Task
  const researchRes = buildContextualSuggestions({
    activeResearchTask: true,
    taskMode: 'research',
    messages: [
      { role: 'user', content: 'Investigate European urban transit grants and compare eligibility.' },
      {
        role: 'assistant',
        content: 'I found two primary sources so far. Are you targeting municipal partners or university consortia?',
      },
    ],
    artifacts: [
      { id: 's1', category: 'sources', title: 'Source A', url: 'https://a.example.org', createdAt: new Date().toISOString() },
      { id: 's2', category: 'sources', title: 'Source B', url: 'https://b.example.org', createdAt: new Date().toISOString() },
    ],
    targetMessage: {
      id: 'm2',
      content: 'I found two primary sources so far. Are you targeting municipal partners or university consortia?',
    },
    capabilities: capsAll,
  });
  const resLabels = researchRes.suggestions.map((s) => s.label.toLowerCase());
  assert(
    researchRes.contextKind === 'research_task',
    'Multi-source research thread resolves to research_task contextKind',
    `Got: ${researchRes.contextKind}`
  );
  assert(
    resLabels.some((l) => l.includes('continue investigating')) &&
      resLabels.some((l) => l.includes('unresolved questions')) &&
      resLabels.some((l) => l.includes('compare discovered sources')) &&
      resLabels.some((l) => l.includes('verified')),
    'Research task surfaces continuing, unresolved questions, source comparison, and verified summary'
  );

  // 1e. Unrelated general subject
  const unrelatedRes = buildContextualSuggestions({
    messages: [
      { role: 'user', content: 'How should I design zero-downtime Postgres schema migrations?' },
      {
        role: 'assistant',
        content: 'Use expand-and-contract migrations, add nullable columns first, and backfill in batches.',
      },
    ],
    targetMessage: {
      id: 'm3',
      content: 'Use expand-and-contract migrations, add nullable columns first, and backfill in batches.',
    },
    capabilities: capsAll,
  });
  const unrelatedLabels = unrelatedRes.suggestions.map((s) => s.label.toLowerCase());
  assert(unrelatedRes.contextKind === 'general', 'Unrelated technical chat resolves to general contextKind');
  assert(
    unrelatedRes.suggestions.length >= 3 &&
      !unrelatedLabels.some((l) => l.includes('scholarship') || l.includes('cv') || l.includes('tuition')),
    'Unrelated topic produces distinct suggestions with zero scholarship/job leakage',
    `Labels: ${unrelatedLabels.join(' | ')}`
  );

  // ----------------------------------------------------
  // SECTION 2: Unsupported & Disconnected Capability Filtering
  // ----------------------------------------------------
  console.log('\nSECTION 2: Unsupported & Disconnected Tool Filtering');

  const registry = new ToolRegistry();
  registerAllClnchTools(registry);
  for (const t of createComposioAgentTools()) {
    registry.register(t);
  }

  // Evaluate when web search is unconfigured and Composio is unconfigured
  const evaluatedNoWebNoComposio = evaluateCapabilityStatus({
    registry,
    webHealth: makeWebHealth({ firecrawl: false, tavily: false, tinyfish: false, exa: false }),
    geminiReady: true,
    composioStatus: { configured: false, status: 'unconfigured', message: 'Unconfigured', connectedAccounts: [] },
    authenticated: true,
    includeProfileContext: true,
    userProfile: profileSample,
  });

  assert(
    evaluatedNoWebNoComposio.webDiscoveryReady === false &&
      evaluatedNoWebNoComposio.webExtractionReady === false,
    'evaluateCapabilityStatus marks web tools unavailable when provider keys are missing'
  );
  assert(
    evaluatedNoWebNoComposio.composioConnectedApps.length === 0,
    'Registered-but-unconfigured Composio tools do not report connected apps'
  );

  const noWebScholarship = buildContextualSuggestions({
    opportunity: {
      title: 'Chevening Scholarship',
      category: 'scholarship',
      link: 'https://chevening.org/apply',
    },
    userProfile: profileSample,
    capabilities: evaluatedNoWebNoComposio,
  });
  const noWebIds = new Set(noWebScholarship.suggestions.map((s) => s.id));
  assert(
    !noWebIds.has('verify_official_requirements') &&
      !noWebIds.has('find_similar_scholarships') &&
      !noWebIds.has('check_calendar_deadline') &&
      !noWebIds.has('check_inbox_updates'),
    'Web-dependent and disconnected Composio suggestions are excluded when providers are unconfigured',
    `Returned IDs: ${Array.from(noWebIds).join(', ')}`
  );
  assert(
    noWebIds.has('check_eligibility_profile') && noWebIds.has('calculate_uncovered_costs'),
    'Supported non-web capabilities (profile eligibility, uncovered cost analysis) remain available'
  );

  // Evaluate when assess_fit is unregistered & profile context toggled off
  const strippedRegistry = new ToolRegistry();
  for (const tool of registry.list()) {
    if (tool.name !== 'assess_fit') {
      strippedRegistry.register(tool);
    }
  }
  const noAssessCaps = evaluateCapabilityStatus({
    registry: strippedRegistry,
    webHealth: makeWebHealth({ firecrawl: true, tavily: true }),
    geminiReady: true,
    authenticated: true,
    includeProfileContext: false,
    userProfile: profileSample,
  });
  const noAssessJob = buildContextualSuggestions({
    opportunity: { title: 'Backend Engineer', category: 'job' },
    capabilities: noAssessCaps,
  });
  assert(
    !noAssessJob.suggestions.some((s) => s.id === 'compare_cv_requirements'),
    'Profile/CV comparison suggestion is hidden when assess_fit is unregistered or profile context is disabled'
  );

  // Evaluate when Composio calendar & gmail ARE connected
  const composioCaps = evaluateCapabilityStatus({
    registry,
    webHealth: makeWebHealth({ firecrawl: true, tavily: true }),
    geminiReady: true,
    composioStatus: {
      configured: true,
      status: 'connected',
      message: 'Connected',
      connectedAccounts: [
        { id: 'c1', appName: 'googlecalendar', status: 'ACTIVE' },
        { id: 'c2', appName: 'gmail', status: 'ACTIVE' },
      ],
    },
    authenticated: true,
    includeProfileContext: true,
    userProfile: profileSample,
  });
  assert(
    composioCaps.composioConnectedApps.includes('googlecalendar') &&
      composioCaps.composioConnectedApps.includes('gmail'),
    'Connected Composio apps are recognized only when actively connected'
  );

  // Fallback helper respects disconnected tools too
  const fallbackNoWeb = buildFallbackContextualSuggestions(
    {
      messages: [{ role: 'assistant', content: 'Loaded scholarship.' }],
      opportunityContext: { title: 'DAAD Scholarship', category: 'scholarship' },
      includeProfileContext: true,
    },
    { geminiConfigured: true, webDiscoveryReady: false, webExtractionReady: false, hasProfileContext: true }
  );
  assert(
    !fallbackNoWeb.suggestions.some((s) => s.id === 'find_similar_scholarships' || s.id === 'verify_official_requirements'),
    'Client fallback never exposes disconnected web capabilities'
  );

  // ----------------------------------------------------
  // SECTION 3: Completed-Action Suppression & Deduplication
  // ----------------------------------------------------
  console.log('\nSECTION 3: Completed Action Suppression');

  const completedScholarship = buildContextualSuggestions({
    opportunity: {
      title: 'Gates Cambridge Scholarship 2026',
      category: 'scholarship',
      link: 'https://gatescambridge.org/apply',
      deadline: '2026-10-15',
    },
    assessment: {
      fit_rating: 'strong',
      summary: 'Strong academic alignment',
      matching_criteria: ['3.9 GPA'],
      missing_criteria: [],
      recommendations: ['Submit two academic references'],
    },
    messages: [
      { role: 'user', content: 'Verify official application requirements for Gates Cambridge.' },
      {
        role: 'assistant',
        content: 'Verified official application requirements from gatescambridge.org: transcripts, research proposal, and two references.',
      },
    ],
    capabilities: capsAll,
  });
  const completedIds = new Set(completedScholarship.suggestions.map((s) => s.id));
  assert(
    !completedIds.has('check_eligibility_profile') &&
      !completedIds.has('find_application_deadlines') &&
      !completedIds.has('verify_official_requirements'),
    'Already-completed eligibility check, confirmed deadline, and verified official requirements are suppressed',
    `Remaining: ${Array.from(completedIds).join(', ')} | Filtered: ${completedScholarship.filteredCompletedIds.join(', ')}`
  );

  // ----------------------------------------------------
  // SECTION 4: HTTP API & End-to-End Agent Execution Check
  // ----------------------------------------------------
  console.log('\nSECTION 4: /api/agent/suggestions Auth, Zero-LLM & Click Execution');

  const { app, setSupabaseClientForTesting } = await import('../../server.ts');
  setSupabaseClientForTesting(createMockAuthSupabaseClient() as never);

  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    // 4a. Unauthenticated request rejected with 401
    const unauthRes = await fetch(`${baseUrl}/api/agent/suggestions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [] }),
    });
    assert(unauthRes.status === 401, 'POST /api/agent/suggestions rejects unauthenticated callers with 401');

    // 4b. Authenticated request succeeds without running LLM/tools
    const started = Date.now();
    const authRes = await fetch(`${baseUrl}/api/agent/suggestions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer token_suggestions_user',
      },
      body: JSON.stringify({
        messages: [
          { role: 'user', content: 'Review this university programme' },
          { role: 'assistant', content: 'I reviewed EIT Urban Mobility Master School.' },
        ],
        targetMessage: { id: 'a1', content: 'I reviewed EIT Urban Mobility Master School.' },
        opportunityContext: {
          title: 'EIT Urban Mobility Master School Programmes',
          category: 'university_programme',
          link: 'https://www.eiturbanmobility.eu/academy/master-school/',
        },
        contentUnderstanding: programmeUnderstanding,
        includeProfileContext: true,
      }),
    });
    const elapsedMs = Date.now() - started;
    const authJson = (await authRes.json()) as {
      contextKind: string;
      suggestions: Array<{ id: string; label: string; instruction: string; taskMode: string; requiresApproval: boolean }>;
      availableCapabilities: ContextualSuggestionCapabilityFlags;
    };

    assert(authRes.status === 200, 'Authenticated POST /api/agent/suggestions returns 200');
    assert(
      authJson.contextKind === 'university_programme',
      'Endpoint returns contextKind=university_programme'
    );
    assert(
      elapsedMs < 2500,
      'Suggestions endpoint responds rapidly without waiting on LLM inference',
      `Elapsed: ${elapsedMs}ms`
    );

    // 4c. Clicking a consequential suggestion executes through ClnchAgent and halts for human approval
    const checklistSuggestion = buildContextualSuggestions({
      opportunity: { title: 'Senior Product Engineer', category: 'job' },
      capabilities: fullCapabilities(),
    }).suggestions.find((s) => s.id === 'prepare_application_checklist');

    assert(
      Boolean(checklistSuggestion && checklistSuggestion.requiresApproval === true),
      'Consequential checklist suggestion marks requiresApproval=true'
    );

    if (checklistSuggestion) {
      const execRes = await fetch(`${baseUrl}/api/agent/inquiry`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer token_suggestions_user',
        },
        body: JSON.stringify({
          inquiry: checklistSuggestion.instruction,
          taskMode: checklistSuggestion.taskMode,
          opportunityContext: {
            title: 'Senior Product Engineer',
            category: 'job',
          },
        }),
      });
      const execJson = (await execRes.json()) as {
        status: string;
        requiresHumanApproval: boolean;
        pendingApproval?: { id: string; title: string };
      };
      assert(execRes.status === 200, 'Clicking suggestion submits cleanly to POST /api/agent/inquiry');
      assert(
        execJson.status === 'WAITING_FOR_APPROVAL' &&
          execJson.requiresHumanApproval === true &&
          Boolean(execJson.pendingApproval),
        'Consequential suggestion triggers ClnchAgent and pauses at HumanApprovalModal gate',
        `Status: ${execJson.status}`
      );
    }
  } finally {
    setSupabaseClientForTesting(undefined);
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // ----------------------------------------------------
  // SECTION 5: UI Accessibility, Mobile Ergonomics & Zero Premature Execution
  // ----------------------------------------------------
  console.log('\nSECTION 5: UI Component Accessibility & Render Contract');

  let fetchCount = 0;
  let selectedCount = 0;
  const html = renderToStaticMarkup(
    React.createElement(MessageSuggestionsControl, {
      messageId: 'msg-test-1',
      requestPayload: {
        messages: [{ role: 'assistant', content: 'Summary ready.' }],
        includeProfileContext: true,
      },
      onSelectSuggestion: () => {
        selectedCount += 1;
      },
      fetchSuggestions: async (req) => {
        fetchCount += 1;
        return buildFallbackContextualSuggestions(req, { geminiConfigured: true });
      },
    })
  );

  assert(
    html.includes('aria-label="Explore suggestions"') &&
      html.includes('aria-haspopup="menu"') &&
      html.includes('aria-expanded="false"') &&
      html.includes('data-testid="contextual-suggestions-trigger"'),
    'MessageSuggestionsControl renders accessible trigger button with menu ARIA attributes'
  );
  assert(
    html.includes('min-h-[36px] min-w-[36px]'),
    'Trigger provides 36px touch-friendly hit target on mobile viewports'
  );
  assert(
    html.includes('opacity-80 sm:opacity-60'),
    'Trigger remains subtly visible on touch viewports without requiring hover'
  );
  assert(
    !html.includes('data-testid="contextual-suggestions-popover"'),
    'Popover starts closed by default'
  );
  assert(
    fetchCount === 0 && selectedCount === 0,
    'Initial render performs zero suggestion fetches and zero suggestion executions'
  );

  const componentSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/MessageSuggestionsControl.tsx'),
    'utf8'
  );
  assert(
    componentSrc.includes('Explore suggestions') &&
      componentSrc.includes('role="tooltip"') &&
      componentSrc.includes('role="menu"') &&
      componentSrc.includes('role="menuitem"') &&
      componentSrc.includes("event.key === 'ArrowDown'") &&
      componentSrc.includes("event.key === 'ArrowUp'") &&
      componentSrc.includes("event.key === 'Escape'") &&
      componentSrc.includes('max-w-[calc(100vw-2.5rem)]'),
    'Component implements hover tooltip, keyboard menu navigation, Escape focus restoration, and mobile viewport containment'
  );

  const workspaceSrc = fs.readFileSync(
    path.join(process.cwd(), 'src/components/UnifiedChatWorkspace.tsx'),
    'utf8'
  );
  assert(
    workspaceSrc.includes('<MessageSuggestionsControl') &&
      workspaceSrc.includes('!isUser &&') &&
      workspaceSrc.includes('!msg.isError &&') &&
      workspaceSrc.includes('!msg.isStreaming'),
    'UnifiedChatWorkspace attaches MessageSuggestionsControl strictly to settled non-error assistant messages'
  );

  console.log('\n====================================================');
  console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log('====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Contextual suggestions verification failed:', err);
  process.exit(1);
});
