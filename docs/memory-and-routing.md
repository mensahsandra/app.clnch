# Memory layer and multi-model routing

CLNCH stays an honest-memory assistant: capture with an explicit reason, show source + why + date, never invent facts, prepare and let the user decide. This document covers two optional server pieces:

1. **Mem0** as an extraction + retrieval layer beside Supabase
2. **Cloudflare AI Gateway + Workers AI** so models can be swapped or fall back without rewriting flows

Neither piece replaces the existing confirmation gates. Evaluation still runs only when the user asks, and it is stored only after **Accept & Save**.

## Architecture

```mermaid
flowchart LR
  user[User confirms an action]
  api[CLNCH API]
  supabase[(Supabase Postgres\nsource of truth)]
  mem0[(Optional Mem0 vectors\nschema mem0)]
  gateway[Cloudflare AI Gateway]
  grok[xAI Grok]
  gemini[Gemini]
  workers[Workers AI]

  user --> api
  api -->|structured records, RLS, auth| supabase
  api -->|add only after confirm| mem0
  api -->|search before evaluate / draft| mem0
  mem0 -.->|labelled recalled context\nwith Supabase ids| api
  api --> gateway
  gateway --> grok
  gateway --> gemini
  gateway --> workers
  api -->|direct path when gateway is off| grok
  api -->|direct path when gateway is off| gemini
```

Supabase remains the source of truth for opportunities, items, evaluations, status, reasons, RLS, and auth. Mem0 never becomes the record the UI treats as saved.

## Part A — Mem0

### What Mem0 is for

- After the user **confirms** an action, CLNCH may call `add` with the confirmed content, reason, source, and Supabase row id.
- Before an evaluation or form/answer draft, CLNCH may call `search` and pass the hits into the prompt as **recalled context**, labelled with the backing Supabase ids.
- Unconfirmed or AI-suggested content is never written.
- Deleting a Supabase item through `DELETE /api/items/:id` also deletes that item's Mem0 memories. Clients that still delete items directly in Supabase should call `POST /api/memory/delete` with the same table and id.
- Each user can turn Mem0 on or off and purge their Mem0 data from Settings → Privacy & Data.

Default: `MEMORY_LAYER=off`. Even when the server layer is `mem0`, the user setting `user_memory_settings.mem0_enabled` stays false until they opt in.

### Storage choice

Mem0 OSS can use several vector stores. CLNCH evaluated:

| Option | Shares existing Supabase Postgres? | Fit for Vercel | Notes |
| --- | --- | --- | --- |
| **Mem0 `supabase` adapter** | Yes | Best | HTTPS / PostgREST with the service role. Recommended default. |
| Mem0 `pgvector` adapter | Yes, via `MEM0_DATABASE_URL` | Weaker | Direct `pg` connections. Better on a long-running Node server than serverless. |
| Qdrant / separate Postgres | No | Extra infra | Use only if you want Mem0 off the app database. |
| In-memory | No | Tests only | Process-local. Not durable. |
| Python sidecar | Possible | Poor on Vercel | Not needed. The TypeScript OSS SDK (`mem0ai/oss`) supports self-hosted mode, xAI, Gemini embeddings, supabase, and pgvector. |

**Recommendation:** share the existing Supabase project. Keep structured CLNCH tables in `public`. Put Mem0 vectors in schema `mem0`, reachable only with the service role or a direct database URL. Do **not** expose schema `mem0` to the browser.

The TypeScript `supabase` adapter talks to PostgREST table names, so migration 022 also creates service-role-only public views (`mem0_oss_memories`, `mem0_oss_memory_migrations`) and `match_vectors`. Those wrappers are not granted to `anon` or `authenticated`.

The TypeScript `pgvector` adapter lists tables in `public` and uses unqualified names. If you choose that path, set `MEM0_DATABASE_URL` with `search_path=mem0` so Mem0 reads and writes `mem0.memories`.

Mem0 itself needs:

