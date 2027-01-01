/**
 * Form draft verification: provenance required, refused fields, auth, no save.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { FORM_DRAFT_SYSTEM_PROMPT } from './forms/prompt.ts';
import {
  FormDraftSchemaError,
  fieldIsRefused,
  parseFormDrafts,
} from './forms/schema.ts';
import { setLlmProvidersForTesting, type LlmProvider } from './llm/index.ts';
import { runFormDraft } from './forms/run.ts';
import { handleFormDraft } from './forms/http.ts';

process.env.CLNCH_NO_LISTEN = 'true';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string, detail?: string): void {
  if (condition) {
    console.log(`[PASS] ${label}`);
    passed += 1;
  } else {
    console.error(`[FAIL] ${label}${detail ? ` — ${detail}` : ''}`);
    failed += 1;
  }
}

async function main() {
  assert(FORM_DRAFT_SYSTEM_PROMPT.includes('never invent facts'), 'prompt forbids invented facts');
  assert(fieldIsRefused('Password', 'password'), 'password fields are refused');
  assert(fieldIsRefused('Card number'), 'payment fields are refused');
  assert(!fieldIsRefused('Full name'), 'ordinary fields are not refused');

  const parsed = parseFormDrafts(
    {
      drafts: [
        {
          fieldId: 'email',
          value: 'sandra@example.com',
          needsYourInput: false,
          sources: [{ kind: 'profile', quote: 'sandra@example.com' }],
        },
        {
          fieldId: 'why',
          value: 'Invented passion',
          needsYourInput: false,
          sources: [],
        },
        {
          fieldId: 'pw',
          value: 'secret',
          needsYourInput: false,
          sources: [{ kind: 'thoughts', quote: 'secret' }],
        },
      ],
    },
    [
      { id: 'email', label: 'Email' },
      { id: 'why', label: 'Why this role?', kind: 'textarea' },
      { id: 'pw', label: 'Password', kind: 'password' },
    ],
    'I care about the climate work on this page.',
  );
  assert(parsed[0]?.value === 'sandra@example.com', 'sourced factual draft is kept');
  assert(parsed[1]?.value === '' && parsed[1]?.needsYourInput === true, 'drafts without provenance become needs your input');
  assert(parsed[2]?.refused === true && parsed[2]?.value === '', 'password drafts are stripped');

  const missingThoughts = parseFormDrafts(
    {
      drafts: [
        {
          fieldId: 'why',
          value: 'Because I like it',
          needsYourInput: false,
          sources: [{ kind: 'thoughts', quote: 'Because I like it' }],
        },
      ],
    },
    [{ id: 'why', label: 'Why this role?', kind: 'textarea' }],
    '',
  );
  assert(missingThoughts[0]?.needsYourInput === true, 'open-ended fields require raw thoughts');

  const provider: LlmProvider = {
    id: 'xai',
    isConfigured: () => true,
    completeJson: async () => ({
      text: JSON.stringify({
        drafts: [
          {
            fieldId: 'email',
            value: 'sandra@example.com',
            needsYourInput: false,
            sources: [{ kind: 'profile', quote: 'sandra@example.com' }],
          },
        ],
      }),
      provider: 'xai',
      model: 'grok-4.7',
    }),
  };
  setLlmProvidersForTesting([provider]);
  const ran = await runFormDraft({
    fields: [{ id: 'email', label: 'Email' }],
    rawThoughts: '',
    pageText: 'Email:',
    userProfile: { fullName: 'Sandra Mensah' },
  });
  assert(ran.drafts[0]?.sources.length === 1, 'runFormDraft keeps provenance');
  setLlmProvidersForTesting(undefined);

  let invalid = false;
  try {
    parseFormDrafts('nope', [{ id: 'a', label: 'A' }], '');
  } catch (err) {
    invalid = err instanceof FormDraftSchemaError;
  }
  assert(invalid, 'invalid draft payloads fail instead of fabricating answers');

  const fakeRes = {
    statusCode: 200,
    body: null as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  await handleFormDraft({ body: { fields: [] } } as never, fakeRes as never, { userId: 'user-1' });
  assert(fakeRes.statusCode === 400, 'draft endpoint rejects an empty field list');
  assert(
    Boolean(fakeRes.body && typeof fakeRes.body === 'object' && (fakeRes.body as { saved?: boolean }).saved === false),
    'rejected draft does not save',
  );

  const { app } = await import('../server.ts');
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const unauth = await fetch(`http://127.0.0.1:${port}/api/forms/draft`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: [{ id: 'email', label: 'Email' }] }),
  });
  assert(unauth.status === 401, 'form draft API requires a Bearer token', `status ${unauth.status}`);
  await new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
