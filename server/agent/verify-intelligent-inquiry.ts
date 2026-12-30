import { ClnchAgent } from './agent';
import { ToolRegistry } from './registry';
import { registerAllClnchTools } from './tools';
import { JevDecisionPolicy } from './jev-decision-policy';
import { DeterministicRuleDecisionPolicy } from './decision-boundary';
import {
  deriveHumanConversationTitle,
  generateContextualSuggestedActions,
  buildNaturalInitialResponse,
} from './inquiry-context';
import type { ContentUnderstanding, ProgressEvent } from './types';

let totalTests = 0;
let passedTests = 0;
let failedTests = 0;

function assert(condition: boolean, testName: string, details?: string) {
  totalTests++;
  if (condition) {
    passedTests++;
    console.log(`  ✓ PASS: ${testName}`);
  } else {
    failedTests++;
    console.error(`  ✗ FAIL: ${testName}${details ? ` -> ${details}` : ''}`);
  }
}

export async function runStep4Verification() {
  console.log('====================================================');
  console.log('PHASE 3B — STEP 4 VERIFICATION SUITE');
  console.log('INTELLIGENT INQUIRY LOOP, CONTEXTUAL ACTIONS & ARTIFACTS');
  console.log('====================================================\n');

  const registry = new ToolRegistry();
  registerAllClnchTools(registry);
  const decisionPolicy = new JevDecisionPolicy();
  const agent = new ClnchAgent({ registry, decisionPolicy });

  // ----------------------------------------------------
  // TEST SECTION 1: Context Type Detection & Non-Opportunity Understanding
  // ----------------------------------------------------
  console.log('SECTION 1: Context Type Detection (Non-Opportunity vs Opportunity)');

  const portfolioSample = {
    title: 'Artemis Vance — Selected Works & Design Portfolio',
    text: 'Selected works, brand identities, and design engineering projects by Artemis Vance. Case studies include Fintech Design System and Neural Interface UI.',
    url: 'https://artemisvance.design/works',
    siteName: 'Artemis Vance',
  };

  const paperSample = {
    title: 'Attention Is All You Need',
    text: 'Abstract: The dominant sequence transduction models are based on complex recurrent or convolutional neural networks. We propose the Transformer, a model architecture eschewing recurrence. References and methodology included. arXiv:1706.03762',
    url: 'https://arxiv.org/abs/1706.03762',
    siteName: 'arXiv',
  };

  const companySample = {
    title: 'DeepMind — Research, Solutions & Technology',
    text: 'About us: DeepMind is a team of scientists, engineers, and researchers working to solve intelligence to advance science and benefit humanity. Our services, mission, and leadership.',
    url: 'https://deepmind.google/about',
    siteName: 'DeepMind',
  };

  const scholarshipSample = {
    title: 'Gates Cambridge Scholarship 2026',
    text: 'Full academic scholarship covering tuition fees, maintenance allowance, and travel for postgraduate study at Cambridge. Academic eligibility, GPA 3.8+, transcripts required. Deadline: October 15, 2026.',
    url: 'https://gatescambridge.org/apply',
    siteName: 'Gates Cambridge',
  };

  const jobSample = {
    title: 'Senior AI Research Engineer',
    text: 'Responsibilities include designing diffusion models and transformer pipelines. Qualifications: PhD or MS in Computer Science, 4+ years PyTorch experience. Competitive salary and benefits. Apply now.',
    url: 'https://careers.anthropic.com/jobs/ai-researcher',
    siteName: 'Anthropic Careers',
  };

  const portfolioUnderstanding = await decisionPolicy.classifyContent(portfolioSample);
  assert(portfolioUnderstanding.category === 'portfolio', 'Detects portfolio content category', `Got: ${portfolioUnderstanding.category}`);
  assert(portfolioUnderstanding.isOpportunity === false, 'Portfolio is NOT treated as an opportunity', `isOpportunity=${portfolioUnderstanding.isOpportunity}`);

  const paperUnderstanding = await decisionPolicy.classifyContent(paperSample);
  assert(paperUnderstanding.category === 'research_paper', 'Detects research paper category', `Got: ${paperUnderstanding.category}`);
  assert(paperUnderstanding.isOpportunity === false, 'Research paper is NOT treated as an opportunity');

  const companyUnderstanding = await decisionPolicy.classifyContent(companySample);
  assert(companyUnderstanding.category === 'company', 'Detects company webpage category');
  assert(companyUnderstanding.isOpportunity === false, 'Company page is NOT treated as an opportunity');

  const scholarshipUnderstanding = await decisionPolicy.classifyContent(scholarshipSample);
  assert(scholarshipUnderstanding.category === 'scholarship', 'Detects scholarship category');
  assert(scholarshipUnderstanding.isOpportunity === true, 'Scholarship IS recognized as an actionable opportunity');

  const jobUnderstanding = await decisionPolicy.classifyContent(jobSample);
  assert(jobUnderstanding.category === 'job', 'Detects job listing category');
  assert(jobUnderstanding.isOpportunity === true, 'Job listing IS recognized as an actionable opportunity');

  // ----------------------------------------------------
  // TEST SECTION 2: Dynamic Conversation Titles
  // ----------------------------------------------------
  console.log('\nSECTION 2: Dynamic Human-Readable Conversation Titles');

  const titlePortfolio = deriveHumanConversationTitle(portfolioUnderstanding, 'https://artemisvance.design/works');
  assert(!titlePortfolio.startsWith('http'), 'Conversation title does not output raw URL', `Got: "${titlePortfolio}"`);
  assert(!titlePortfolio.includes('INQUIRY') && !titlePortfolio.includes('ASSESS'), 'Conversation title does not leak internal state machine strings');
  assert(titlePortfolio.includes('Artemis') || titlePortfolio.includes('Works') || titlePortfolio.includes('Portfolio'), 'Title captures meaningful identity');

  const titlePaper = deriveHumanConversationTitle(paperUnderstanding, 'https://arxiv.org/abs/1706.03762');
  assert(titlePaper.includes('Attention') || titlePaper.includes('Paper'), 'Research paper title reflects paper name');

  const titleScholarship = deriveHumanConversationTitle(scholarshipUnderstanding, 'Is this scholarship worth applying for?');
  assert(titleScholarship.includes('Gates') || titleScholarship.includes('Scholarship'), 'Scholarship title reflects opportunity name');

  // ----------------------------------------------------
  // TEST SECTION 3: Contextual Suggested Actions
  // ----------------------------------------------------
  console.log('\nSECTION 3: Contextual Suggested Actions (Tailored by Domain)');

  const portfolioActions = generateContextualSuggestedActions(portfolioUnderstanding);
  assert(portfolioActions.length > 0, 'Portfolio produces suggested actions');
  assert(portfolioActions.some((a) => a.label.includes('Explore') || a.label.includes('Summarize') || a.label.includes('Tell me')), 'Portfolio actions focus on projects/background');
  assert(!portfolioActions.some((a) => a.label === 'Check eligibility' || a.label === 'Prepare application'), 'Portfolio actions do NOT include generic application/eligibility buttons');

  const paperActions = generateContextualSuggestedActions(paperUnderstanding);
  assert(paperActions.some((a) => a.label.includes('Explain') || a.label.includes('methodology')), 'Paper actions focus on simple explanation and methodology');
  assert(!paperActions.some((a) => a.label === 'Check eligibility'), 'Paper actions do NOT force eligibility check');

  const scholarshipActions = generateContextualSuggestedActions(scholarshipUnderstanding);
  assert(scholarshipActions.some((a) => a.label.includes('eligibility') || a.label.includes('deadline')), 'Scholarship actions suggest eligibility and deadlines');

  const jobActions = generateContextualSuggestedActions(jobUnderstanding);
  assert(jobActions.some((a) => a.label.includes('experience') || a.label.includes('requirements')), 'Job actions suggest comparing experience and explaining requirements');

  // ----------------------------------------------------
  // TEST SECTION 4: Natural Initial Conversational Responses
  // ----------------------------------------------------
  console.log('\nSECTION 4: Natural Conversational Initial Responses');

  const portfolioResponse = buildNaturalInitialResponse(portfolioUnderstanding, portfolioSample.text);
  assert(portfolioResponse.includes('portfolio') || portfolioResponse.includes('Artemis') || portfolioResponse.includes('projects'), 'Portfolio response reflects portfolio nature', `Got: "${portfolioResponse}"`);
  assert(!portfolioResponse.includes('### **Summary**'), 'Response does not dump rigid robotic markdown headers');
  assert(!portfolioResponse.includes('Deadline: —'), 'Response does not fabricate missing deadline');

  const paperResponse = buildNaturalInitialResponse(paperUnderstanding, paperSample.text);
  assert(paperResponse.includes('paper') || paperResponse.includes('Attention'), 'Paper response acknowledges research paper');

  // ----------------------------------------------------
  // TEST SECTION 5: Natural Progress Events Reporting
  // ----------------------------------------------------
  console.log('\nSECTION 5: Natural Progress Events Reporting');

  const progressReceived: ProgressEvent[] = [];
  const progressCallback = (event: ProgressEvent) => {
    progressReceived.push(event);
  };

  const progressTestResult = await agent.execute({
    inquiry: 'Is the Thiel Fellowship open for applicants under 22?',
    onProgress: progressCallback,
  });

  assert(progressReceived.length > 0, 'Progress events emitted during execution');
  assert(!progressReceived.some((p) => p.statusText.includes('retrieve_web') || p.statusText.includes('assess_fit')), 'Progress events do NOT expose raw internal tool names');
  assert(progressReceived.some((p) => p.statusText.includes('Understanding') || p.statusText.includes('Evaluating') || p.statusText.includes('Synthesizing')), 'Progress events use natural human-readable phrases');

  // ----------------------------------------------------
  // TEST SECTION 6: End-to-End Inquiry Loop with Artifacts
  // ----------------------------------------------------
  console.log('\nSECTION 6: End-to-End Inquiry Loop & Artifact Extraction');

  const portfolioResult = await agent.execute({
    inquiry: 'https://artemisvance.design/works',
    userId: 'usr_inquiry_verify',
  });

  const retrieved = Boolean(portfolioResult.artifacts?.some((artifact) => artifact.metadata?.retrieved === true));
  if (!retrieved) {
    assert(
      portfolioResult.status === 'COMPLETED' || portfolioResult.status === 'FAILED',
      'Unretrieved URL inquiry completes honestly'
    );
    assert(
      /could not retrieve the live page/i.test(
        `${portfolioResult.responseMessage || ''} ${portfolioResult.error || ''}`
      ),
      'Unretrieved URL does not invent page facts'
    );
  } else {
    assert(portfolioResult.status === 'COMPLETED', 'Portfolio URL execution completed successfully');
    assert(Boolean(portfolioResult.conversationTitle), 'Result includes human conversation title', `Title: ${portfolioResult.conversationTitle}`);
    assert(Boolean(portfolioResult.contentUnderstanding), 'Result includes contentUnderstanding');
    assert(portfolioResult.contentUnderstanding?.isOpportunity === false, 'Result correctly marks isOpportunity as false');
    assert(Boolean(portfolioResult.artifacts && portfolioResult.artifacts.length >= 1), 'Artifacts created for sources');
    const sourceArtifact = portfolioResult.artifacts?.find((a) => a.category === 'sources');
    assert(Boolean(sourceArtifact), 'Sources artifact present with URL');
  }

  // ----------------------------------------------------
  // TEST SECTION 7: Human Approval Gate on Action Preparation
  // ----------------------------------------------------
  console.log('\nSECTION 7: Human Approval Gate Preserved in Step 4');

  const prepareResult = await agent.execute({
    inquiry: 'Please draft my application statement for this opportunity',
    userId: 'usr_inquiry_verify',
    opportunityContext: {
      title: 'Thiel Fellowship 2026',
      org: 'Thiel Foundation',
      category: 'fellowship',
    },
  });

  assert(prepareResult.status === 'WAITING_FOR_APPROVAL', 'Consequential preparation requires human approval');
  assert(Boolean(prepareResult.pendingApproval), 'Pending approval action object returned');
  assert(Boolean(prepareResult.artifacts?.some((a) => a.category === 'drafts')), 'Draft artifact produced for human review');

  // Summary
  console.log('\n====================================================');
  console.log(`TOTAL TESTS: ${totalTests} | PASSED: ${passedTests} | FAILED: ${failedTests}`);
  console.log('====================================================');

  if (failedTests > 0) {
    throw new Error(`Step 4 verification failed with ${failedTests} failed test(s).`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  runStep4Verification().catch((err) => {
    console.error('Step 4 verification execution failed:', err);
    process.exit(1);
  });
}