- an **embedder** (Gemini `text-embedding-004` by default, or OpenAI `text-embedding-3-small`)
- an **LLM client** at construction time (Grok via `XAI_API_KEY`, else Gemini)

CLNCH stores confirmed text with `infer: false`, so Mem0 does not rewrite the user's words into new "facts". History is disabled because the default SQLite history file does not belong on Vercel.

A Python sidecar is unnecessary. If it were used later, it could not run inside the current Vercel serverless function and would need a separate host.

### Confirm and retrieve hooks

| Moment | Mem0 call | Gate |
| --- | --- | --- |
| Accept and save an evaluation | `add` for the item and the accepted evaluation | `accept: true` |
| Confirm opportunity memory (`user_confirmed` / `verified`) | `add` | user PATCH |
| `POST /api/memory/confirm` | `add` | `confirmed: true` plus reason and source |
| Evaluate fit | `search` | user clicked Evaluate; results returned as `recalledContext` |
| Prepare action / draft answer | `search` | results returned as `recalledContext`; draft still needs approval |
| `POST /api/forms/draft` | `search` | labelled recalled context is passed into the draft prompt; nothing is saved |
| Delete item | `delete` by Supabase id | authenticated owner |
| Purge | `deleteAll` for that user | `confirm: true` |

Search hits look like:

```json
{
  "memoryId": "…",
  "text": "Backend engineer role requiring TypeScript",
  "supabaseTable": "items",
  "supabaseId": "item-42",
  "reason": "Check if I should apply",
  "source": "https://example.com/jobs/1",
  "label": "Recalled context from items:item-42"
}
```

The evaluation prompt prints those lines under `RECALLED CONTEXT` and tells the model to ignore any recalled line that has no backing id.

### Adapter

`server/memory/` exposes `MemoryLayer` with `add` / `search` / `deleteBySupabaseId` / `purgeUser`.

- `noop` — default
- `mem0` — Mem0 OSS, selected by `MEMORY_LAYER=mem0`

### Migration 022

Apply `supabase/migrations/20270101010000_022_mem0_memory_layer.sql` after 021. It adds:

- `public.user_memory_settings` (owner-only RLS, default off)
- schema `mem0` with no anon/authenticated grants
- pgvector and supabase table shapes
- service-role views and `match_vectors`

Existing migrations through 021 stay unchanged.

## Part B — Cloudflare multi-model routing

Grok remains the default for evaluation and summarization. Existing `LLM_PROVIDER` / `LLM_FALLBACK` still work when no `ROUTE_*` variable is set.

### Endpoint formats (current Cloudflare docs)

Provider-specific AI Gateway paths:

- xAI / Grok: `https://gateway.ai.cloudflare.com/v1/{account_id}/{gateway_id}/grok/v1/chat/completions`
- Groq: `https://gateway.ai.cloudflare.com/v1/{account_id}/{gateway_id}/groq/chat/completions`
- OpenRouter: `https://gateway.ai.cloudflare.com/v1/{account_id}/{gateway_id}/openrouter/v1/chat/completions`
- Google AI Studio: `https://gateway.ai.cloudflare.com/v1/{account_id}/{gateway_id}/google-ai-studio/...`
- OpenAI-compat / unified: `https://gateway.ai.cloudflare.com/v1/{account_id}/{gateway_id}/compat/chat/completions` with model ids such as `grok/grok-4.7`, `google-ai-studio/gemini-3.8-flash`, `workers-ai/@cf/meta/llama-3.3-70b-instruct-fp8-fast`
- Newer REST API: `https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1/chat/completions`

The older Universal Endpoint (`gateway.ai.cloudflare.com/v1/{account_id}/{gateway_id}` with a fallback array) is deprecated. CLNCH keeps fallback in the application route chain so the answering provider is recorded even when the gateway is off.

Workers AI direct OpenAI-compat URL:

`https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/v1/chat/completions`

### Config-driven routes

