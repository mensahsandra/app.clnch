import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { escapeLatex, structuredToLatex } from './applications/latex.ts';
import { enforceProvenance } from './applications/provenance.ts';
import { canExportFinal, generateApplicationMaterial, nextReviewState } from './applications/generate.ts';
import { setLlmProvidersForTesting } from './llm/index.ts';

process.env.CLNCH_NO_LISTEN = 'true';

let passed = 0;
let failed = 0;
function assert(condition: boolean, label: string): void {
  if (condition) {
    console.log(`[PASS] ${label}`);
    passed += 1;
  } else {
    console.error(`[FAIL] ${label}`);
    failed += 1;
  }
}

async function main() {
  const facts = [{ id: 'profile.experience.0', text: 'Worked on a campus energy audit project' }];
  const checked = enforceProvenance(
    [
      { id: 'ok', text: 'Worked on a campus energy audit project', sourceIds: ['profile.experience.0'] },
      { id: 'bad', text: 'Led a national grid programme with 40 percent savings', sourceIds: [] },
    ],
    facts,
  );
  assert(checked.accepted.length === 1 && checked.accepted[0].id === 'ok', 'supported bullet keeps provenance');
  assert(checked.needsInput.some((item) => item.text.includes('national grid')), 'unsupported bullet goes to needs_input');

  const escaped = escapeLatex('\\input{/etc/passwd} and \\write18{id}');
  assert(!escaped.includes('\\input{/etc/passwd}'), 'LaTeX escape neutralizes input');
  assert(escaped.includes('\\textbackslash{}input'), 'backslash commands are escaped');
  const tex = structuredToLatex({
    kind: 'cv',
    heading: 'CV',
    sections: [{ id: 's', title: 'Experience', bullets: [{ id: 'b', text: '\\input{/etc/passwd}' }] }],
  });
  assert(!tex.includes('\\input{/etc/passwd}'), 'generated tex does not contain raw input command');

  assert(nextReviewState('pending', 'accept') === 'accepted', 'pending can be accepted');
  assert(nextReviewState('pending', 'reject') === 'rejected', 'pending can be rejected');
  assert(nextReviewState('pending', 'changes_requested') === 'changes_requested', 'pending can request changes');
  let blocked = false;
  try {
    nextReviewState('accepted', 'reject');
  } catch {
    blocked = true;
  }
  assert(blocked, 'accepted revision cannot be rejected again');
  assert(!canExportFinal('pending', 'in_review'), 'pending draft cannot be exported as final');
  assert(canExportFinal('accepted', 'accepted'), 'final export requires accept');

  setLlmProvidersForTesting([
    {
      id: 'xai',
      isConfigured: () => true,
      completeJson: async () => ({
        text: JSON.stringify({
          heading: 'CV',
          sections: [{
            id: 'experience',
            title: 'Experience',
            bullets: [
              { id: 'b1', text: 'Worked on a campus energy audit project', sourceIds: ['profile.experience.0'] },
              { id: 'b2', text: 'Invented employer metric of 90 percent', sourceIds: ['missing'] },
            ],
          }],
          needs_input: [],
        }),
        provider: 'xai',
        model: 'grok-4.7',
      }),
    },
  ]);
  const generated = await generateApplicationMaterial({
    kind: 'cv',
    reason: 'Tailor for an energy fellowship',
    opportunityText: 'Energy fellowship',
    facts,
    baseCv: 'Worked on a campus energy audit project',
    headingFallback: 'CV',
  });
  assert(generated.structured.sections[0].bullets.length === 1, 'generated document drops unsupported bullets');
  assert(generated.needsInput.length >= 1, 'generated document records needs_input');
  setLlmProvidersForTesting(undefined);

  const migration = fs.readFileSync(path.join(process.cwd(), 'supabase/migrations/20270101000000_021_application_materials.sql'), 'utf8');
  assert(migration.includes('ENABLE ROW LEVEL SECURITY'), 'migration enables RLS');
  assert(migration.includes('TO authenticated'), 'policies are authenticated-only');
  assert(migration.includes('REVOKE ALL ON public.application_materials FROM PUBLIC, anon'), 'anon revoked from materials');
  assert(migration.includes('ON DELETE CASCADE'), 'revisions cascade from materials');

  const { app } = await import('../server.ts');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const unauth = await fetch(`http://127.0.0.1:${port}/api/applications/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason: 'x', kind: 'cv' }),
  });
  assert(unauth.status === 401, 'generate requires auth');
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
