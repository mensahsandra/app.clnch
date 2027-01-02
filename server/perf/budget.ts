import { estimateTokens } from './timing.ts';

export const MEMORY_TOKEN_BUDGET = 900;
export const PROFILE_TOKEN_BUDGET = 400;

export interface MemorySnippet {
  title: string;
  content: string;
  sourceName?: string;
  sourceUrl?: string;
}

function scoreSnippet(query: string, snippet: MemorySnippet): number {
  const hay = `${snippet.title} ${snippet.content}`.toLowerCase();
  const terms = query.toLowerCase().split(/[^a-z0-9]+/).filter((term) => term.length > 2);
  if (!terms.length) return 0;
  return terms.reduce((sum, term) => sum + (hay.includes(term) ? 1 : 0), 0);
}

export function selectRelevantMemories(
  query: string,
  memories: MemorySnippet[],
  tokenBudget = MEMORY_TOKEN_BUDGET,
): MemorySnippet[] {
  const ranked = [...memories].sort((a, b) => scoreSnippet(query, b) - scoreSnippet(query, a));
  const selected: MemorySnippet[] = [];
  let used = 0;
  for (const memory of ranked) {
    const content = memory.content.slice(0, 280);
    const cost = estimateTokens(`${memory.title} ${content}`);
    if (used + cost > tokenBudget && selected.length > 0) break;
    selected.push({ ...memory, content });
    used += cost;
    if (selected.length >= 8) break;
  }
  return selected;
}

export function clipProfileText(value: string | undefined, budget = PROFILE_TOKEN_BUDGET): string | undefined {
  if (!value) return value;
  const maxChars = budget * 4;
  return value.length > maxChars ? `${value.slice(0, maxChars)}…` : value;
}
