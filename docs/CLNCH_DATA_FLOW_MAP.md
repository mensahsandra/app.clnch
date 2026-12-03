# CLNCH Data Flow Map (Current vs. Target Architecture)

**Purpose:** Trace every end-to-end input, transformation, API hop, and output surface currently implemented in CLNCH, isolating verified flows from broken, bypassed, or simulated hops.

---

## 1. End-to-End Flow Matrix

| Entry Surface | User Input Types Accepted in UI | Actual Transport & Backend Handler | AI / Parsing Engine Invoked | Output / Storage Target | Verified Flow Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Home Input (`AMAPage.tsx`)** | Text, URLs, Images (via attachment or paste) | `executeAgentInquiry()` → `POST /api/agent/inquiry` → `ClnchAgent.execute()` | **URL branch:** Firecrawl only (no Gemini). **Text/Image branch:** `JevDecisionPolicy` → Gemini (`chatWithOpportunityCoach`) if `GEMINI_API_KEY` set | `application_sessions` + `application_answers` (Supabase + `localStorage`), `ChatsPage` | **Partial / Broken on URL & Auth tools** |
| **Floating Capture (`FastCaptureModal.tsx`)** | Link, Text, Screenshot (`image/*,.txt,.md,.pdf` in `<input>`) | `FastCaptureContext.runCapture()` → `executeAgentInquiry()` OR `processOpportunityUrl()` | Images accepted (capped at 4); **`.txt`, `.md`, `.pdf` filtered out at line 399**. `screenshots` param is **dropped** in `FastCaptureContext.runCapture()` | `ChatsPage` or `FoundPage` (`opportunities`) | **Broken for Documents & FastCapture Screenshots** |
| **Chat Timeline (`ChatsPage.tsx`)** | Text, Voice (Web Speech), Images | `executeAgentInquiry()` → `POST /api/agent/inquiry` | `JevDecisionPolicy` → `ClnchAgent` → `chatWithOpportunityCoach` | Appends `application_answers` + updates session `metadata.artifacts` | **Working (when Gemini & auth/fallback cooperate)** |
| **Legacy Chat (`ChatPage.tsx`)** | Text, Voice | `chatWithAssistant()` → `POST /api/chat`, `assessFit()` → `POST /api/assess` | Gemini directly (`server/ai-service.ts`) | `application_answers` + `OpportunitiesContext` | **Working (bypassing `ClnchAgent`)** |
| **Opportunity Side Panel (`RightPanel.tsx`)** | Click "Assess my fit", Chat, "Mark as Filed" | `POST /api/assess`, `POST /api/chat`, `POST /api/prepare-action` | Gemini directly | `HumanApprovalModal` → Supabase `opportunities` update + `activityLogService` | **Working (bypassing `ClnchAgent`)** |
| **Voice Input in Chat (`ChatsPage.tsx`, `LiveVoiceVisualizer.tsx`)** | Microphone audio | Browser `SpeechRecognition` / `webkitSpeechRecognition` + `AudioContext` `AnalyserNode` | Browser Web Speech API (client-side); no server transcription | Live transcript populates chat composer; `audioLevels` drive real mic bars | **Working (Browser-dependent; no server STT fallback)** |
| **Voice Tone Profiling (`VoiceProfileCapture.tsx`)** | 30s `MediaRecorder` (`audio/wav`) | `voiceProfileService.uploadVoiceProfile()` → `POST ${SUPABASE_URL}/functions/v1/profile-voice` | Legacy Edge Function: OpenAI Whisper (or hardcoded mock transcript if no key) + Gemini/Claude tone summary | `voice_profiles` table in Supabase | **Legacy Edge Path (no Express `/api` route; falls back to mock transcript)** |
| **Document / File Imports (`ImportsPage.tsx`)** | `.pdf`, `.md`, `.txt`, `.json`, `.png`, `.jpg` | None (pure `setTimeout` inside `ImportsPage.tsx`) | **Simulated** (`if (name.includes(...))` hardcoded strings) | `localStorage` (`clnch_workspace_imports` / `memories`) | **Simulated / Non-functional** |
| **Workflows & Monitors (`WorkflowsPage.tsx`, `MonitoringContext.tsx`)** | Routine schedules, source URLs, alert conditions | `MonitoringContext` calls `POST /api/monitors` (Firecrawl). `WorkflowsPage` calls `MemoryContext.triggerWorkflowCheck()` | None on `WorkflowsPage` | `localStorage` (`clnch_workspace_workflows`, `clnch_web_monitors`) | **Monitors: Firecrawl outbound only (no webhook receiver). Workflows: Simulated local logs** |
| **Connectors (`ConnectorsManager.tsx`)** | Composio OAuth, Custom MCP/Webhook URL | `/api/composio/*`, `/api/connectors/custom*` | Composio SDK (`composio-core`) or HTTP `GET` probe | Composio cloud + `.data/custom-connectors.json` | **Composio wired; Custom/MCP stubbed; Agent tools disconnected** |
| **Chrome Extension (`extension/`)** | Page form focus & debounced typing | `content.js` → `background.js` → Supabase client + `POST /functions/v1/refine` | Legacy Edge Function `refine` (or local string polish) | `application_answers` (Supabase) + DOM form injection | **Working against Legacy Edge Function** |
| **Recap & Export (`WrapPage.tsx`, `workbookExport.ts`)** | User activity events, goals, tasks, manual interviews | Client-side `activityLogService` + `XLSX.writeFile` / `Blob` CSV | Deterministic client aggregation (no AI inference) | Local `.xlsx` / `.csv` download; `localStorage` | **Working (Local-only persistence)** |

