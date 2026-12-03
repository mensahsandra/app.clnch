# CLNCH Implementation Roadmap (Phase 0 → Phase 6)

**Governance:** Every phase must preserve working features, pass automated TypeScript + runtime verification tests, keep secrets out of client/logs, and enforce explicit user approval for all external writes/mutations.  
**Gate:** Phase 1 begins only after user review and approval of Phase 0 deliverables.

---

## 1. Current Capability Classification Summary

| Status Category | Concrete Subsystems Verified in Phase 0 |
| :--- | :--- |
| **Working** | Express + Vite server (`server.ts`), `ClnchAgent` foundation/tool registry (`verify-agent-foundation` 17/17, `verify-agent-tools` 57/57, `verify-intelligent-inquiry` 41/41), `ai-service.ts` Gemini handlers (when `GEMINI_API_KEY` set), Firecrawl `scrapeUrl`, Supabase Auth + Onboarding + `FoundPage` + `ChatsPage` timeline + `HumanApprovalModal`, Live Voice Visualizer (Web Speech + Web Audio), `.xlsx`/CSV export (`WrapPage`), Chrome MV3 extension form injection |
| **Incomplete / Broken** | `tsconfig.json` skips `server/` (`tsc` misses backend bugs); `/api/agent/inquiry` omits `userId` (breaks auth-gated tools); `ClnchAgent` URL branch bypasses Gemini; `prepare_action` short-circuits before generating draft payload; `composio.ts` tools omit `security` & `schema`; `JevDecisionPolicy` & `DeterministicRuleDecisionPolicy` routing/field mismatches (`verify-jev-decision` 30/40); `FastCaptureContext` drops screenshots; `FastCaptureModal` drops `.txt`/`.md`/`.pdf`; `customConnectors.ts` drops credentials & fakes MCP discovery; migration `008` `handle_new_user()` column mismatch; `OpportunitiesContext` zeros out DB monitor fields |
| **Simulated / Local-Only** | `ImportsPage.tsx` (filename-based fake extraction + `setTimeout`); `WorkflowsPage.tsx` (`triggerWorkflowCheck` appends static log string; no cron/worker/notification delivery); `DiscoverPage.tsx` (static demo directory); `SettingsPage.tsx` (General, Knowledge CV, Account sessions, Privacy, Billing, Capabilities, BYOK sections have no persistence + hardcoded demo email); `MemoryContext.tsx` & `activityLogService.ts` (`localStorage`-only with seeded defaults) |
| **Missing** | Real PDF/document parsing pipeline; SSE real-time progress streaming from `ClnchAgent` to UI; persistent backend Memory/Artifacts/Trajectory/Approval Audit tables; Firecrawl webhook receiver (`POST /api/monitors/webhook`); real MCP JSON-RPC/SSE client & tool execution; backend scheduled workflow runner; unified Cly personality across all inputs |

---

## 2. Phased Roadmap & Dependencies

### Phase 1 — Core Agent Reliability, Auth Propagation & Cly Foundation
**Dependencies:** Phase 0 Baseline Approval  
**Goal:** Repair existing broken backend/frontend wiring so every existing route, tool, and capture input works reliably under TypeScript checking without duplicating orchestrators.

1. **Backend Type Safety:** Add `tsconfig.server.json` (or include `server/` in verification) and wire into `npm run lint` so `server.ts` and `server/agent/*` are typechecked.
2. **Fix `ClnchAgent` Wiring & Policy Bugs:**
   - Extract verified `userId` in `resolveUserProfile()` and pass it into `clnchAgent.execute()`.
   - Separate safe *preparation* (`prepare_action` executes to build exact draft preview) from consequential *execution* (`HumanApprovalModal` confirms before mutating DB or calling external APIs).
   - Fix `DeterministicRuleDecisionPolicy` line 72 so non-URL missing-opportunity inquiries route to `get_context` or direct Cly reasoning rather than `retrieve_web`.
   - Align `JevDecisionPolicy` field names (`currentStage`, `fullName`/`preferredName`, `toneSchema`, valid `InquiryLifecycleStage` values).
