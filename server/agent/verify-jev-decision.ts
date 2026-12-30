/**
 * Verification Suite for Phase 3B Step 3: Integrate Jev / TypeSafe Decision Layer
 *
 * Validates:
 * 1. TYPESAFE_API_KEY presence and JevClient configuration.
 * 2. Real System One HTTP evaluation on api.typesafe.ai/v1/systemone.
 * 3. JevDecisionPolicy intent classification and stage mapping.
 * 4. Jev narrow typed question decomposition and deterministic CLNCH code composition.
 * 5. Human review requirement evaluation with CLNCH safety veto.
 * 6. Graceful deterministic fallback on network failure or invalid credentials.
 * 7. End-to-end ClnchAgent execution with Jev decision policy and registered tools.
 */

import dns from 'node:dns';

if (typeof dns.setDefaultResultOrder === 'function') {
  try {
    dns.setDefaultResultOrder('ipv4first');
  } catch {
    // ignore
  }
}

import { JevClient } from './jev-client';
import { JevDecisionPolicy } from './jev-decision-policy';
import { DeterministicRuleDecisionPolicy } from './decision-boundary';
import { ToolRegistry } from './registry';
import { registerAllClnchTools } from './tools';
import { ClnchAgent } from './agent';
import type { AgentContext, AgentInput } from './types';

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

