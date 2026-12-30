/**
 * Verification Suite for Phase 3B Step 2: Connect Existing CLNCH Tools
 * Validates all 6 connected tools, input validation, security policies,
 * human decision gates, and failure modes.
 */

import { ToolRegistry } from './registry';
import { registerAllClnchTools } from './tools';
import { retrieveWebTool } from './tools/retrieve-web.tool';
import { getContextTool } from './tools/get-context.tool';
import { getProfileTool } from './tools/get-profile.tool';
import { assessFitTool } from './tools/assess-fit.tool';
import { prepareActionTool } from './tools/prepare-action.tool';
import { requestApprovalTool } from './tools/request-approval.tool';
import { ClnchAgent } from './agent';
import { AgentState } from './state';
import type { AgentContext } from './types';

let passed = 0;
let failed = 0;

function assert(condition: boolean, testName: string, detail?: string) {
  if (condition) {
    console.log(`[PASS] ${testName}`);
    passed++;
  } else {
    console.error(`[FAIL] ${testName}${detail ? ` - ${detail}` : ''}`);
    failed++;
  }
}

async function runStep2Verification() {
  console.log('=== CLNCH Phase 3B Step 2: Tool Connection Verification ===\n');

  const registry = new ToolRegistry();
  registerAllClnchTools(registry);

  // -------------------------------------------------------------
  // PART 9 & 12: REGISTRY TESTS
  // -------------------------------------------------------------
  console.log('--- 1. Registry & Discovery Tests ---');
  const expectedTools = [
    'retrieve_web',
    'get_context',
    'get_profile',
    'assess_fit',
    'prepare_action',
    'request_approval',
  ];

  for (const name of expectedTools) {
    assert(registry.has(name), `Registry has registered tool: ${name}`);
    const tool = registry.get(name);
    assert(!!tool && tool.name === name, `Tool "${name}" retrieves matching definition`);
  }

  assert(registry.list().length === 6, 'Registry contains exactly 6 connected tools');

  // Verify security policies
  const rw = registry.get('retrieve_web')!;
  assert(!rw.security.requiresAuth && !rw.security.isMutation && !rw.security.requiresApproval, 'retrieve_web security metadata: public, read-only');

  const gc = registry.get('get_context')!;
  assert(gc.security.requiresAuth && !gc.security.isMutation && !gc.security.requiresApproval, 'get_context security metadata: requires auth, read-only');

  const gp = registry.get('get_profile')!;
  assert(gp.security.requiresAuth && !gp.security.isMutation && !gp.security.requiresApproval, 'get_profile security metadata: requires auth, read-only');

  const af = registry.get('assess_fit')!;
  assert(!af.security.isMutation && !af.security.requiresApproval, 'assess_fit security metadata: read-only');

  const pa = registry.get('prepare_action')!;
  assert(pa.security.requiresAuth && pa.security.requiresApproval, 'prepare_action security metadata: requires auth & requires approval');

  const ra = registry.get('request_approval')!;
  assert(ra.security.requiresAuth && ra.security.requiresApproval, 'request_approval security metadata: requires auth & requires approval');

  // -------------------------------------------------------------
  // RETRIEVE_WEB TESTS
  // -------------------------------------------------------------
  console.log('\n--- 2. RETRIEVE_WEB Tests ---');
  // Invalid URL format
  const rwInvalidValidation = registry.validateInput('retrieve_web', { url: 'not-a-valid-url' });
  assert(!rwInvalidValidation.valid, 'retrieve_web rejects malformed URL string');

  // Missing URL
  const rwMissingValidation = registry.validateInput('retrieve_web', {});
  assert(!rwMissingValidation.valid, 'retrieve_web rejects missing URL');

  // Firecrawl failure mode (e.g. non-existent or blocked URL)
  const dummyContext: AgentContext = {
    sessionId: 'test_session',
    currentStage: 'inquiry',
    conversationHistory: [],
    metadata: {},
  };

  const rwFailResult = await registry.execute('retrieve_web', { url: 'https://invalid-non-existent-domain-xyz-123.org' }, dummyContext);
  assert(!rwFailResult.success && typeof rwFailResult.error === 'string', 'retrieve_web fails safely on unreachable domain without throwing');

  // Valid URL execution check with schema check
  const rwValidSchema = registry.validateInput('retrieve_web', { url: 'https://example.com' });
  assert(rwValidSchema.valid, 'retrieve_web accepts valid HTTP/HTTPS URL schema');

  // -------------------------------------------------------------
  // GET_CONTEXT TESTS
  // -------------------------------------------------------------
  console.log('\n--- 3. GET_CONTEXT Tests ---');
  // Missing authentication
  const gcUnauthResult = await registry.execute('get_context', {}, dummyContext);
  assert(!gcUnauthResult.success && gcUnauthResult.error?.includes('authenticated'), 'get_context blocks unauthenticated access');

  // Valid authenticated session context (mocked context fallback)
  const authContext: AgentContext = {
    sessionId: 'session_demo_123',
    userId: 'user_alice_456',
    currentStage: 'understand',
    opportunity: {
      title: 'Rhodes Scholarship 2026',
      org: 'Rhodes Trust',
      category: 'fellowship',
    },
    conversationHistory: [{ role: 'user', content: 'What are the deadlines?' }],
    metadata: {},
  };

  const gcResult = await registry.execute('get_context', { sessionId: 'session_demo_123' }, authContext);
  const gcData = (gcResult.data || {}) as { opportunity?: { title?: string }; historyCount?: number };
  assert(gcResult.success, 'get_context succeeds with valid session context');
  assert(gcData.opportunity?.title === 'Rhodes Scholarship 2026', 'get_context resolves current opportunity details');
  assert(gcData.historyCount === 1, 'get_context includes conversation history count');

  // Unauthorized session access test (session belonging to another user)
  const gcUnauthorizedCall = await getContextTool.execute(
    { sessionId: 'other_user_session_999' },
    { ...authContext, sessionId: 'my_session_111' }
  );
  assert(!gcUnauthorizedCall.success, 'get_context safely rejects unauthorized or missing foreign session');

  // -------------------------------------------------------------
  // GET_PROFILE TESTS
  // -------------------------------------------------------------
  console.log('\n--- 4. GET_PROFILE Tests ---');
  // Unauthenticated caller
  const gpUnauth = await registry.execute('get_profile', {}, dummyContext);
  assert(!gpUnauth.success && gpUnauth.error?.includes('authenticated'), 'get_profile blocks unauthenticated caller');

  // Authenticated user with loaded profile
  const profileContext: AgentContext = {
    ...authContext,
    userProfile: {
      fullName: 'Alice Test',
      roleType: 'Software Engineer',
      goals: 'Secure research fellowship',
    },
    voiceProfile: {
      toneSchema: 'Direct, clear, concise',
    },
  };

  const gpResult = await registry.execute('get_profile', { includeVoiceProfile: true }, profileContext);
  const gpData = (gpResult.data || {}) as {
    userProfile?: { fullName?: string };
    voiceProfile?: { toneSchema?: string };
    userId?: string;
  };
  assert(gpResult.success, 'get_profile executes for authenticated caller');
  assert(gpData.userProfile?.fullName === 'Alice Test', 'get_profile returns correct user profile');
  assert(gpData.voiceProfile?.toneSchema === 'Direct, clear, concise', 'get_profile returns correct voice profile');
  assert(gpData.userId === 'user_alice_456', 'get_profile strictly isolates to context userId');

  // -------------------------------------------------------------
  // ASSESS_FIT TESTS
  // -------------------------------------------------------------
  console.log('\n--- 5. ASSESS_FIT Tests ---');
  // Invalid context (empty opportunity)
  const afInvalid = await assessFitTool.execute({ opportunity: {} }, dummyContext);
  assert(!afInvalid.success, 'assess_fit fails safely when opportunity context is empty or missing requirements');

  // Valid context assessment
  const validOpp = {
    title: 'Schmidt Science Fellowship',
    org: 'Schmidt Futures',
    category: 'fellowship',
    requirements: ['PhD in natural sciences, computing, or engineering', 'Demonstrated scientific leadership'],
    description: 'Postdoctoral fellowship program fostering interdisciplinary scientific breakthroughs.',
  };

  const afValidSchema = registry.validateInput('assess_fit', { opportunity: validOpp });
  assert(afValidSchema.valid, 'assess_fit validates correct opportunity input schema');

  // Test valid context with retry on transient network/provider 503
  let afResult = await assessFitTool.execute({ opportunity: validOpp }, profileContext);
  if (!afResult.success) {
    console.log('[Notice] Retrying assess_fit after transient provider delay...');
    await new Promise((r) => setTimeout(r, 2000));
    afResult = await assessFitTool.execute({ opportunity: validOpp }, profileContext);
  }

  assert(afResult.success, 'assess_fit executes against Gemini assessment engine');
  assert(['strong', 'moderate', 'weak'].includes(afResult.data?.fit_rating || ''), 'assess_fit returns valid fit_rating');
  assert(Array.isArray(afResult.data?.matching_criteria), 'assess_fit returns matching_criteria array');
  assert(Array.isArray(afResult.data?.missing_criteria), 'assess_fit returns missing_criteria array');
  assert(Array.isArray(afResult.data?.recommendations), 'assess_fit returns recommendations array');

  // Test underlying assessment failure handling
  const corruptedContext: AgentContext = {
    ...profileContext,
    userProfile: undefined,
  };
  // Calling with invalid structure that forces failure
  const afUnderlyingFail = await assessFitTool.execute({ opportunity: { title: '' } as any }, corruptedContext);
  assert(!afUnderlyingFail.success && typeof afUnderlyingFail.error === 'string', 'assess_fit handles underlying assessment failure safely');

  // -------------------------------------------------------------
  // PREPARE_ACTION TESTS
  // -------------------------------------------------------------
  console.log('\n--- 6. PREPARE_ACTION Tests ---');
  // Invalid action type
  const paInvalid = registry.validateInput('prepare_action', { actionType: 'delete_database', userGoal: 'test' });
  assert(!paInvalid.valid, 'prepare_action rejects unsupported action type');

  // Missing userGoal
  const paMissingGoal = registry.validateInput('prepare_action', { actionType: 'status_change' });
  assert(!paMissingGoal.valid, 'prepare_action rejects missing userGoal');

  // Valid preparation
  const paResult = await prepareActionTool.execute(
    {
      actionType: 'status_change',
      userGoal: 'Move opportunity to reviewing status',
      opportunity: validOpp,
      parameters: { targetStatus: 'reviewing' },
    },
    profileContext
  );

  assert(paResult.success, 'prepare_action succeeds on valid input');
  assert(paResult.data?.preparedAction.status === 'pending_approval', 'prepare_action returns action with status pending_approval');
  assert(paResult.data?.requiresApproval === true, 'prepare_action enforces requiresApproval = true');
  assert(paResult.data?.executionBlocked === true, 'prepare_action guarantees executionBlocked = true');
  assert(!!paResult.data?.preparedAction.consequence, 'prepare_action includes explicit consequence statement');

  // -------------------------------------------------------------
  // REQUEST_APPROVAL TESTS
  // -------------------------------------------------------------
  console.log('\n--- 7. REQUEST_APPROVAL Tests ---');
  // Missing required fields
  const raInvalid = registry.validateInput('request_approval', { actionId: 'act_1' });
  assert(!raInvalid.valid, 'request_approval rejects input missing title, description, or consequence');

  // Valid approval request handoff
  const raResult = await requestApprovalTool.execute(
    {
      actionId: 'act_123',
      actionType: 'status_change',
      title: 'Update Opportunity Status to Reviewing',
      description: 'Changes the opportunity tracking stage in your workspace.',
      consequence: 'The opportunity record will be modified in your Supabase workspace.',
      targetPayload: { status: 'reviewing' },
    },
    profileContext
  );

  assert(raResult.success, 'request_approval executes clean handoff');
  assert(raResult.data?.status === 'waiting_for_approval', 'request_approval yields status waiting_for_approval');
  assert(raResult.data?.executionHalted === true, 'request_approval halts autonomous execution');
  assert(raResult.data?.handoffTarget === 'HumanApprovalModal', 'request_approval targets existing HumanApprovalModal');

  // Test agent interaction with approval-required tool
  console.log('\n--- 8. Agent Integration & Decision Gate Tests ---');
  const agentState = new AgentState({
    inquiry: 'Change status of Schmidt Fellowship to applied',
    userId: 'user_alice_456',
    opportunityContext: validOpp,
  });

  agentState.transitionTo('PLANNING', 'Identified consequential action');
  const approvalAction = {
    id: 'act_test_999',
    toolName: 'prepare_action',
    title: 'Update status to applied',
    description: 'Marks Schmidt Fellowship as applied.',
    consequence: 'Opportunity status will change to applied.',
    targetPayload: { newStatus: 'applied' },
    createdAt: new Date().toISOString(),
  };

  agentState.requireHumanApproval(approvalAction);
  const agentPublicResult = agentState.toResult();

  assert(agentPublicResult.status === 'WAITING_FOR_APPROVAL', 'Agent state transitions to WAITING_FOR_APPROVAL');
  assert(agentPublicResult.requiresHumanApproval === true, 'Agent result marks requiresHumanApproval = true');
  assert(agentPublicResult.pendingApproval?.id === 'act_test_999', 'Agent result carries pendingApproval action');
  assert(agentPublicResult.pendingApproval?.consequence === approvalAction.consequence, 'Agent preserves explicit consequence for user decision');

  console.log(`\n=============================================================`);
  console.log(`Verification Summary: ${passed} passed, ${failed} failed.`);
  console.log(`=============================================================`);

  if (failed > 0) {
    process.exit(1);
  }
}

runStep2Verification().catch((err) => {
  console.error('Unhandled verification error:', err);
  process.exit(1);
});