3. **Unify Composio Tools with `ToolDefinition` Contract:** Update `createComposioAgentTools()` in `server/integrations/composio.ts` to use `schema.fields`, add mandatory `security` flags (`requiresApproval: true` on `composio_create_external_task`), and expose them through a clean adapter interface.
4. **Fix Multimodal Capture Hops:**
   - Forward `screenshots` in `FastCaptureContext.runCapture()` → `executeAgentInquiry()`.
   - Remove the `.filter((f) => f.type.startsWith('image/'))` drop in `FastCaptureModal.tsx` so `.txt`, `.md`, and `.pdf` uploads flow cleanly to the backend.
5. **Purge Hardcoded Personal Emails/Handles:** Replace hardcoded personal email/handle strings in `ConnectorsManager.tsx`, `SettingsPage.tsx`, `MemoryContext.tsx`, and `WorkflowsPage.tsx` with authenticated user state or neutral placeholders.
6. **Exit Criteria / Tests:** Fix `verify-jev-decision.ts` deterministic routing failure (100% deterministic pass without external keys), add regression tests for `userId` propagation, `prepare_action` drafting-then-gate, and Composio `security` enforcement.

---

### Phase 2 — Cly Coordinator & Multimodal Understanding Pipeline (URL + Image + PDF/Doc)
**Dependencies:** Phase 1  
**Goal:** Fulfill *"CLNCH MUST UNDERSTAND BEFORE IT RECOMMENDS"* across all input modalities through one unified Cly assistant.

1. **Unified Understanding Pipeline (`ClnchAgent`):**
   - Route URLs, screenshots/images, documents, and text through Gemini understanding (`ai-service.ts`) rather than template shortcuts on the URL branch.
   - Maintain strict separation between **Content Type** (`article`, `research_paper`, `form`, `terms_policy`, `company`, `job`, `grant`, etc.) and **User Intent** (`summarize`, `explain`, `check_eligibility`, `prepare_draft`, `save`, `monitor`, `clarify`).
   - Surface explicit uncertainty (`unknowns`, unverified facts, blocked/login-walled pages) instead of guessing or forcing non-opportunities into opportunity schemas.
2. **Real Document & PDF Parsing (`DocumentParserAdapter`):**
   - Implement real server-side parsing endpoint (e.g. `POST /api/documents/parse`) supporting `.txt`, `.md`, `.json`, `.pdf`, and images via Gemini multimodal + Node PDF text extraction, with an adapter slot for an optional **Dolphin** sidecar for complex scanned/tabular PDFs.
   - Replace `ImportsPage.tsx`'s simulated `setTimeout` extraction with the real `/api/documents/parse` pipeline.
3. **Consolidate Legacy Edge Function Split:** Proxy or migrate frontend `processOpportunityUrl` (`opportunityService.ts`) and `uploadVoiceProfile` (`voiceProfileService.ts`) onto Express `/api/*` routes (preserving extension compatibility or updating extension endpoints cleanly).
4. **Exit Criteria / Tests:** Automated tests verifying non-opportunity URLs, images, and PDFs produce grounded `ContentUnderstanding` + provenance-tagged `Artifact`s without fabricated metadata.

---

