# CLNCH Architecture Baseline (Phase 0 Validated)

**Status:** Verified against live codebase (read-only audit; no code, schema, or dependency mutations)  
**Product Principle:** *CLNCH MUST UNDERSTAND BEFORE IT RECOMMENDS.*

---

## 1. Executive Summary & Audit Validation Verdict

CLNCH is currently a React 19 + TypeScript Vite SPA paired with a custom Express (`server.ts`) backend, an experimental agent orchestration layer (`server/agent/`), a Chrome Manifest V3 extension (`extension/`), and a legacy set of Supabase Edge Functions (`supabase/functions/`).

Independent code inspection confirms the earlier audit's broad direction while surfacing several critical runtime discrepancies that were previously masked:

1. **TypeScript checking skips the entire backend (`tsconfig.json`):** `tsconfig.json` specifies `"include": ["src"]` and omits `server/` and `server.ts`. As a result, `npm run lint` (`tsc --noEmit`) passes with `0` errors even while `server/integrations/composio.ts` registers tools using incompatible schema keys (`parameters` instead of `schema`) and omits mandatory `security` metadata, and `server/agent/verify-jev-decision.ts` references a non-existent `lifecycleStage` property on `AgentContext`.
2. **Agent execution path has active authorization, routing, and multimodal gaps:**
   - `/api/agent/inquiry` resolves `userProfile` and `voiceProfile` via `resolveUserProfile()`, **never extracts or forwards `userId`** into `clnchAgent.execute()`, yet 4 of the 6 core tools declare `security.requiresAuth: true` and reject requests without `context.userId`.
   - When `ClnchAgent` handles a direct URL, it short-circuits into template formatting (`buildNaturalInitialResponse`) and **never invokes Gemini (`server/ai-service.ts`)**, ignoring PDFs/documents and bypassing rich multimodal analysis.
   - `FastCaptureModal.tsx` advertises `.txt,.md,.pdf` in its `<input accept="image/*,.txt,.md,.pdf" />`, but line 399 filters `files.filter((f) => f.type.startsWith('image/'))`, silently dropping every `.txt`, `.md`, and `.pdf` upload.
3. **Simulated & split subsystems remain alongside real ones:**
   - `ImportsPage.tsx` simulates file extraction with hardcoded filename checks (`setTimeout` + string templates) and never reads uploaded file bytes.
   - `MemoryContext.tsx` (Memories, Wiki, Reminders, About You, Imports, Workflows) and `activityLogService.ts` (Goals, Tasks, University Records, Job Records, Interviews, Activity Events) persist strictly to `localStorage` with seeded defaults and hardcoded personal email/handle fallbacks.
   - Custom MCP/Webhook connectors store masked metadata in `.data/custom-connectors.json` without persisting raw credentials or speaking MCP JSON-RPC/SSE/stdio.
4. **Live environment snapshot during baseline validation (`GET /api/health`):**
   - Server port: `3000` (`tsx server.ts` serving Vite middleware in dev)
   - `firecrawlConfigured: true`
   - `geminiConfigured: false` (runtime intelligence endpoints return 503 when Gemini is required)
   - `supabaseConfigured: true`
   - `GET /api/composio/status`: `configured: false` (key missing or unauthorized at runtime)

---

## 2. Technology Stack & Runtime Topology

