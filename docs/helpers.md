# Specialised helpers

CLNCH keeps one orchestrator (`ClnchAgent`) and one shared memory. Helpers suggest. The user confirms with a reason before anything is saved or sent.

## What already existed

- `ClnchAgent`, `ToolRegistry`, decision policy
- Tools: `retrieve_web`, `get_context`, `get_profile`, `assess_fit`, `prepare_action`, `request_approval`
- Opportunity extraction and confirm-gated tracker save from PR #10
- Optional Mem0 behind `MEMORY_LAYER`; Supabase remains the source of truth

## What this adds

- Router: one structured LLM call via `server/llm` (`task: routing`, Groq first). Low confidence asks the user which helper. If the LLM is unavailable, a deterministic keyword router is used.
- Helpers in `server/agent/helpers/`: jobs, scholarships, funding, interview, direct
- Shared tools: profile, opportunity search, history search, owned file read, stories, link log
- Handoffs table. Queued handoffs run only when the user asks or sends the next explicit request. No unattended sends.
- Chat shows which helper answered, why, pending handoffs, and a confirm card

## Confirm rule

Helpers can prepare a confirm card. Saving a story or opportunity still requires `confirm: true` and an explicit reason.

## Migration

Apply `supabase/migrations/20270102000000_023_helpers_handoffs_stories.sql` after 022.

## Supabase AI prompt

```
Apply this SQL in the Supabase SQL editor for project CLNCH after migrations 001-022.

Create owner-only tables:
- public.helper_stories (STAR fields, confirmed flag, user_reason)
- public.helper_handoffs (from_helper, to_helper, payload, context_refs, reason, status queued|working|waiting_on_user|done|canceled, result)
- public.link_log (normalized_url unique per user)

Enable RLS on all three. Policies: authenticated users can only SELECT/INSERT/UPDATE/DELETE their own rows where auth.uid() = user_id. REVOKE ALL from anon and PUBLIC.

Add function public.search_user_history(p_user_id uuid, p_query text, p_limit int) that searches only that user's captures, items, opportunities, and confirmed user_memories. Do not grant it to anon.

Do not create background jobs that send messages. Handoffs stay queued until the user asks to run them.

Use the full migration file 20270102000000_023_helpers_handoffs_stories.sql rather than inventing extra columns.
```

## Env

Routing defaults to Groq. Optional: `ROUTE_ROUTING`, `GROQ_FAST_MODEL`. See `docs/performance.md` for timeouts, jobs, and streaming.

## Tests

```bash
npm run test:helpers
```
