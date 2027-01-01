export interface SourceFact {
  id: string;
  text: string;
}

export interface ProposedBullet {
  id: string;
  text: string;
  sourceIds: string[];
}

export interface ProvenanceResult {
  accepted: ProposedBullet[];
  needsInput: Array<{ text: string; reason: string }>;
  provenance: Record<string, string[]>;
}

function normalize(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function factSupportsBullet(bullet: string, fact: string): boolean {
  const bulletNorm = normalize(bullet);
  const factNorm = normalize(fact);
  if (!bulletNorm || !factNorm) return false;
  if (bulletNorm.includes(factNorm) || factNorm.includes(bulletNorm)) return true;
  const factTokens = new Set(factNorm.split(' ').filter((token) => token.length > 3));
  const bulletTokens = bulletNorm.split(' ').filter((token) => token.length > 3);
  if (bulletTokens.length === 0) return false;
  const overlap = bulletTokens.filter((token) => factTokens.has(token)).length;
  return overlap >= Math.min(3, bulletTokens.length);
}

export function enforceProvenance(
  bullets: ProposedBullet[],
  facts: SourceFact[],
): ProvenanceResult {
  const factMap = new Map(facts.map((fact) => [fact.id, fact]));
  const accepted: ProposedBullet[] = [];
  const needsInput: Array<{ text: string; reason: string }> = [];
  const provenance: Record<string, string[]> = {};

  for (const bullet of bullets) {
    const sources = (bullet.sourceIds || []).filter((id) => factMap.has(id));
    const supported = sources.some((id) => factSupportsBullet(bullet.text, factMap.get(id)!.text));
    if (!supported) {
      needsInput.push({
        text: bullet.text,
        reason: 'No source fact supports this bullet. Add a profile fact, memory, or note before it can enter the document.',
      });
      continue;
    }
    accepted.push({ ...bullet, sourceIds: sources });
    provenance[bullet.id] = sources;
  }

  return { accepted, needsInput, provenance };
}
