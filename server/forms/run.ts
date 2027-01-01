import type { UserProfileContext } from '../context-builder.ts';
import { completeJsonWithFallback } from '../llm/index.ts';
import { extractJsonObject } from '../llm/json.ts';
import { buildProfileSummary } from '../evaluation/prompt.ts';
import { formatRecalledContext, type MemorySearchHit } from '../memory/types.ts';
import { FORM_DRAFT_SYSTEM_PROMPT, buildFormDraftUserPrompt } from './prompt.ts';
import {
  FORM_DRAFT_JSON_SCHEMA,
  FormDraftSchemaError,
  parseFormDrafts,
  type FormDraft,
  type FormFieldInput,
} from './schema.ts';

export interface RunFormDraftInput {
  fields: FormFieldInput[];
  rawThoughts: string;
  pageText: string;
  sourceUrl?: string;
  userProfile?: UserProfileContext;
  confirmedMemories?: string[];
  recalledContext?: MemorySearchHit[];
  savedItems?: string[];
  acceptedEvaluation?: string;
}

export interface RunFormDraftResult {
  drafts: FormDraft[];
  modelProvider: string;
  modelName: string;
}

export async function runFormDraft(input: RunFormDraftInput): Promise<RunFormDraftResult> {
  if (!input.fields.length) {
    throw new FormDraftSchemaError('At least one form field is required.');
  }

  const userPrompt = buildFormDraftUserPrompt({
    fieldsJson: JSON.stringify(input.fields, null, 2),
    rawThoughts: input.rawThoughts,
    pageText: input.pageText,
    sourceUrl: input.sourceUrl,
    profileSummary: buildProfileSummary(input.userProfile),
    memories: (input.confirmedMemories || []).map((item) => `- ${item}`).join('\n'),
    recalledContext: formatRecalledContext(input.recalledContext || []),
    items: (input.savedItems || []).map((item) => `- ${item}`).join('\n'),
    evaluation: input.acceptedEvaluation || 'not stated',
  });

  const completion = await completeJsonWithFallback({
    system: FORM_DRAFT_SYSTEM_PROMPT,
    user: userPrompt,
    schemaName: 'form_draft',
    schema: FORM_DRAFT_JSON_SCHEMA as unknown as Record<string, unknown>,
  });

  const drafts = parseFormDrafts(extractJsonObject(completion.text), input.fields, input.rawThoughts);
  return {
    drafts,
    modelProvider: completion.provider,
    modelName: completion.model,
  };
}