| Layer | Technology / Entry Point | Purpose | Verified State |
| :--- | :--- | :--- | :--- |
| **Frontend SPA** | React `19.0.1`, React Router `7.18.3`, Tailwind CSS `v4.1.14`, Vite `6.2.3`, Lucide Icons, `xlsx` `0.18.5` | Three-panel workspace, AMA/Chat, FastCapture, Pipeline (`Found`), Discover, Workflows, Docs, Wrap Recap, Settings | Compiles cleanly under `tsconfig.json` (`src/` only) |
| **App Server** | Express `4.21.2` via `server.ts` (`tsx` in dev; `esbuild` → `dist/server.cjs` in prod) | Serves Vite middleware / static bundle + `/api/*` intelligence, agent, extraction, monitor, Composio, and custom connector routes | Runs on port `3000`; excluded from `tsc --noEmit` |
| **AI SDK** | `@google/genai` `^2.4.0` in `server/ai-service.ts` | Gemini structured extraction, conversational coaching, fit assessment, action prep, classification | Real implementation; gated on `GEMINI_API_KEY` (unconfigured in current env) |
| **Web Scraping** | Firecrawl v1 API (`server/web-intelligence.ts`) | Live URL scraping (`markdown`, `metadata`) + webhook monitor creation | Configured in current env |
| **Decision Boundary** | `server/agent/jev-client.ts`, `jev-decision-policy.ts`, `decision-boundary.ts` | Optional TypeSafe System One API (`TYPESAFE_API_KEY`) with deterministic rule fallback | Falls back when key absent; has field-name & routing bugs |
| **Connectors SDK** | `composio-core` `^0.5.39` (`server/integrations/composio.ts`) | External OAuth connection management + 3 experimental agent tools | SDK wired; agent tool registration mismatched & key unauthorized |
| **Database & Auth** | Supabase (`@supabase/supabase-js` `^2.116.0`) + 9 SQL migrations | Auth, `user_profiles`, `user_tips`, `opportunities`, `voice_profiles`, `application_sessions`, `application_answers` | Active; migration `008` trigger has column mismatch risk |
| **Legacy Serverless** | 5 Deno Edge Functions in `supabase/functions/*` | Older Anthropic/Gemini & Whisper endpoints (`extract`, `chat`, `assess`, `profile-voice`, `refine`) | Still called by `opportunityService.ts`, `voiceProfileService.ts`, and extension `background.js` |
| **Browser Extension** | Chrome MV3 (`extension/`) | Detects job/application forms, debounces input, calls `/functions/v1/refine`, injects coached drafts | Functional against Supabase + `/functions/v1/refine` |

---

## 3. Complete Inventory: Existing vs. Incomplete vs. Simulated vs. Missing

### 3.1 Frontend Pages & Navigation (`src/App.tsx`, `src/pages/*`)

All primary routes are wrapped in `AuthProvider` → `OnboardingProvider` → `ThemeProvider` → `WorkspaceProvider` → `OpportunitiesProvider` → `MonitoringProvider` → `MemoryProvider` → `FastCaptureProvider`.

| Route | Component | Functional Classification | Ground-Truth Notes |
| :--- | :--- | :--- | :--- |
| `/` | `AMAPage` | **Working (Partial)** | Open-ended home input calls `executeAgentInquiry` → navigates to `/chats/:id`. Supports URL, text, and image attachments, though image captures via `FastCaptureFAB` are dropped. |
| `/found` | `FoundPage` | **Working** | Reads Supabase `opportunities` via `OpportunitiesContext`, filters by status/category/search, opens resizable `RightPanel` + `HumanApprovalModal` + activity logging. |
| `/discover` | `DiscoverPage` | **Simulated / Static** | Curated static directory (`DiscoverItem[]`) + client-side search/region filtering + URL extraction/monitoring triggers. Not backed by live search index. |
| `/chats`, `/chats/:id` | `ChatsPage` | **Working (Partial)** | Master-detail split pane with session list, live voice input (`Web Speech API` + `Web Audio` frequency bars), attachments, artifacts panel, contextual action buttons, and `HumanApprovalModal`. Still references `sessionService` local metadata split. |
| `/chat/:id` | `ChatPage` | **Working (Legacy Parallel View)** | Standalone session workspace retained alongside `ChatsPage`; uses direct `/api/chat` and `/api/assess` flows plus voice & approval modal. |
| `/docs` | `DocsPage` | **Working (Partial)** | Displays static CLNCH guides plus user `drafts` pulled from `application_sessions.metadata.artifacts`; feedback form is local UI-only (no backend submit). |
| `/workflows` | `WorkflowsPage` | **Simulated Execution / Real UI** | Rich 3-step creation wizard, 24 presets (`workflowPresets.ts`), calendar recurrence calculator (`scheduleCalculator.ts`). `triggerWorkflowCheck` only appends a hardcoded local log message; no backend cron/worker executes sources or dispatches email/WhatsApp/Discord. |
| `/wrap` | `WrapPage` | **Working (Local Data)** | Honest metrics aggregation from `activityLogService` (`localStorage`), manual interview logs (`ManualInterviewModal`), and real multi-sheet `.xlsx` + RFC 4180 CSV export (`workbookExport.ts`). |
| `/extensions` | `ExtensionsPage` | **Working (Info / Pairing)** | Explains Chrome MV3 extension pairing (`extensionBridge.ts`) and triggers window message auth sync. |
| `/settings` | `SettingsPage` | **Mixed (Working + Stub Sections)** | `ConnectorsManager`, `ThemeProvider`, and `Memory/Wiki/Reminders/AboutYou/Imports` sub-views work locally/via API. However, **General profile inputs, Knowledge CV dropzone, Account sessions list, Privacy toggles, Billing upgrade, Capabilities toggles, and BYOK AI provider form have no save handlers or backend persistence**, and `Account` hardcodes a personal email string. |
| `/auth`, `/onboarding` | `AuthPage`, `OnboardingWizard` | **Working** | Supabase email/password auth + 6-step onboarding persisted to `user_profiles` and cached per-user in `localStorage`. |

