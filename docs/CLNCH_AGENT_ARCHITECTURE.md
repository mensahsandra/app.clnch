# CLNCH Agent Architecture Audit & Target Blueprint

**Scope:** Detailed audit of `server/agent/*`, `server/integrations/composio.ts`, `server/ai-service.ts`, and `server/context-builder.ts`, followed by the target **Cly Coordinator + Specialist Capabilities** architecture.

---

## 1. Current Agent Implementation Inventory

### 1.1 Core Orchestrator & Runtime Files

| File | Symbol(s) | Responsibility | Verified Status |
| :--- | :--- | :--- | :--- |
| `server/agent/types.ts` | `AgentStatus`, `InquiryLifecycleStage`, `AgentContext`, `AgentInput`, `AgentOutput`, `ToolDefinition`, `DecisionPolicy`, `PendingHumanApprovalAction` | Type contracts for state, tools, security, and decisions | Clean type design; **ignored by `tsc --noEmit` because `tsconfig.json` only includes `src/`** |
| `server/agent/state.ts` | `AgentState` | Tracks lifecycle status (`IDLE` → `UNDERSTANDING` → `PLANNING` → `EXECUTING_TOOL` → `WAITING_FOR_USER` / `WAITING_FOR_APPROVAL` → `COMPLETED` / `FAILED`), `steps[]`, `toolCalls[]`, `artifacts[]`, `pendingApproval`, `progressEvents[]` | Verified (`verify-agent-foundation.ts` 17/17 pass) |
| `server/agent/registry.ts` | `ToolRegistry` | Registers tools, validates input against `tool.schema.fields`, enforces `security.requiresAuth` & `security.requiresApproval`, invokes `tool.execute()` | Verified for core tools; **validation silently bypassed for Composio tools because they lack `schema.fields`** |
| `server/agent/decision-boundary.ts` | `DeterministicRuleDecisionPolicy` | Heuristic fallback implementation of `DecisionPolicy` (`classifyIntent`, `selectNextCapability`, `evaluateHumanReviewRequirement`) | Has routing bug on line 72 (`!context.opportunity?.title` routes non-URL queries to `retrieve_web`) |
| `server/agent/jev-client.ts` | `JevClient` | HTTP client for `https://api.typesafe.ai/v1/systemone` using `TYPESAFE_API_KEY` | Functional HTTP wrapper; fails safely when key missing/invalid |
| `server/agent/jev-decision-policy.ts` | `JevDecisionPolicy` | Decomposes intent/capability/review into narrow yes/no/choice System One questions and composes capabilities in code | Has stale property references (`lifecycleStage`, `userProfile.name`, `voiceProfile.tone`) and stage `'track'` outside union |
| `server/agent/agent.ts` | `ClnchAgent` | Main orchestrator executing the inquiry pipeline | Functional skeleton; has 4 critical architectural defects documented in Section 3 |
| `server/agent/inquiry-context.ts` | `classifyWebContent`, `buildNaturalInitialResponse`, `buildContextualSuggestedActions`, `buildContentArtifacts` | Content classification (14+ categories), natural initial replies, suggested actions, artifact creation | Good domain logic; relies heavily on regex/heuristics on URL-entry when Gemini isn't called |
| `server/agent/supabase-client.ts` | `getServerSupabase`, `resolveUserProfile` | Fetches `user_profiles` & latest `voice_profiles` using caller Bearer token | Does **not** return `userId` to `server.ts` |

### 1.2 Registered Tools Audit

#### Core Tools (`server/agent/tools/index.ts` → `registerAllClnchTools`)

| Tool Name | `security.requiresAuth` | `security.isMutation` | `security.requiresApproval` | Real Behavior |
| :--- | :--- | :--- | :--- | :--- |
| `retrieve_web` | `false` | `false` | `false` | Calls `scrapeUrl` (Firecrawl) & extracts metadata/preview (`retrieve-web.tool.ts`) |
| `get_context` | `true` | `false` | `false` | Reads `context.opportunity`, `pageContent`, `conversationHistory` (`get-context.tool.ts`) |
| `get_profile` | `true` | `false` | `false` | Reads `context.userProfile` & `context.voiceProfile` (`get-profile.tool.ts`) |
| `assess_fit` | `false` | `false` | `false` | Calls `assessOpportunityFit` (Gemini) via `ai-service.ts` (`assess-fit.tool.ts`) |
| `prepare_action` | `true` | `true` | **`true`** | Calls `prepareActionPlan` (Gemini) to return a draft `ClnchPreparedAction` (`prepare-action.tool.ts`) |
| `request_approval` | `true` | `true` | **`true`** | Packages a `PendingHumanApprovalAction` gate payload (`request-approval.tool.ts`) |