async function runStep3Verification() {
  console.log('=== CLNCH Phase 3B Step 3: TypeSafe / Jev Decision Layer Verification ===\n');

  // -------------------------------------------------------------
  // TEST 1: ENVIRONMENT & CONFIGURATION
  // -------------------------------------------------------------
  console.log('--- 1. API Key & Client Configuration ---');
  const apiKey = process.env.TYPESAFE_API_KEY;
  assert(Boolean(apiKey && apiKey.length > 20), 'TYPESAFE_API_KEY is present and non-empty in environment');

  const defaultClient = new JevClient();
  assert(defaultClient.isConfigured(), 'JevClient detects configured API key');

  const jevPolicy = new JevDecisionPolicy(defaultClient);
  assert(jevPolicy.isConfigured, 'JevDecisionPolicy reports isConfigured = true');
  assert(jevPolicy.providerName === 'typesafe-jev-systemone', 'JevDecisionPolicy identifies as typesafe-jev-systemone');

  // -------------------------------------------------------------
  // TEST 2: DIRECT HTTP SYSTEM ONE INTERACTION
  // -------------------------------------------------------------
  console.log('\n--- 2. Direct Jev System One HTTP Call ---');
  try {
    const rawResult = await defaultClient.evaluate(
      {
        inquiry: 'Can a small biotech company apply for this UK biomedical grant?',
        applicantRegion: 'UK',
      },
      {
        is_eligibility_query: {
          type: 'choice',
          criteria: {
            yes: 'User is asking about qualification, eligibility, or rules to apply',
            no: 'User is asking an unrelated or generic question',
          },
        },
      }
    );

    assert(Boolean(rawResult.model), `Jev API returned model version: ${rawResult.model}`);
    assert(Boolean(rawResult.answers?.is_eligibility_query), 'Jev returned answer for is_eligibility_query');

    const ans = rawResult.answers.is_eligibility_query;
    assert(ans.type === 'choice', 'Answer type is choice');
    if (ans.type === 'choice') {
      assert(ans.choice === 'yes', `Jev choice is "yes" (actual: ${ans.choice})`);
      assert(typeof ans.confidence === 'number' && ans.confidence >= 0.8, `Confidence is high (${ans.confidence})`);
      assert(typeof ans.probabilities?.yes === 'number', 'Probabilities object is populated');
    }
    assert(typeof rawResult.usage?.input_tokens === 'number', `Tokens tracked: input=${rawResult.usage?.input_tokens}`);
  } catch (err) {
    assert(false, 'Direct Jev API call succeeded', String(err));
  }

  // -------------------------------------------------------------
  // TEST 3: INTENT CLASSIFICATION VIA JEV
  // -------------------------------------------------------------
  console.log('\n--- 3. Intent Classification Tests ---');
  const mockContext: AgentContext = {
    sessionId: 'sess_test_jev',
    userId: 'usr_test_jev',
    currentStage: 'inquiry',
    opportunity: {
      title: 'Innovate UK Smart Grant',
      org: 'Innovate UK',
      award_value: '500000',
      link: 'https://innovateuk.ukri.org',
    },
    conversationHistory: [],
    metadata: { opportunityId: 'opp_123' },
  };

  // Eligibility intent
  const intent1 = await jevPolicy.classifyIntent('Do we qualify and meet the eligibility requirements for this grant?', mockContext);
  assert(intent1.intent === 'eligibility', `Inquiry classified as eligibility (actual: ${intent1.intent})`);
  assert(intent1.suggestedStage === 'assess', `Suggested stage is assess (actual: ${intent1.suggestedStage})`);
  assert(intent1.confidence > 0.5, `Confidence > 0.5 (${intent1.confidence})`);

  // Preparation intent
  const intent2 = await jevPolicy.classifyIntent('Please draft the answer for our project innovation narrative', mockContext);
  assert(intent2.intent === 'preparation', `Inquiry classified as preparation (actual: ${intent2.intent})`);
  assert(intent2.suggestedStage === 'prepare', `Suggested stage is prepare (actual: ${intent2.suggestedStage})`);

  // Research intent
  const intent3 = await jevPolicy.classifyIntent('https://www.nihr.ac.uk/funding/opportunities/24-11', mockContext);
  assert(intent3.intent === 'research', `URL inquiry classified as research (actual: ${intent3.intent})`);
  assert(intent3.suggestedStage === 'understand', `Suggested stage is understand (actual: ${intent3.suggestedStage})`);

  // General inquiry intent
  const intent4 = await jevPolicy.classifyIntent('What is the deadline for this competition?', mockContext);
  assert(['inquiry', 'status_update'].includes(intent4.intent), `General question classified properly (actual: ${intent4.intent})`);

  // -------------------------------------------------------------
  // TEST 4: SYSTEM ONE NARROW QUESTIONS & CODE COMPOSITION
  // -------------------------------------------------------------
  console.log('\n--- 4. Next Capability Selection via Code Composition ---');
  // CLNCH rule: Jev answers narrow questions; CLNCH code composes the capability.
  // Jev never selects or executes arbitrary tools directly.

  // Capability 1: Assess Fit
  const cap1 = await jevPolicy.selectNextCapability('Assess whether our 10-person AI team qualifies for this grant', mockContext);
  assert(cap1.capability === 'assess_fit', `Eligibility request composed into assess_fit tool (actual: ${cap1.capability})`);
  assert(cap1.reason.length > 0, `Selection includes explicit reason: "${cap1.reason}"`);

  // Capability 2: Prepare Action
  const cap2 = await jevPolicy.selectNextCapability('Draft our project methodology response for Section 4', mockContext);
  assert(cap2.capability === 'prepare_action', `Drafting request composed into prepare_action tool (actual: ${cap2.capability})`);

  // Capability 3: Retrieve Web
  const cap3 = await jevPolicy.selectNextCapability('https://eic.ec.europa.eu/funding-opportunities_en', mockContext);
  assert(cap3.capability === 'retrieve_web', `URL inquiry composed into retrieve_web tool (actual: ${cap3.capability})`);
  assert(cap3.parameters?.url === 'https://eic.ec.europa.eu/funding-opportunities_en', 'URL passed in parameters');

  // Capability 4: Missing opportunity context fallback
  const emptyContext: AgentContext = {
    sessionId: 'sess_empty',
    currentStage: 'inquiry',
    conversationHistory: [],
    metadata: {},
  };
  const cap4 = await jevPolicy.selectNextCapability('Tell me about the criteria', emptyContext);
  assert(cap4.capability === 'get_context', `Missing opportunity context directs to get_context (actual: ${cap4.capability})`);

  // -------------------------------------------------------------
  // TEST 5: HUMAN APPROVAL & CLNCH SAFETY VETO
  // -------------------------------------------------------------
  console.log('\n--- 5. Human Review Evaluation & CLNCH Safety Veto ---');
  // "CLNCH can prepare. The human decides."
  // All mutation actions require human decision regardless of any external recommendation.

  const review1 = await jevPolicy.evaluateHumanReviewRequirement('status_change', {
    newStatus: 'submitted',
    opportunityId: 'opp_123',
  });
  assert(review1.requiresReview === true, 'status_change requires human review');
  assert(review1.actionTitle?.includes('status change'), `actionTitle formatted: ${review1.actionTitle}`);
  assert(review1.consequence?.includes('workspace') || review1.consequence?.includes('mutate'), 'Consequence clearly explained');

  const review2 = await jevPolicy.evaluateHumanReviewRequirement('application_step', {
    stepId: 'step_narrative',
    completed: true,
  });
  assert(review2.requiresReview === true, 'application_step requires human review');

  const review3 = await jevPolicy.evaluateHumanReviewRequirement('draft_answer', {
    questionId: 'q_innovation',
    draft: 'Our solution delivers...',
  });
  assert(review3.requiresReview === true, 'draft_answer requires human review');

  const review4 = await jevPolicy.evaluateHumanReviewRequirement('read_context', {
    field: 'eligibility_rules',
  });
  assert(review4.requiresReview === false, 'read_context does NOT require human review (read-only)');

  // -------------------------------------------------------------
  // TEST 6: RESILIENCE & DETERMINISTIC FALLBACK
  // -------------------------------------------------------------
  console.log('\n--- 6. Resilience & Graceful Fallback ---');
  // An unconfigured or network-failing client must fall back smoothly without throwing
  const unconfiguredClient = new JevClient({ apiKey: 'invalid_dummy_key_to_test_fallback', timeoutMs: 500 });
  const fallbackJevPolicy = new JevDecisionPolicy(unconfiguredClient);

  const fallbackIntent = await fallbackJevPolicy.classifyIntent('Do we qualify for this opportunity?', mockContext);
  assert(fallbackIntent.intent === 'eligibility', `Fallback intent classification succeeded: ${fallbackIntent.intent}`);

  const fallbackCap = await fallbackJevPolicy.selectNextCapability('Assess our fit', mockContext);
  assert(fallbackCap.capability === 'assess_fit', `Fallback capability selection succeeded: ${fallbackCap.capability}`);

  const fallbackReview = await fallbackJevPolicy.evaluateHumanReviewRequirement('status_change', {});
  assert(fallbackReview.requiresReview === true, 'Fallback review requirement maintained human review for mutation');

  // -------------------------------------------------------------
  // TEST 7: END-TO-END CLNCH AGENT WITH JEV DECISION POLICY
  // -------------------------------------------------------------
  console.log('\n--- 7. End-to-End ClnchAgent Execution with Jev ---');
  const registry = new ToolRegistry();
  registerAllClnchTools(registry);

  const agentWithJev = new ClnchAgent({
    registry,
    decisionPolicy: jevPolicy,
  });

  assert(agentWithJev.getDecisionPolicy().providerName === 'typesafe-jev-systemone', 'Agent is using Jev decision policy');
  assert(agentWithJev.getRegistry().list().length === 6, 'Agent has all 6 CLNCH tools registered');

  // Case A: Consequential action must trigger Human Approval Gate
  const draftingInput: AgentInput = {
    inquiry: 'Draft our technical innovation proposal for Section 2',
    sessionId: 'sess_e2e_jev',
    userId: 'usr_e2e_jev',
    opportunityContext: mockContext.opportunity,
    conversationHistory: mockContext.conversationHistory,
    currentStage: mockContext.currentStage,
  };

  const draftResult = await agentWithJev.execute(draftingInput);
  assert(draftResult.status === 'WAITING_FOR_APPROVAL', `Consequential drafting triggers WAITING_FOR_APPROVAL (actual: ${draftResult.status})`);
  assert(Boolean(draftResult.pendingApproval), 'Result contains pendingApproval action object');
  assert(draftResult.pendingApproval?.toolName === 'prepare_action', 'Approval is requested for prepare_action tool');
  assert(
    Boolean(draftResult.pendingApproval?.title) &&
      !String(draftResult.pendingApproval?.title).includes('prepare_action'),
    'Approval title uses the prepared draft, not a raw tool name'
  );
  assert((draftResult.steps?.length || 0) >= 2, `Recorded execution steps (count: ${draftResult.steps?.length})`);
  assert(draftResult.steps?.[0]?.status === 'UNDERSTANDING', 'First step was UNDERSTANDING');
  assert(draftResult.steps?.[1]?.status === 'PLANNING', 'Second step was PLANNING');

  // Case B: Read-only contextual inquiry executes safely
  const contextInput: AgentInput = {
    inquiry: 'What are the main details of this Innovate UK Smart Grant?',
    sessionId: 'sess_e2e_jev_read',
    userId: 'usr_e2e_jev',
    opportunityContext: mockContext.opportunity,
    conversationHistory: mockContext.conversationHistory,
    currentStage: mockContext.currentStage,
  };

  const contextResult = await agentWithJev.execute(contextInput);
  assert(
    contextResult.status === 'COMPLETED' || contextResult.status === 'WAITING_FOR_USER',
    `Read-only inquiry completes successfully (actual: ${contextResult.status})`
  );
  assert(contextResult.responseMessage.length > 0, 'Agent generated response output');
  assert(Boolean(contextResult.steps?.some((s) => s.status === 'PLANNING')), 'Execution recorded PLANNING stage');

  // -------------------------------------------------------------
  // SUMMARY
  // -------------------------------------------------------------
  console.log('\n=============================================================');
  console.log(`Step 3 Verification Results: ${passed} passed, ${failed} failed.`);
  console.log('=============================================================');

  process.exit(failed > 0 ? 1 : 0);
}

runStep3Verification().catch((err) => {
  console.error('Unhandled verification error:', err);
  process.exit(1);
});
