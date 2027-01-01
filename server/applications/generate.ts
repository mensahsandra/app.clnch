import { completeJsonWithFallback } from '../llm/index.ts';
import { extractJsonObject } from '../llm/json.ts';
import { APPLICATION_PROMPT_VERSION, APPLICATION_SYSTEM_PROMPT, buildApplicationUserPrompt } from './prompt.ts';
import { enforceProvenance, type SourceFact } from './provenance.ts';
import { structuredToHtml, structuredToLatex, type StructuredMaterial } from './latex.ts';

export interface GenerateMaterialInput {
  kind: 'cv' | 'cover_letter';
  reason: string;
  notes?: string;
  opportunityText: string;
  evaluationText?: string;
  facts: SourceFact[];
  baseCv: string;
  reviewComment?: string;
  headingFallback: string;
}

export interface GenerateMaterialResult {
  structured: StructuredMaterial;
  contentTex: string;
  contentHtml: string;
  provenance: Record<string, string[]>;
  needsInput: Array<{ text: string; reason: string }>;
  modelProvider: string;
  modelName: string;
  promptVersion: string;
}

function deterministicDraft(input: GenerateMaterialInput): StructuredMaterial {
  const bullets = input.facts.slice(0, 8).map((fact, index) => ({
    id: `b${index + 1}`,
    text: fact.text,
    sourceIds: [fact.id],
  }));
  return {
    kind: input.kind,
    heading: input.headingFallback,
    sections: [
      {
        id: 'experience',
        title: input.kind === 'cv' ? 'Relevant experience' : 'Why this opportunity',
        bullets: bullets.map(({ id, text }) => ({ id, text })),
      },
    ],
  };
}

export async function generateApplicationMaterial(
  input: GenerateMaterialInput,
): Promise<GenerateMaterialResult> {
  if (!input.reason.trim()) {
    throw new Error('An explicit user reason is required.');
  }

  let proposed: StructuredMaterial | null = null;
  let proposedBullets: Array<{ id: string; text: string; sourceIds: string[] }> = [];
  let extraNeeds: Array<{ text: string; reason: string }> = [];
  let modelProvider = 'deterministic';
  let modelName = 'source-facts';

  try {
    const completion = await completeJsonWithFallback({
      system: APPLICATION_SYSTEM_PROMPT,
      user: buildApplicationUserPrompt({
        kind: input.kind,
        reason: input.reason,
        notes: input.notes || '',
        opportunity: input.opportunityText,
        evaluation: input.evaluationText || '',
        facts: input.facts,
        baseCv: input.baseCv,
        reviewComment: input.reviewComment,
      }),
      schemaName: 'application_material',
      schema: { type: 'object' },
    });
    const parsed = extractJsonObject(completion.text) as {
      heading?: string;
      sections?: Array<{ id?: string; title?: string; bullets?: Array<{ id?: string; text?: string; sourceIds?: string[] }> }>;
      needs_input?: Array<{ text?: string; reason?: string }>;
    };
    proposed = {
      kind: input.kind,
      heading: parsed.heading || input.headingFallback,
      sections: (parsed.sections || []).map((section, sIndex) => ({
        id: section.id || `s${sIndex + 1}`,
        title: section.title || 'Section',
        bullets: (section.bullets || []).map((bullet, bIndex) => ({
          id: bullet.id || `b${sIndex + 1}-${bIndex + 1}`,
          text: bullet.text || '',
        })),
      })),
    };
    proposedBullets = (parsed.sections || []).flatMap((section, sIndex) =>
      (section.bullets || []).map((bullet, bIndex) => ({
        id: bullet.id || `b${sIndex + 1}-${bIndex + 1}`,
        text: bullet.text || '',
        sourceIds: Array.isArray(bullet.sourceIds) ? bullet.sourceIds : [],
      })),
    );
    extraNeeds = (parsed.needs_input || [])
      .filter((item) => item.text)
      .map((item) => ({ text: String(item.text), reason: String(item.reason || 'Needs your input') }));
    modelProvider = completion.provider;
    modelName = completion.model;
  } catch {
    proposed = deterministicDraft(input);
    proposedBullets = input.facts.slice(0, 8).map((fact, index) => ({
      id: `b${index + 1}`,
      text: fact.text,
      sourceIds: [fact.id],
    }));
  }

  const checked = enforceProvenance(proposedBullets, input.facts);
  const acceptedIds = new Set(checked.accepted.map((bullet) => bullet.id));
  const structured: StructuredMaterial = {
    kind: input.kind,
    heading: proposed.heading,
    sections: proposed.sections.map((section) => ({
      ...section,
      bullets: section.bullets.filter((bullet) => acceptedIds.has(bullet.id)),
    })),
  };

  return {
    structured,
    contentTex: structuredToLatex(structured),
    contentHtml: structuredToHtml(structured),
    provenance: checked.provenance,
    needsInput: [...checked.needsInput, ...extraNeeds],
    modelProvider,
    modelName,
    promptVersion: APPLICATION_PROMPT_VERSION,
  };
}

export function canExportFinal(reviewState: string, materialStatus: string): boolean {
  return reviewState === 'accepted' && materialStatus === 'accepted';
}

export function nextReviewState(
  current: string,
  action: 'accept' | 'reject' | 'changes_requested',
): string {
  if (current !== 'pending' && current !== 'changes_requested') {
    throw new Error(`Cannot review a revision in state ${current}.`);
  }
  if (action === 'accept') return 'accepted';
  if (action === 'reject') return 'rejected';
  return 'changes_requested';
}