### Phase 3 — Real-Time Execution Streaming (SSE), Trajectory Logging & Split Workspace UX
**Dependencies:** Phase 2  
**Goal:** Replace synchronous blocking spinners and silent logs with honest, real-time progress and persisted execution traces (adapting Trae Agent's **Trajectory + Lakeview** concepts).

1. **SSE Streaming Endpoint (`POST /api/agent/inquiry/stream` or `Accept: text/event-stream`):**
   - Stream live Cly execution steps (`Understanding link…`, `Reviewing document…`, `Preparing draft…`) using user-safe natural-language labels (never exposing internal enums or raw tool names per `DESIGN.md`).
2. **Trajectory & Lakeview Step Summarization:**
   - Record structured execution traces per run (`agent_runs` / session trace) while showing concise, inspectable step summaries in `WorkingIndicator` / conversation timeline.
3. **Persistence Unification (Stage 1 — Sessions, Memories & Approvals):**
   - Reconcile `sessionService` local metadata split into Supabase `application_sessions.metadata`.
   - Fix migration `008` `handle_new_user()` trigger mismatch cleanly via a new forward migration (`009+`) after verifying live Supabase columns.
   - Add persistent storage tables for `user_memories`, `workspace_artifacts`, and `approval_audit_log`.
4. **Exit Criteria / Tests:** Integration test verifying SSE event sequence, clean stream termination on `WAITING_FOR_APPROVAL`, and persisted audit record on approve/reject.

---

### Phase 4 — Real MCP Client, Hardened Custom Connectors & Tool Governance
**Dependencies:** Phase 1 & Phase 3  
**Goal:** Turn Custom Connectors and Composio into verifiable, secure, approval-gated agent tools.

1. **Real MCP Protocol Support (`server/integrations/mcpClient.ts`):**
   - Implement genuine MCP JSON-RPC (`initialize`, `tools/list`, `tools/call`) over Streamable HTTP / SSE for custom MCP servers (referencing `UI-TARS-desktop` & `trae-agent` MCP adapter conventions).
   - Remove the hardcoded placeholder `discoveredTools` list in `customConnectors.ts`.
2. **Secure Credential Persistence:**
   - Move custom connector storage and Composio per-user workspace tokens out of `.data/custom-connectors.json` and `localStorage` into encrypted server-side / Supabase user-scoped storage.
3. **Read vs. Write Tool Governance:**
   - Automatically wrap discovered MCP/Composio tools into `ToolDefinition`s with explicit read-only vs. mutation `security` flags so external writes always pause at `HumanApprovalModal` and log to `approval_audit_log`.
4. **Exit Criteria / Tests:** Mock MCP server integration test covering `tools/list` discovery, read execution, and mandatory approval gate on write execution.

---

### Phase 5 — Persistent Workflows Engine, Firecrawl Webhook Ingestion & Visual Execution View
**Dependencies:** Phase 2, Phase 3 & Phase 4  
**Goal:** Replace client-local `WorkflowsPage` simulations with real scheduled server execution, Firecrawl change ingestion, and optional visual graph inspection.

1. **Backend Workflow Persistence & Scheduler:**
   - Move workflows and run logs from `localStorage` (`MemoryContext`) to Supabase (`workflows`, `workflow_runs`).
   - Implement a real server-side scheduler/worker executing enabled `website`, `feed`, `search_query`, and connected-channel (`gmail` via Composio/MCP) checks using `scheduleCalculator` timezone logic.
2. **Firecrawl Monitor Webhook Receiver (`POST /api/monitors/webhook`):**
   - Ingest real change events from Firecrawl monitors, verify signatures/tokens, update `opportunities` (`monitor_status`, `change_summary`, `last_checked_at`—also wiring `mapRowToOpportunity` in `OpportunitiesContext.tsx`!), and push notifications.
3. **Real Notification Delivery Adapters:**
   - Wire Email, Discord webhook, and WhatsApp (when configured) delivery with honest per-channel configuration checks and delivery logs.
4. **Visual Workflow Graph / Run Inspector (FlowGram Evaluation):**
   - Evaluate installing `@flowgram.ai/*` (verifying React 19 compatibility) to render visual routine execution graphs & per-node run traces while preserving the 3-step preset wizard for fast setup.
5. **Exit Criteria / Tests:** End-to-end test creating a scheduled routine, executing a real source check, recording structured `workflow_runs`, and verifying `OpportunitiesContext` maps monitor columns from DB.

---

### Phase 6 — Browser Companion Alignment, Activity Ledger Migration & Settings Completion
**Dependencies:** Phase 3 & Phase 5  
**Goal:** Close remaining local-only silos and stub UI controls.

1. **Activity & Goal Tracking Migration (`activityLogService` → Supabase):** Persist Goals, Tasks, University/Job trackers, Manual Interviews, and Activity Events to Supabase with offline/export parity for `WrapPage.tsx` `.xlsx` and CSV exports.
2. **Settings Persistence:** Wire General Profile, System Prompt instructions, Knowledge links/CV upload (using `/api/documents/parse`), Privacy preferences, and Capabilities switches to `user_profiles` / user settings storage, removing fake static `Active Sessions` lists.
3. **Browser Extension Unification:** Route extension `/functions/v1/refine` & capture events cleanly through the unified Cly backend or keep synced with `application_answers` and `HumanApprovalModal` guarantees.
4. **Exit Criteria / Tests:** Full regression suite across web app, server APIs, extension payload handling, and `.xlsx` export integrity.
