import { ToolRegistry } from './registry';
import { AgentState } from './state';
import { ClnchAgent } from './agent';
import type { ToolDefinition } from './types';

async function runVerification() {
  console.log('--- CLNCH Phase 3B Step 1 Foundation Verification ---');
  let testsPassed = 0;
  let testsTotal = 0;

  function assert(condition: boolean, name: string) {
    testsTotal++;
    if (condition) {
      console.log(`[PASS] ${name}`);
      testsPassed++;
    } else {
      console.error(`[FAIL] ${name}`);
      process.exitCode = 1;
    }
  }

  // 1. Tool Registry: Registration & Discovery
  const registry = new ToolRegistry();
  const sampleTool: ToolDefinition<{ targetUrl: string; depth?: number }> = {
    name: 'test_sample_tool',
    description: 'Sample test tool for verification',
    schema: {
      fields: {
        targetUrl: { type: 'string', description: 'Target URL to process', required: true },
        depth: { type: 'number', description: 'Crawl depth', required: false },
      },
    },
    security: {
      requiresAuth: false,
      isMutation: false,
      requiresApproval: false,
    },
    execute: async (input) => ({
      success: true,
      data: { processed: input.targetUrl, depth: input.depth || 1 },
    }),
  };

  registry.register(sampleTool);
  assert(registry.has('test_sample_tool'), 'Registry registers and finds tool by name');
  assert(registry.get('test_sample_tool')?.name === 'test_sample_tool', 'Registry retrieves correct tool definition');

  // 2. Safe Failure on Invalid Tool Name
  const invalidResult = await registry.execute('non_existent_tool', {}, {
    sessionId: 'test_sess',
    conversationHistory: [],
    currentStage: 'inquiry',
    metadata: {},
  });
  assert(!invalidResult.success && invalidResult.error?.includes('not found'), 'Executing non-existent tool fails safely without throwing');

  // 3. Tool Input Validation: Required field
  const missingFieldValidation = registry.validateInput('test_sample_tool', {});
  assert(!missingFieldValidation.valid && missingFieldValidation.error?.includes('Missing required field "targetUrl"'), 'Enforces required field validation');

  // 4. Tool Input Validation: Type mismatch
  const typeMismatchValidation = registry.validateInput('test_sample_tool', { targetUrl: 12345 as any });
  assert(!typeMismatchValidation.valid && typeMismatchValidation.error?.includes('Invalid type'), 'Enforces schema type checking');

  // 5. Tool Input Validation: Valid input
  const validCheck = registry.validateInput('test_sample_tool', { targetUrl: 'https://example.com' });
  assert(validCheck.valid, 'Accepts valid input conforming to schema');

  // 6. Tool Execution
  const execResult = await registry.execute('test_sample_tool', { targetUrl: 'https://clnch.app', depth: 2 }, {
    sessionId: 'test_sess',
    conversationHistory: [],
    currentStage: 'inquiry',
    metadata: {},
  });
  assert(execResult.success && (execResult.data as any).processed === 'https://clnch.app', 'Executes tool and returns structured result');

  // 7. Security: Mutation & Human Approval Gate
  const mutationTool: ToolDefinition<{ status: string }> = {
    name: 'test_mutation_tool',
    description: 'Mutation test tool requiring approval',
    schema: {
      fields: {
        status: { type: 'string', description: 'New status', required: true },
      },
    },
    security: {
      requiresAuth: true,
      isMutation: true,
      requiresApproval: true,
      consequence: 'Changes status to submitted in database',
    },
    execute: async () => ({ success: true }),
  };
  registry.register(mutationTool);
  assert(registry.get('test_mutation_tool')?.security.requiresApproval === true, 'Accurately records mutation and human approval requirement metadata');

  // 8. Agent State Transitions & Serialization
  const state = new AgentState({ inquiry: 'Tell me about the Rhodes Scholarship' });
  assert(state.status === 'IDLE', 'Initial state is IDLE');
  state.transitionTo('UNDERSTANDING', 'Parsing prompt');
  assert(state.status === 'UNDERSTANDING', 'Transitions to UNDERSTANDING');
  state.transitionTo('PLANNING', 'Formulating capability choice');
  assert(state.status === 'PLANNING', 'Transitions to PLANNING');
  
  const approvalAction = {
    id: 'act_123',
    toolName: 'test_mutation_tool',
    title: 'Submit Application',
    description: 'Submit draft to portal',
    consequence: 'Application will be permanently submitted',
    targetPayload: { status: 'submitted' },
    createdAt: new Date().toISOString(),
  };
  state.requireHumanApproval(approvalAction);
  assert(state.status === 'WAITING_FOR_APPROVAL', 'State machine enters WAITING_FOR_APPROVAL');
  
  const serialized = state.toResult();
  assert(serialized.requiresHumanApproval === true, 'Public result flags requiresHumanApproval = true');
  assert(serialized.pendingApproval?.title === 'Submit Application', 'Public result includes pending approval action');
  assert(!('scratchpad' in (serialized as any)), 'No private scratchpad exposed in client result');

  // 9. Agent Instantiation
  const agent = new ClnchAgent({ registry });
  assert(agent.getRegistry().has('test_sample_tool'), 'Agent correctly initializes with ToolRegistry');
  assert(agent.getDecisionPolicy().isConfigured, 'Agent initializes with decision boundary policy');

  console.log(`\nVerification Summary: ${testsPassed}/${testsTotal} assertions passed.`);
  if (testsPassed === testsTotal) {
    console.log('STEP 1 AGENT FOUNDATION VERIFICATION: SUCCESS');
  }
}

runVerification().catch((err) => {
  console.error('Verification failed with error:', err);
  process.exit(1);
});