```
ROUTE_EVALUATION=xai:grok-4.7,gemini:gemini-3.8-flash,workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast
ROUTE_SUMMARIZATION=xai:grok-4.7,gemini:gemini-3.8-flash
```

`completeJsonWithFallback(request, { task: 'evaluation' })` walks that chain, skips unconfigured providers, and returns the provider/model that actually answered. Evaluations already store `model_provider` and `model_name`.

When `CF_AI_GATEWAY_ENABLED=true`, xAI, Gemini, and Workers AI calls go through the gateway. Direct calls stay the default.

If `ROUTE_EVALUATION` / `ROUTE_SUMMARIZATION` are unset, Grok stays first, Gemini stays the first fallback, then Groq and OpenRouter `:free` extend the chain so Gemini is not a single point of failure.

## Part C — Free fallback providers

CLNCH ports the tested OpenAI-compatible fallback idea to TypeScript. There is no Python runtime.

| Provider | Key | Default model | Notes |
| --- | --- | --- | --- |
| Groq | `GROQ_API_KEY` | `openai/gpt-oss-120b` | Skipped when the key is missing |
| Gemini | `GEMINI_API_KEY` | `gemini-3.8-flash` | Existing provider; still used as evaluation fallback |
| OpenRouter | `OPENROUTER_API_KEY` | `google/gemma-4-31b-it:free` | Only `:free` models unless `OPENROUTER_ALLOW_PAID=true`. CLNCH never auto-switches to a paid model |
| BlockRun | none | `nvidia/nemotron-3.5-lightning` | Keyless third party. **Off** unless `LLM_ALLOW_KEYLESS=true` |

Fallback triggers: missing key (skip), network error, HTTP 429/5xx, timeout, empty answer, invalid JSON.

`ROUTE_EXTRACTION` defaults to `groq -> gemini -> openrouter`.

### Free-provider privacy

- **BlockRun** is a keyless third party whose data handling CLNCH has not verified. It stays off by default and is never used for evaluation or form drafts that contain profile data unless `LLM_ALLOW_KEYLESS=true`.
- **OpenRouter** does not store prompts by default, but free-model upstream providers have their own policies. Some free endpoints may retain or train on prompts. CLNCH sends `provider.data_collection = deny` and keeps the default model on Gemma, whose public notes say Google does not train on those prompts but may retain them. Do not send secrets. Review OpenRouter privacy settings before enabling free models for personal data.
- Prompts go only to the provider that answers. Gateway logging stays off as described below.

When `CF_AI_GATEWAY_ENABLED=true`, Groq and OpenRouter also have gateway paths. BlockRun has no Cloudflare provider path and stays direct.

### Privacy

AI Gateway logs can store prompts and responses. New gateways enable logs by default. CLNCH handles personal data, so:

- leave `CF_AI_GATEWAY_COLLECT_LOG=false` (the default)
- leave `CF_AI_GATEWAY_COLLECT_PAYLOAD=false`
- in the Cloudflare dashboard, turn **Logs** off for the gateway
- CLNCH also sends `cf-aig-collect-log: false` and `cf-aig-collect-log-payload: false` on gateway requests

Requests billed through Unified Billing may still keep metadata logs. Prefer bringing your own provider keys.

## Environment variables