#### Composio Tools (`server/integrations/composio.ts` → `createComposioAgentTools`)

Registered at server boot in `server.ts` lines 50–53 (`composio_check_calendar`, `composio_search_emails`, `composio_create_external_task`), **outside** `registerAllClnchTools`:

1. `composio_check_calendar`
2. `composio_search_emails`
3. `composio_create_external_task`

---

## 2. Verification Test Baseline (Measured Directly)

| Test Suite | Command | Passed | Failed | Root Cause of Failures |
| :--- | :--- | :--- | :--- | :--- |
| `verify-agent-foundation.ts` | `npx tsx server/agent/verify-agent-foundation.ts` | **17** | **0** | — |
| `verify-agent-tools.ts` | `npx tsx server/agent/verify-agent-tools.ts` | **57** | **0** | — |
| `verify-intelligent-inquiry.ts` | `npx tsx server/agent/verify-intelligent-inquiry.ts` | **41** | **0** | — |
| `verify-jev-decision.ts` | `npx tsx server/agent/verify-jev-decision.ts` | **30** | **10** | 9 failures: `TYPESAFE_API_KEY` unset (expected env failure + `401` on live API call). 1 logic failure: `"Tell me about the criteria"` with empty `opportunity` routed to `retrieve_web` instead of `get_context` due to `decision-boundary.ts` line 72. |

*(Note: `npm run lint` only checks `src/` per `tsconfig.json`; backend TypeScript files have not been typechecked in CI.)*

---

## 3. Critical Code-Level Defects in Current Agent Layer

### Defect 1: Composio Tools Break `ToolDefinition` Contract & Bypass Approval Gate
In `server/integrations/composio.ts` lines 239–322, `createComposioAgentTools()` returns objects cast/injected into `agentRegistry.register(...)` (cast via `server.ts` or missing strict check because `server/` is excluded from `tsconfig.json`):
- They define `parameters: { type: 'object', properties: ... }` instead of `schema: { fields: ... }`. `ToolRegistry.validateInput()` checks `tool.schema?.fields`, so **no input validation runs**.
- They **completely omit `security: { requiresAuth, isMutation, requiresApproval }`**. In `ClnchAgent.execute()`, `if (toolDef?.security.requiresApproval)` evaluates `undefined`—meaning **`composio_create_external_task` (which creates external tasks/issues) lacks the mandatory Human Approval Gate**!
- Additionally, neither `JevDecisionPolicy` nor `DeterministicRuleDecisionPolicy` includes any Composio tool in `CoreCapabilityName`, so `ClnchAgent` can never select or route to Composio tools automatically.

### Defect 2: `userId` Never Propagates from Express to `ClnchAgent`
- `server.ts` lines 363–374 call `resolveUserProfile(authHeader)` which returns `{ userProfile, voiceProfile }` without `userId`.
- `clnchAgent.execute({ inquiry, sessionId, context, attachments })` receives `userId === undefined`.
- `ToolRegistry.execute()` line 130 blocks execution of any tool with `security.requiresAuth: true` (`get_context`, `get_profile`, `prepare_action`, `request_approval`) with `"Tool ... requires an authenticated user session."`
- Note: `verify-jev-decision.ts` Step 7 passes `userId: 'usr_e2e_jev'`, masking this production wiring bug in unit verification.

### Defect 3: `prepare_action` Short-Circuit Prevents Drafting Content
- In `server/agent/agent.ts` lines 244–269, when `capabilityDecision.capability === 'prepare_action'`, `ClnchAgent` inspects `toolDef?.security.requiresApproval` **before** calling `prepare_action.execute()`.
- Because `prepare_action` sets `requiresApproval: true`, `ClnchAgent` immediately halts and returns a generic `pendingApproval` carrying empty/raw `capabilityDecision.parameters` instead of executing `prepareActionTool` (which only *drafts* a `ClnchPreparedAction` via Gemini without mutating external state!).
- Distinction required: **Drafting/preparing** (`prepare_action`) is safe to execute in order to generate the exact preview payload; **applying/sending/mutating** the prepared action requires the Human Approval Gate.

