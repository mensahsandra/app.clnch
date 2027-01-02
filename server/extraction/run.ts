import { completeJsonWithFallback } from '../llm/index.ts';
import { extractJsonObject } from '../llm/json.ts';
import { EXTRACTION_SYSTEM_PROMPT, buildExtractionUserPrompt } from './prompt.ts';
import {
  EXTRACTION_JSON_SCHEMA,
  ExtractionSchemaError,
  parseOpportunityExtraction,
  type OpportunityExtraction,
} from './schema.ts';

export interface RunExtractionInput {
  text: string;
  sourceUrl?: string;
}

export interface RunExtractionResult {
  extraction: OpportunityExtraction;
  modelProvider: string;
  modelName: string;
}

export async function runOpportunityExtraction(input: RunExtractionInput): Promise<RunExtractionResult> {
  const text = input.text.trim();
  if (!text) {
    throw new ExtractionSchemaError('Opportunity text is required. Paste the post if the URL could not be fetched.');
  }

  const completion = await completeJsonWithFallback(
    {
      system: EXTRACTION_SYSTEM_PROMPT,
      user: buildExtractionUserPrompt({ text: text.slice(0, 24_000), sourceUrl: input.sourceUrl }),
      schemaName: 'opportunity_extraction',
      schema: EXTRACTION_JSON_SCHEMA as unknown as Record<string, unknown>,
    },
    {
      task: 'extraction',
      validate: (raw) => {
        parseOpportunityExtraction(extractJsonObject(raw), text);
      },
    },
  );

  return {
    extraction: parseOpportunityExtraction(extractJsonObject(completion.text), text),
    modelProvider: completion.provider,
    modelName: completion.model,
  };
}
