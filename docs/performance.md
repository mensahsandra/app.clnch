# Chat and link speed

Sandra reported chat and shared-link processing taking 1–3 minutes on the Gemini free tier. This note records where the time goes, what changed, and what is still limited by providers and Vercel.

Timings below are from code inspection plus a mocked benchmark. They are **simulated**, not measured against live Gemini or Firecrawl in this environment.

## Chat path, before

1. `requireAuthenticatedUser` verified the JWT, then loaded `user_profiles` and `voice_profiles` **sequentially**.
2. Confirmed memories (up to 40 full rows) and the active capture were loaded. Those two reads were already parallel.
3. `/api/agent/inquiry/stream` sent progress events only. The model reply was generated in full with Gemini `generateContent` before any answer text reached the UI.
4. If the stream failed, the client called `/api/agent/inquiry` and ran the same work again.
5. Final chat used `chatWithOpportunityCoach` → Gemini `gemini-3.8-flash`, then `gemini-3.1-flash-lite`. Each model could be attempted twice. Non-quota failures waited `500ms * attempt`. There was no request timeout on that Gemini call.
6. The prompt included the profile, up to 40 memories, and up to 16,000 characters of page text. A rough size is several thousand tokens before the model starts.
7. Mem0 is off unless `MEMORY_LAYER=mem0`. The default chat path reads Supabase `user_memories`, not Mem0.
8. The agent tool step runs at most one capability per turn. There is no long tool loop, but URL turns still waited on retrieval before the model.
9. Vercel `maxDuration` is 60s, and `api/index.mjs` imports the bundled server on a cold start. A cold start adds delay before step 1.

## Link path, before

1. Shared links in chat went through `retrieve_web` → Firecrawl, default timeout **25s**, with **1 retry**.
2. If Firecrawl failed, TinyFish could run with a **45s** timeout.
3. Extraction then called the model chain. Gemini JSON calls used a **45s** timeout and `withRetry(..., 2, 400)`.
4. Fit scoring, when requested, was another model call on the same request.
5. Nothing was cached by normalised URL, so the same link paid the fetch cost again.

A slow Firecrawl attempt plus retry plus TinyFish plus a Gemini 429 retry can exceed a minute. Two client attempts (stream, then JSON) can reach the 1–3 minute reports.

## Top causes

| Cause | Evidence |
| --- | --- |
| Gemini chat waited for the full completion | `server/ai-service.ts` `generateWithFallback` / `chatWithOpportunityCoach` |
| No timeout on the coach Gemini call | same function, before this change |
| Stream failure retried the whole inquiry | `src/services/intelligenceService.ts` |
| Link fetch timeouts of 25s and 45s | `server/web/providers/firecrawl.ts`, `tinyfish.ts` |
| Sequential profile and voice reads | `server.ts` `resolveUserProfile` |
| Full memory list in the prompt | `fetchConfirmedUserMemories` limit 40, `buildAssistantSystemPrompt` |
| Gemini JSON retries | `server/llm/gemini.ts` `withRetry(..., 2, 400)` |
| Vercel cold start | `api/index.mjs` dynamic import of `api/_server.mjs` |

## What changed

- Instant SSE `ack`, then `token` events. The UI renders tokens as they arrive. If streaming fails, the JSON endpoint is still the fallback.
- Shared links return immediately with a `helper_jobs` row. The next poll (`GET /api/agent/jobs/:id`) processes a queued job. Vercel can freeze the function after the response, so this PR does **not** rely on `waitUntil`. There is no separate cron yet; the poll is the follow-up request.
- Routing and extraction default to Groq `openai/gpt-oss-120b`. Final chat reasoning prefers Grok streaming, then Gemini streaming.
- Profile and voice reads run in parallel. Chat sends at most 8 relevant memory snippets.
- Link fetches use an 8s timeout and 0 extra retries on the agent path. Successful fetches are cached on `link_log` by normalised URL.
- Fast model calls time out at 10s. A 429 falls through to the next provider immediately. Retry-After is not used to block the user.
- Per-step timings are returned on the inquiry result and in `X-CLNCH-Timings`. Logs contain step names and milliseconds only.

## Expected timings

These are **simulated** from `server/verify-performance.ts`, using the delays written into that script.

| Step | Before (simulated) | After (simulated) |
| --- | --- | --- |
| Auth profile + voice | 240ms sequential | 120ms parallel |
| Ack visible | after full reply | under 50ms |
| First answer token | after full Gemini reply | after Grok/Gemini stream starts |
| Link fetch miss | 25s Firecrawl budget | 8s budget, then fail or fallback |
| Link fetch hit | full fetch again | cache read |
| Shared-link HTTP request | waited for fetch + extract | returns after enqueue |

Live timings will differ. Gemini free-tier 429s still add a fallback hop, but they no longer add a retry sleep on the JSON providers.

## Env vars

```
GROQ_API_KEY=
GROQ_FAST_MODEL=openai/gpt-oss-120b
ROUTE_ROUTING=groq:openai/gpt-oss-120b,gemini:gemini-3.1-flash-lite,openrouter:google/gemma-4-31b-it:free
ROUTE_EXTRACTION=groq:openai/gpt-oss-120b,gemini:gemini-3.1-flash-lite,openrouter:google/gemma-4-31b-it:free
LLM_FINAL_TIMEOUT_MS=20000
LINK_CACHE_TTL_MS=21600000
CLNCH_PERF_LOG=true
```

`XAI_API_KEY` is still required for Grok final reasoning. Existing Gemini and OpenRouter keys remain the fallbacks.

## Limitations

- Background jobs run when the client polls. If the browser closes before the first poll, the job stays `queued` until the next poll or a later request.
- Supabase realtime is not wired. Polling is the status channel.
- Cache stores fetched markdown in `link_log`. Apply migration 023 before relying on the persistent cache.
- If Groq and Grok are both unset, chat still falls back to Gemini.
- The mocked benchmark does not call live providers.
