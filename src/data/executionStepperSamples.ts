import type { ExecutionScenario, ExecutionStep } from '../types/executionStepper';

export const CLNCH_EXECUTION_SCENARIOS: ExecutionScenario[] = [
  {
    id: 'found-to-filed-erasmus',
    title: 'EIT & Erasmus Master Programme Pipeline',
    subtitle: 'From source discovery through profile fit verification and tailored drafting',
    steps: [
      {
        id: 'step-discover',
        label: 'Scan target sources for opportunities',
        status: 'completed',
        durationMs: 13_400,
        details: {
          toolOrModel: 'Cly Web Retriever · Gemini 2.5 Flash',
          timestamp: '09:14:08 UTC',
          summary:
            'Scanned 3 configured academic consortia portals and extracted two open master admissions tracks with active 2026 intakes.',
          sources: [
            {
              label: 'EIT Urban Mobility Master School Admissions',
              url: 'https://masterschool.eiturbanmobility.eu/',
              note: 'HTTP 200 · Verified intake dates',
            },
            {
              label: 'CoDaS Erasmus Mundus Joint Master Programme',
              url: 'https://www.unite-codas-master.eu/',
              note: 'HTTP 200 · Consortium scholarship terms parsed',
            },
          ],
          extractedFields: [
            { label: 'Programmes found', value: '2 active tracks' },
            { label: 'Intake window', value: 'Autumn 2026' },
            { label: 'Domain classification', value: 'Academic & Graduate Studies' },
          ],
          confidenceNote: 'High grounding confidence (96%) — live HTML and PDF prospectus matched.',
          rawTrace: {
            retriever: 'web_fetch_v2',
            urlsChecked: 3,
            http200: 3,
            extractedRecords: ['eit-urban-mobility-2026', 'codas-erasmus-2026'],
            latencyMs: 13400,
          },
        },
        children: [
          {
            id: 'step-discover-parse',
            label: 'Extract tuition, deadlines, and mobility tracks',
            status: 'completed',
            durationMs: 4_800,
            details: {
              toolOrModel: 'Structured HTML Parser',
              timestamp: '09:14:12 UTC',
              summary:
                'Parsed application round cutoffs, entry/exit university mobility pairings, and Erasmus Mundus scholarship coverage.',
              extractedFields: [
                { label: 'Round 1 deadline', value: 'Jan 31, 2026' },
                { label: 'Scholarship coverage', value: 'Full tuition + EUR 1,400/mo stipend' },
              ],
              confidenceNote: 'Verified directly against official consortium admissions table.',
              rawTrace: 'parser.extract({ fields: ["deadline", "tuition", "mobility_partners"] }) -> 2 matches',
            },
          },
          {
            id: 'step-discover-dedup',
            label: 'Deduplicate against previously saved captures',
            status: 'skipped',
            durationMs: 900,
            details: {
              toolOrModel: 'Capture Memory Index',
              timestamp: '09:14:17 UTC',
              summary:
                'Skipped merge step because neither consortium URL existed in your active captures library.',
              confidenceNote: 'No duplicate signatures detected.',
              rawTrace: { matchedIds: [], action: 'skipped_merge' },
            },
          },
        ],
      },
      {
        id: 'step-eligibility',
        label: 'Verify eligibility against profile context',
        status: 'needs_review',
        durationMs: 27_200,
        details: {
          toolOrModel: 'Cly Fit Evaluator · Profile + CV Context',
          timestamp: '09:14:44 UTC',
          summary:
            'Your engineering degree and grid digitisation experience match the technical prerequisites, but two application documents still need confirmation.',
          sources: [
            {
              label: 'Uploaded CV · Sandra Mensah (2025)',
              note: 'BSc background + Beacon Power Services experience',
            },
            {
              label: 'EIT Urban Mobility Admission Criteria',
              url: 'https://masterschool.eiturbanmobility.eu/admissions/',
              note: 'Language & referee requirements',
            },
          ],
          extractedFields: [
            { label: 'Degree match', value: 'Meets STEM bachelor prerequisite' },
            { label: 'Work relevance', value: 'Grid digitisation & infrastructure data' },
            { label: 'English proficiency', value: 'Needs verified certificate or waiver' },
          ],
          conflictsOrMissing: [
            'Missing official IELTS/TOEFL score or medium-of-instruction letter in your profile notes.',
            'Consortium requires 2 academic or employer referee email addresses prior to Round 1 lock.',
          ],
          confidenceNote:
            'Moderate-high fit (82%) — strong technical alignment, pending verification of language proof.',
          gapsToWatch: [
            'Confirm whether your undergraduate university issues an English-medium attestation letter.',
            'Request signed transcript copy with grading scale conversion.',
          ],
          rawTrace: {
            fitRating: 'strong_with_gaps',
            score: 0.82,
            missingEvidence: ['english_proficiency_proof', 'referee_contacts'],
          },
        },
        children: [
          {
            id: 'step-elig-degree',
            label: 'Check academic degree and prerequisite coursework',
            status: 'completed',
            durationMs: 8_100,
            details: {
              toolOrModel: 'Profile Education Matcher',
              timestamp: '09:14:26 UTC',
              summary:
                'Confirmed your completed bachelor credentials satisfy quantitative and computing prerequisites for both tracks.',
              extractedFields: [
                { label: 'Degree requirement', value: 'Satisfied (180+ ECTS equivalent)' },
              ],
              confidenceNote: 'Direct match from uploaded CV education section.',
            },
          },
          {
            id: 'step-elig-docs',
            label: 'Flag missing language proof and referee contacts',
            status: 'needs_review',
            durationMs: 11_600,
            details: {
              toolOrModel: 'Requirement Gap Checker',
              timestamp: '09:14:38 UTC',
              summary:
                'Detected no English test certificate or medium-of-instruction PDF stored in CLNCH Knowledge.',
              conflictsOrMissing: [
                'Application portal blocks final submission without English proficiency proof.',
              ],
              gapsToWatch: [
                'Upload medium-of-instruction letter or TOEFL/IELTS score under Profile -> Knowledge.',
              ],
            },
          },
        ],
      },
      {
        id: 'step-draft',
        label: 'Draft tailored application responses',
        status: 'completed',
        durationMs: 67_000,
        details: {
          toolOrModel: 'Cly Application Drafter · Grounded Voice',
          timestamp: '09:15:51 UTC',
          summary:
            'Generated a 480-word motivation letter draft connecting your national grid digitisation work to urban mobility data systems.',
          sources: [
            {
              label: 'Beacon Power Services · Field Customer Asset Data Dispatcher',
              note: 'Cited infrastructure reconciliation metrics',
            },
            {
              label: 'Electricity Company of Ghana · IT Support Specialist',
              note: 'Cited systems reliability background',
            },
          ],
          extractedFields: [
            { label: 'Word count', value: '482 / 500 max words' },
            { label: 'Tone calibration', value: 'Direct, evidence-led' },
            { label: 'Saved artifact', value: 'Motivation Letter v1' },
          ],
          confidenceNote:
            'All claims strictly grounded in your uploaded CV; zero unverified credentials added.',
          gapsToWatch: [
            'Insert 1 concrete sentence explaining your preferred first-year entry university.',
          ],
          rawTrace: {
            artifactId: 'art_motivation_v1',
            wordCount: 482,
            groundedClaims: 6,
            unverifiedClaims: 0,
          },
        },
        children: [
          {
            id: 'step-draft-outline',
            label: 'Map career projects to consortium research themes',
            status: 'completed',
            durationMs: 19_000,
            details: {
              toolOrModel: 'Context Alignment Planner',
              timestamp: '09:15:03 UTC',
              summary:
                'Mapped your grid infrastructure reconciliation and incident triage background to smart urban energy and transit analytics.',
              extractedFields: [{ label: 'Themes linked', value: '3 core competencies' }],
            },
          },
          {
            id: 'step-draft-checklist',
            label: 'Assemble submission checklist and next steps',
            status: 'completed',
            durationMs: 14_200,
            details: {
              toolOrModel: 'Checklist Builder',
              timestamp: '09:15:51 UTC',
              summary:
                'Created a 6-item pre-filing checklist covering transcript verification, language waiver, and referee reminders.',
              extractedFields: [{ label: 'Checklist items', value: '6 tasks queued' }],
            },
          },
        ],
      },
    ],
  },
  {
    id: 'grant-capture-triage',
    title: 'Ben Abrahams Microgrant Triage',
    subtitle: 'Rapid capture check, funding fit review, and pitch summary preparation',
    steps: [
      {
        id: 'grant-fetch',
        label: 'Retrieve grant brief and eligibility rules',
        status: 'completed',
        durationMs: 6_200,
        details: {
          toolOrModel: 'Cly Page Reader',
          timestamp: '10:02:11 UTC',
          summary:
            'Retrieved grant overview, target builder criteria, and fast-turnaround application questions.',
          sources: [
            {
              label: 'Ben Abrahams Grant Call',
              note: 'Captured page snapshot stored',
            },
          ],
          extractedFields: [
            { label: 'Domain', value: 'Funding & Grants' },
            { label: 'Format', value: 'Short-form project pitch' },
          ],
          confidenceNote: 'High confidence (92%) — direct page extraction.',
        },
      },
      {
        id: 'grant-goal-check',
        label: 'Check active goals for funding alignment',
        status: 'needs_review',
        durationMs: 3_100,
        details: {
          toolOrModel: 'Goal Domain Classifier',
          timestamp: '10:02:14 UTC',
          summary:
            'Classified capture as Funding & Grants, which is not covered by your current Career Search goal.',
          conflictsOrMissing: [
            'Kept unlinked from Career Search so your active goals stay accurate.',
          ],
          gapsToWatch: [
            'Accept CLNCH recommendation in chat to create a dedicated Funding & Grants goal if pursuing microgrants.',
          ],
        },
      },
      {
        id: 'grant-verify-budget',
        label: 'Validate project budget breakdown against cap',
        status: 'failed',
        durationMs: 4_500,
        details: {
          toolOrModel: 'Budget Constraint Validator',
          timestamp: '10:02:19 UTC',
          summary:
            'Could not verify milestone budget because no project cost table or scope note was attached to this capture.',
          conflictsOrMissing: [
            'No milestone budget or hardware/compute breakdown provided in capture notes.',
          ],
          gapsToWatch: [
            'Add a 3-line milestone budget in "Why you saved this" before drafting the final pitch.',
          ],
          rawTrace: { error: 'MISSING_BUDGET_CONTEXT', recoverable: true },
        },
      },
      {
        id: 'grant-draft-pitch',
        label: 'Prepare concise 150-word project pitch draft',
        status: 'queued',
        durationMs: 0,
        details: {
          toolOrModel: 'Cly Grant Drafter',
          timestamp: 'Pending',
          summary:
            'Queued to draft a concise project pitch once budget milestones and goal linking are confirmed.',
        },
      },
    ],
  },
];