### Defect 4: Routing & Schema Drift in Decision Policies
- `server/agent/decision-boundary.ts` line 72:
  ```ts
  if (text.startsWith('http://') || text.startsWith('https://') || !context.opportunity?.title) {
    return { capability: 'retrieve_web', ... };
  }
  ```
  Every general question without a selected opportunity routes to `retrieve_web` (even with no URL), failing `retrieve_web` input validation.
- `server/agent/jev-decision-policy.ts`:
  - Reads `context.lifecycleStage` (interface uses `context.currentStage`)
  - Reads `context.userProfile?.name` (interface uses `fullName` / `preferredName`)
  - Reads `context.voiceProfile?.tone` (interface uses `toneSchema`)
  - Maps `'status_update'` to `'track'`, which is not in `InquiryLifecycleStage`.

### Defect 5: Direct URL Path Bypasses Gemini & Multimodal Reasoning
- `server/agent/agent.ts` lines 67–220 execute `retrieve_web` + `classifyWebContent` + template string builder `buildNaturalInitialResponse(...)` and return immediately.
- Even when `GEMINI_API_KEY` is configured, URL understanding uses regex heuristics instead of LLM comprehension for unfamiliar pages, research papers, or non-opportunity forms, and cannot handle hybrid inputs (URL + user question + uploaded document/screenshot).

---

## 4. Target Agent Architecture: Cly Coordinator + Specialist Capabilities

Per the Master Implementation Instructions and `DESIGN.md`, CLNCH must present **one coherent assistant (Cly)** backed by modular specialist capabilities—**without introducing duplicate orchestrators or competing frameworks**.

```
                    ┌──────────────────────────────────────────┐
                    │       Cly Coordinator (ClnchAgent)       │
                    │  Single orchestrator, unified persona,   │
                    │  SSE progress stream, Human Approval Gate│
                    └────────────────────┬─────────────────────┘
                                         │
          ┌──────────────────────────────┼──────────────────────────────┐
          ▼                              ▼                              ▼
┌───────────────────┐        ┌───────────────────────┐      ┌──────────────────────┐
│  Understanding &  │        │   Planning, Memory &  │      │   Verified Action &  │
│  Intake Specialists│       │   Decision Specialists│      │   Connector Layer    │
├───────────────────┤        ├───────────────────────┤      ├──────────────────────┤
│ • Web Reader      │        │ • Content vs Intent   │      │ • Draft & Prepare    │
│   (Firecrawl)     │        │   Classifier          │      │   (safe execution)   │
│ • Vision / Screen │        │ • Fit & Gap Assessor  │      │ • Human Approval Gate│
│   (Gemini Vision) │        │   (evidence-backed)   │      │   (mandatory on all  │
│ • Document Parser │        │ • Workspace Memory    │      │    writes/sends/     │
│   (PDF/Doc adapt.)│        │   Retriever           │      │    status changes)   │
│ • Voice Input/STT │        │ • Policy Boundary     │      │ • Composio / MCP     │
└───────────────────┘        └───────────────────────┘      │   Adapters (uniform  │
                                                            │   ToolDefinition)    │
                                                            └──────────────────────┘
```

### Key Architectural Contracts to Enforce in Phase 1+
1. **Include `server/` in TypeScript typechecking** (dedicated `tsconfig.server.json` or unified check) so schema/security mismatches fail at build time.
2. **Uniform `ToolDefinition` across all internal, Composio, and MCP tools:** Every tool—core or external—must declare typed `schema.fields` and explicit `security` flags (`requiresAuth`, `isMutation`, `requiresApproval`, `consequence`).
3. **Separate Preparation from Execution:** Drafting tools (`prepare_action`) run to build a concrete, inspectable preview (`ClnchPreparedAction`), while external execution (`execute_approved_action` / `composio_create_external_task` / status mutations) only runs *after* explicit user confirmation and audit logging.
4. **Understand Before Recommending:** Replace the URL-branch template shortcut with a unified understanding pipeline that classifies content type separately from user intent, handles non-opportunity inputs (articles, code repos, PDFs, screenshots, general tasks), and surfaces uncertainty/missing facts explicitly.