### 3.2 Backend Endpoints (`server.ts`)

| Method & Route | Handler Dependencies | Current Status | Critical Observations |
| :--- | :--- | :--- | :--- |
| `GET /api/health` | `env` checks | **Working** | Returns `firecrawlConfigured`, `geminiConfigured`, `supabaseConfigured`. |
| `POST /api/extract` | `scrapeUrl` + `extractOpportunityFromPage` (Gemini) | **Working (Requires `GEMINI_API_KEY`)** | Returns 503 if `GEMINI_API_KEY` missing. |
| `POST /api/chat` | `resolveUserProfile` + `chatWithOpportunityCoach` | **Working (Requires `GEMINI_API_KEY`)** | Supports multimodal `attachments` (inline base64 images). |
| `POST /api/assess` | `resolveUserProfile` + `assessOpportunityFit` | **Working (Requires `GEMINI_API_KEY`)** | Strict JSON fit assessment. |
| `POST /api/prepare-action` | `resolveUserProfile` + `prepareActionPlan` | **Working (Requires `GEMINI_API_KEY`)** | Returns structured `ClnchPreparedAction` (`pending_approval`). |
| `POST /api/intelligence` | Unified action dispatcher | **Working (Requires `GEMINI_API_KEY`)** | Dispatches `extract`, `assess`, `chat`, `prepare_action`. |
| `POST /api/agent/inquiry` | `ClnchAgent` (`registry` + `JevDecisionPolicy`) | **Incomplete / Buggy** | Does not extract/pass `userId` to `ClnchAgent`, causing auth-gated tools to reject; direct URL branch bypasses Gemini; lacks streaming/SSE. |
| `POST /api/monitors` | Firecrawl monitor endpoint (`createWebMonitor`) | **Working (External Firecrawl)** | No backend webhook receiver endpoint implemented in `server.ts` to ingest monitor callbacks! |
| `GET /api/composio/status` | `composio.ts` | **Working** | Queries `entity.getConnections()`; reports unauthorized when `COMPOSIO_API_KEY` invalid. |
| `POST /api/composio/key` | `composio.ts` | **Working (In-Memory Only)** | Updates process `COMPOSIO_API_KEY` at runtime; lost on server restart. |
| `POST /api/composio/connect` | `composio.ts` | **Working (Requires valid key)** | Initiates Composio OAuth connection & returns `redirectUrl`. |
| `POST /api/composio/disconnect` | `composio.ts` | **Working (Requires valid key)** | Deletes Composio `connectedAccountId`. |
| `GET/POST/DELETE /api/connectors/custom*` | `customConnectors.ts` | **Incomplete / Stubbed** | Persists metadata to `.data/custom-connectors.json`; strips raw credential (only saves masked preview) so runtime auth fails; `test` endpoint sends HTTP `GET` and returns hardcoded placeholder MCP tool names. |

### 3.3 Core Architectural & Security Findings Summary

1. **Duplicate / Competing AI Paths:** Express `/api/*` uses `@google/genai` (Gemini), while `supabase/functions/*` (`_shared/ai-provider.ts`) prefers `GEMINI_API_KEY` via raw `fetch` or falls back to Anthropic `claude-sonnet-4-20250514`, and `opportunityService.processOpportunityUrl` + `voiceProfileService.uploadVoiceProfile` + `extension/background.js` still call Supabase Edge Functions directly instead of Express.
2. **Client-Side Only Workflows & Memory:** No server-side scheduler, job queue, notification dispatcher (WhatsApp/Email/Discord), or persistent user memory/artifact store exists outside `application_sessions` and browser `localStorage`.
3. **No Streaming / Live Execution Observability:** `/api/agent/inquiry` executes synchronously and returns `progressEvents` only after completion; `WorkingIndicator.tsx` displays post-hoc or static step states rather than real-time SSE events.
4. **Hardcoded Personal Data in Source:** Personal email addresses and usernames appear as fallback strings in `ConnectorsManager.tsx`, `SettingsPage.tsx`, `MemoryContext.tsx`, and `WorkflowsPage.tsx`.
5. **Unverified Server Build Type Safety:** `npm run lint` runs `tsc --noEmit` only on `src/`, leaving `server/` and `server.ts` unchecked by TypeScript until `esbuild` bundles them without type-checking.