export function buildSessionExecutionSteps(params: {
  isTyping: boolean;
  progressLabel?: string | null;
  hasUrl: boolean;
  hasUnderstanding: boolean;
  hasAssessment: boolean;
  hasArtifacts: boolean;
  hasPreparedAction: boolean;
  sourceUrl?: string;
  title?: string;
  organization?: string;
  fitRating?: string;
  missingCriteria?: string[];
  matchingCriteria?: string[];
  summary?: string;
  artifactsCount?: number;
}): ExecutionStep[] {
  const {
    isTyping,
    progressLabel,
    hasUrl,
    hasUnderstanding,
    hasAssessment,
    hasArtifacts,
    hasPreparedAction,
    sourceUrl,
    title,
    organization,
    fitRating,
    missingCriteria = [],
    matchingCriteria = [],
    summary,
    artifactsCount = 0,
  } = params;

  const steps: ExecutionStep[] = [];
  const nowStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

  if (hasUrl || hasUnderstanding) {
    steps.push({
      id: 'chat-step-capture',
      label: hasUrl
        ? 'Retrieve source page and extract key details'
        : 'Parse inquiry context and identify target focus',
      status: !hasUnderstanding && isTyping ? 'running' : 'completed',
      durationMs: !hasUnderstanding && isTyping ? 2_000 : 8_400,
      details: {
        toolOrModel: hasUrl ? 'Cly Web Verifier' : 'Cly Context Parser',
        timestamp: nowStr,
        summary:
          summary ||
          (title
            ? `Extracted structured context for "${title}"${organization ? ` from ${organization}` : ''}.`
            : 'Analyzing source structure and requirements.'),
        sources: sourceUrl
          ? [{ label: organization || title || 'Captured source', url: sourceUrl }]
          : undefined,
        extractedFields: [
          ...(title ? [{ label: 'Title', value: title }] : []),
          ...(organization ? [{ label: 'Organization', value: organization }] : []),
        ],
      },
    });
  }

  if (hasAssessment || (isTyping && hasUnderstanding)) {
    const hasGaps = missingCriteria.length > 0;
    steps.push({
      id: 'chat-step-assess',
      label: 'Verify eligibility against profile context',
      status:
        isTyping && !hasAssessment
          ? 'running'
          : hasAssessment
            ? hasGaps
              ? 'needs_review'
              : 'completed'
            : 'queued',
      durationMs: hasAssessment ? 14_200 : 3_000,
      details: {
        toolOrModel: 'Cly Fit Evaluator · Profile + CV',
        timestamp: nowStr,
        summary: hasAssessment
          ? `Fit assessment completed with rating "${(fitRating || 'moderate').toUpperCase()}".`
          : 'Comparing opportunity requirements against your education, experience, and location.',
        extractedFields:
          matchingCriteria.length > 0
            ? [{ label: 'Matched criteria', value: `${matchingCriteria.length} confirmed` }]
            : undefined,
        conflictsOrMissing: missingCriteria.slice(0, 3),
        gapsToWatch: hasGaps ? missingCriteria.slice(0, 3) : undefined,
      },
    });
  }

  if (hasArtifacts || hasPreparedAction) {
    steps.push({
      id: 'chat-step-prepare',
      label: hasPreparedAction
        ? 'Prepare filing status update for human approval'
        : 'Draft tailored application materials',
      status: 'completed',
      durationMs: 18_600,
      details: {
        toolOrModel: 'Cly Application Workspace',
        timestamp: nowStr,
        summary: hasPreparedAction
          ? 'Prepared workspace status transition and saved application artifacts for review.'
          : `Generated ${artifactsCount || 1} workspace artifact(s) grounded in your profile.`,
        extractedFields: [
          { label: 'Artifacts ready', value: `${artifactsCount || 1}` },
        ],
      },
    });
  }

  if (steps.length === 0 && isTyping) {
    steps.push({
      id: 'chat-step-live',
      label: (progressLabel || 'Analyze prompt and workspace context').replace(/…$/, ''),
      status: 'running',
      durationMs: 1_000,
      details: {
        toolOrModel: 'Cly Assistant',
        timestamp: nowStr,
        summary: 'Reading your message along with active profile and memory context.',
      },
    });
  }

  return steps;
}