---

## 2. Detailed Sequence Walkthroughs of Critical Paths

### 2.1 Primary Inquiry Flow (`AMAPage` / `ChatsPage` → `/api/agent/inquiry`)

```
[Frontend: AMAPage / ChatsPage]
   │  POST /api/agent/inquiry { inquiry, sessionId, context, attachments }
   │  Headers: Authorization: Bearer <supabase_jwt> (optional)
   ▼
[Express: server.ts (line 343)]
   │  1. Calls resolveUserProfile(req.headers.authorization) -> returns { userProfile, voiceProfile }
   │     [BUG] Does NOT extract or return userId!
   │  2. Calls clnchAgent.execute({ inquiry, sessionId, context, attachments }) (userId is undefined!)
   ▼
[Orchestrator: server/agent/agent.ts (ClnchAgent.execute)]
   │  Branch A: Direct URL detected (starts with http/https or bare domain):
   │     ├─ Executes retrieve_web tool -> Firecrawl scrapeUrl()
   │     ├─ Classifies domain/content heuristically + via JevDecisionPolicy (if TYPESAFE_API_KEY set)
   │     ├─ [GAP] Builds template response via buildNaturalInitialResponse() — NEVER calls Gemini!
   │     └─ Returns responseMessage, contentUnderstanding, suggestedActions, sources/artifacts
   │
   │  Branch B: Non-URL inquiry (text, questions, attachments):
   │     ├─ 1. Understands intent via decisionPolicy.classifyIntent()
   │     ├─ 2. Plans next capability via decisionPolicy.selectNextCapability()
   │     │       [BUG] DeterministicRuleDecisionPolicy line 72 sends ALL no-opportunity
   │     │             queries to retrieve_web even when no URL exists!
   │     ├─ 3. Checks Human Approval Gate:
   │     │       [BUG] If capability === 'prepare_action', intercepts BEFORE executing prepare_action
   │     │             so draft content is never generated before modal opens!
   │     ├─ 4. Executes tool via ToolRegistry.execute():
   │     │       [BUG] Tools with security.requiresAuth=true (get_context, get_profile,
   │     │             prepare_action, request_approval) FAIL when userId is undefined!
   │     └─ 5. Falls back to chatWithOpportunityCoach() (Gemini) with conversationHistory + attachments
   ▼
[Frontend: ChatsPage / AMAPage]
   └─ Persists messages to sessionService (Supabase application_answers + localStorage metadata)
      Renders RichMessageContent, ContextualActionsBar, ArtifactsPanel, or HumanApprovalModal
```

### 2.2 Broken Multimodal Ingestion Paths (Screenshots & Documents)

1. **`FastCaptureFAB.tsx` → `FastCaptureContext.tsx`:**
   - `FastCaptureModal` allows attaching images into `screenshots: Array<{ name, mimeType, data }>`.
   - `FastCaptureModal` calls `runCapture(payload)` in `FastCaptureContext.tsx`.
   - `FastCaptureContext.runCapture()` constructs the `executeAgentInquiry(...)` call **without passing `payload.screenshots`** in the `attachments` argument. Uploaded screenshots from FastCapture never reach `/api/agent/inquiry`.
2. **Document Drop (`PDF`, `MD`, `TXT`) in `FastCaptureModal.tsx`:**
   - Line 665 sets `<input accept="image/*,.txt,.md,.pdf" />`.
   - Line 399 `handleFilesSelected` filters `Array.from(files).filter((f) => f.type.startsWith('image/'))`, silently discarding `.txt`, `.md`, and `.pdf` files before state is even updated.
3. **Document Import (`ImportsPage.tsx`):**
   - `handleFiles()` wraps a `setTimeout(..., 800)` and checks `file.name.toLowerCase().includes(...)` / `.endsWith('.pdf')` to emit static mock text. Neither `FileReader`, PDF text extraction, nor Gemini multimodal/Dolphin document parsing is invoked.

### 2.3 Target Unified Multimodal & Evidence-Backed Data Flow (Phase 1+ Direction)

```
[Unified User Input: URL | Text | Question | Image/Screenshot | PDF/Doc | Voice Transcript]
   │
   ▼  (POST /api/agent/inquiry or SSE stream /api/agent/inquiry/stream)
[Express Gateway]
   │  Verify Supabase JWT -> pass verified { userId, userProfile, voiceProfile, activeConnectors }
   ▼
[Cly Coordinator (ClnchAgent)]
   ├─ Step 1: Normalize & Retrieve Input
   │    ├─ URL -> retrieve_web (Firecrawl + sanitized text)
   │    ├─ Image/Screenshot -> Vision Understanding (Gemini multimodal parts)
   │    ├─ PDF/Document -> Document Parser Adapter (PDF text/layout extraction + Gemini synthesis)
   │    └─ Text/Voice -> Direct normalized context
   ├─ Step 2: Separate Content Type from User Intent (Never force into opportunity category)
   ├─ Step 3: Load Relevant Verified Memory & Connector Context (if authorized)
   ├─ Step 4: Reason & Synthesize Evidence-Backed Response (distinguish facts vs. unknowns)
   ├─ Step 5: Emit Streaming Progress Events (SSE) + Artifacts + Contextual Actions
   └─ Step 6: Pause at Human Approval Gate before ANY external write / state mutation / send
```