```
# Existing evaluation defaults
LLM_PROVIDER=xai
LLM_FALLBACK=gemini
XAI_API_KEY=
XAI_MODEL=grok-4.7
GEMINI_API_KEY=

# Optional Mem0
MEMORY_LAYER=off
MEM0_VECTOR_STORE=supabase
MEM0_EMBEDDER=gemini
MEM0_EMBEDDING_MODEL=text-embedding-004
MEM0_EMBEDDING_DIMS=768
# MEM0_DATABASE_URL=postgresql://.../postgres?options=-c%20search_path%3Dmem0
# OPENAI_API_KEY=

# Optional Cloudflare
CF_AI_GATEWAY_ENABLED=false
CF_AI_GATEWAY_COLLECT_LOG=false
CF_AI_GATEWAY_COLLECT_PAYLOAD=false
CF_ACCOUNT_ID=
CF_AI_GATEWAY_ID=clnch
CF_AIG_TOKEN=
CLOUDFLARE_API_TOKEN=
WORKERS_AI_MODEL=@cf/meta/llama-3.3-70b-instruct-fp8-fast
ROUTE_EVALUATION=xai:grok-4.7,gemini:gemini-3.8-flash,workers-ai:@cf/meta/llama-3.3-70b-instruct-fp8-fast
ROUTE_SUMMARIZATION=xai:grok-4.7,gemini:gemini-3.8-flash
GROQ_API_KEY=
OPENROUTER_API_KEY=
ROUTE_EXTRACTION=groq:openai/gpt-oss-120b,gemini:gemini-3.8-flash,openrouter:google/gemma-4-31b-it:free
LLM_ALLOW_KEYLESS=false
```

`completeJsonWithFallback` remains backward compatible: existing callers that pass only a request still work, and `LLM_PROVIDER` / `LLM_FALLBACK` still choose the default chain.

## Setup

### Mem0 (optional)

1. Apply migration 022.
2. Keep `MEMORY_LAYER=off` until you are ready.
3. Set `MEMORY_LAYER=mem0`, `MEM0_VECTOR_STORE=supabase`, and the existing Supabase URL + service role key.
4. Set `GEMINI_API_KEY` (embeddings) and `XAI_API_KEY` (Mem0 LLM client).
5. Restart the API. Each user still has to opt in under Settings → Privacy & Data.

For a long-running Node host you may instead set `MEM0_VECTOR_STORE=pgvector` and `MEM0_DATABASE_URL`.

### Cloudflare (optional)

1. Create a Cloudflare account and an AI Gateway (for example `clnch`).
2. Turn gateway logs off.
3. Create an API token that can run the gateway / Workers AI.
4. Set `CF_AI_GATEWAY_ENABLED=true`, `CF_ACCOUNT_ID`, `CF_AI_GATEWAY_ID`, and the token.
5. Keep Grok first in `ROUTE_EVALUATION`.

## Inspectable and user-confirmed

- Mem0 writes require `confirmed: true` and an explicit reason.
- Recalled lines carry Supabase ids so the UI can show where each fact came from.
- Evaluation and form-draft responses include `recalledContext` and still return `saved: false`.
- Accept & Save remains a separate call.
- Settings shows whether the server layer is on, stores the user preference, and can purge Mem0 without deleting Supabase rows.
- The model that answered is still stored on the evaluation.

## Limitations

- Desktop still inserts and deletes `items` through the Supabase client. Until that client calls `/api/memory/confirm` and `/api/items/:id`, desktop saves will not automatically enter Mem0. The evaluation accept path does sync.
- Mem0 search is retrieval, not a second source of truth. A hit without a Supabase id is labelled `unlinked` and should be ignored.
- Embedding dimension is fixed at migrate time (768). Changing the embedder requires a new vector column.
- Live Mem0, Grok, and Cloudflare calls were not run in this environment.
- `/api/prepare-action` still drafts with the existing Gemini helper. It now receives recalled context and returns it; it does not yet use `server/llm` routing.
- `/api/forms/draft` uses `server/llm` and now receives labelled Mem0 recalled context. The draft is still shown first and nothing is filled or saved.
- Gateway logging defaults are enforced in CLNCH requests; dashboard settings should still be turned off.

## Next steps

- Point the desktop companion at `/api/memory/confirm` after a reasoned save and at `DELETE /api/items/:id` on delete.
- Show `recalledContext` in the evaluation panel.
- Move summarization helpers onto `completeJsonWithFallback(..., { task: 'summarization' })`.
- Add a reconcile job that deletes Mem0 rows whose Supabase ids no longer exist.

## Tests

```bash
npm run test:memory
npm run test:evaluation
```

Live provider calls are not part of these suites. Routing, fallback, confirm gates, labelled search, delete sync, and the default-off memory layer are tested with mocks.
