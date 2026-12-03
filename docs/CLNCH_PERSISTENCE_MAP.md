# CLNCH Persistence Map (Phase 0 Validated)

**Purpose:** Document every persistence store across Supabase (PostgreSQL + RLS), browser `localStorage`, extension `chrome.storage.local`, and server filesystem (`.data/`), identifying split-brain state, schema/trigger bugs, and security/multi-tenancy gaps.  
*(Constraint: No database schema or data migrations performed in Phase 0.)*

---

## 1. Supabase PostgreSQL Tables & Migrations (`supabase/migrations/*`)

### 1.1 Schema Inventory (9 Migration Files)

| Migration File | Scope | Key Columns & Constraints |
| :--- | :--- | :--- |
| `001_opportunities_table.sql` | `opportunities` table + RLS | `id`, `link`, `organization`, `category`, `requirements[]`, `deadline`, `status`, `user_id` |
| `002_voice_profiles.sql` | `voice_profiles` table + RLS | `id`, `user_id`, `transcript`, `tone_schema`, `duration_seconds`; includes `anon` select/insert when `user_id IS NULL` |
| `003_application_sessions_and_answers.sql` | `application_sessions`, `application_answers` + RLS | Sessions: `opportunity_*`, `status`, `last_message_preview`. Answers: `session_id` FK, `role`, `content`, `field_name`, `raw_answer`, `refined_answer`. Both include `anon` policies for `user_id IS NULL` |
| `004_user_profiles_and_onboarding.sql` | `user_profiles`, `user_tips`, `handle_new_user()` trigger | `user_id` unique NOT NULL, `full_name`, `preferred_name`, `background`, `role_type`, `goals`, `opportunity_types[]`, `theme`, `onboarding_*`, `spotlight_*`, `extension_installed` |
| `005_session_lifecycle_and_inquiry.sql` | Alters `application_sessions` | Adds `inquiry_query`, `current_stage` (default `'inquiry'`), `metadata JSONB` |
| `005_add_whatsapp_to_user_profiles.sql` | Alters `user_profiles` | Adds `whatsapp_number TEXT` |
| `006_fix_user_profiles_unique_user_id.sql` | Alters `user_profiles` | Adds `UNIQUE (user_id)` constraint |
| `007_add_opportunity_details_columns.sql` | Alters `opportunities` | Adds `title`, `description`, `location`, `award_value`, `eligibility_regions[]`, `application_url`, `urgency`, `monitor_status`, `monitor_goal`, `monitor_id`, `last_checked_at`, `change_summary`; expands `status` check |
| `008_fix_handle_new_user_security.sql` | Replaces `handle_new_user()` trigger | Sets explicit `search_path = public`, revokes anon/authenticated execute |

### 1.2 Critical Schema & RLS Findings

1. **Broken `handle_new_user()` Trigger in Migration `008`:**
   - Migration `004` defines `user_profiles` with `(id, user_id NOT NULL DEFAULT auth.uid(), full_name, ...)` and **no `email` column**.
   - Migration `008` rewrote `handle_new_user()` to run:
     `INSERT INTO public.user_profiles (id, email, full_name, created_at, updated_at) VALUES (NEW.id, NEW.email, ...)`
   - Because `email` does not exist on `user_profiles` (per migrations `001`–`008`) and `user_id` is omitted (while `auth.uid()` is typically `NULL` inside an `auth.users` signup trigger context), executing `008`'s trigger function on user signup risks failing with column/constraint errors unless `user_profiles` was altered out-of-band in the live DB.
2. **Duplicate Migration Sequence Numbers:** Two files share prefix `005_` (`20260613000000_005_session_lifecycle_and_inquiry.sql` and `20260703185602_005_add_whatsapp_to_user_profiles.sql`), ordered only by timestamp.
3. **Unused Columns in Frontend Mappers (`OpportunitiesContext.tsx`):**
   - Migration `007` adds `monitor_status`, `monitor_goal`, `monitor_id`, `last_checked_at`, and `change_summary` to `opportunities`, but `mapRowToOpportunity()` in `src/context/OpportunitiesContext.tsx` lines 51–55 hardcodes all five monitor fields to `undefined`!
4. **Demo/Anon RLS Exposure:** `voice_profiles`, `application_sessions`, and `application_answers` grant `SELECT`/`INSERT` (and `UPDATE` on sessions) to `anon` whenever `user_id IS NULL`. Any unauthenticated caller can read all null-`user_id` demo rows in the shared Supabase project.

---

## 2. Browser `localStorage` & Extension Storage Map

### 2.1 `localStorage` Keys Audit (`src/`)

| Storage Key | Owning Module | Contents Stored | Synced to Backend? | Risk / Gap |
| :--- | :--- | :--- | :--- | :--- |
| `clnch_active_user`, `clnch_active_session` | `AuthContext.tsx` | Cached Supabase `User` & `Session` JSON | Reconciled with `supabase.auth` | Intentionally never cleared if `getSession()` returns null inside iframe (manual signout only); can retain stale JWTs |
| `clnch_onboarding_<userId>` | `OnboardingContext.tsx` | Onboarding steps, profile fields, spotlight tour progress | **Yes** (`user_profiles`) | Safe per-user cache |
| `clnch_sessions_metadata` | `sessionService.ts` | Per-session `current_stage`, `assessment`, `preparedActions` | **Split** (`application_sessions.metadata` also exists in Supabase) | Split-brain: `sessionService` reads/writes local cache alongside Supabase rows |
| `clnch_local_sessions` | `sessionService.ts` | Full fallback session list | **No** (fallback only) | Diverges from Supabase if network/RLS fails |
| `clnch_local_answers_<sessionId>` | `sessionService.ts` | Full fallback message history | **No** (fallback only) | Same split-brain fallback risk |
| `clnch_pinned_session_ids` | `sessionService.ts` | Pinned session IDs | **No** | Lost across devices/browsers |
| `clnch_workspace_memories` | `MemoryContext.tsx` | User memory facts (seeded with 4 defaults) | **No** | 100% client-local; not accessible to server `ClnchAgent` |
| `clnch_workspace_wiki` | `MemoryContext.tsx` | Wiki playbooks & notes (seeded with 3 defaults) | **No** | 100% client-local |
| `clnch_workspace_reminders` | `MemoryContext.tsx` | Reminders (seeded with 4 defaults) | **No** | 100% client-local; no backend delivery |
| `clnch_workspace_about_you` | `MemoryContext.tsx` | Professional/Casual/Personal summaries | **No** | 100% client-local; regenerated via string templates |
| `clnch_workspace_imports` | `MemoryContext.tsx` | Simulated file import previews | **No** | Stores mock text outputs |
| `clnch_workspace_workflows` | `MemoryContext.tsx` | Workflow definitions, logs, **hardcoded demo email** | **No** | 100% client-local; no server scheduler |
| `clnch_activity_events` | `activityLogService.ts` | Append-only activity events | **No** | 100% client-local; drives `WrapPage` & `.xlsx` export |
| `clnch_goals`, `clnch_tasks`, `clnch_uni_applications`, `clnch_job_opportunities`, `clnch_interview_records` | `activityLogService.ts` | Goals, tasks, university & job trackers, manual interviews (seeded with defaults) | **No** | 100% client-local |
| `clnch_web_monitors`, `clnch_monitoring_enabled` | `MonitoringContext.tsx` | Monitored URLs, status, summaries | **Partial** (`POST /api/monitors` creates Firecrawl job, local state never receives updates) | No webhook receiver updates `status`/`changeSummary` |
| `clnch_composio_api_key` | `composioService.ts` | User-entered Composio API key synced to `/api/composio/key` | **Ephemeral server memory** | Storing API key in browser `localStorage` exposes credential to XSS; server key lost on restart |
| `clnch_theme`, `clnch_accent` | `ThemeContext.tsx` | Theme (`warm`/`forest`/`clay`/`system`) & accent color | Partial (`theme` in `user_profiles`) | Functional |

### 2.2 Chrome Extension (`chrome.storage.local` in `extension/config.js`)
- Stores `clnch_supabase_url`, `clnch_supabase_anon_key`, and `clnch_session` (`access_token`, `refresh_token`, `expires_at`).
- `DEFAULT_CONFIG` embeds a fallback Supabase project URL and public anon key (safe as public anon key, though tightly coupled to one project).

---

## 3. Server Filesystem & Process-Memory Persistence

| Storage Location | Owning Module | Contents | Multi-User / Production Risk |
| :--- | :--- | :--- | :--- |
| `.data/custom-connectors.json` | `server/integrations/customConnectors.ts` | Custom MCP / Webhook connector configs (`id`, `name`, `type`, `endpointUrl`, `authType`, `credentialPreview`) | **Single-tenant global file** (no `userId` scoping or RLS). **Drops raw auth credentials** on save (`credentialPreview` only masks characters), making future authenticated MCP tool calls impossible without re-architecture. |
| `process.env.COMPOSIO_API_KEY` | `server/integrations/composio.ts` via `POST /api/composio/key` | Runtime Composio key mutated in-process | Global across all server requests (not per-user) and wiped on server restart. |

---

## 4. Target Persistence Architecture (Planned for Later Phases)

To eliminate client-only silos and make Cly genuinely persistent and multi-device without breaking existing data:
1. **Unify Session State:** Read/write `application_sessions.metadata` (stage, artifacts, contentUnderstanding, preparedActions) strictly through Supabase with optimistic client cache rather than separate `clnch_sessions_metadata` drift.
2. **Add Backend Workspace Tables (Future Phase):**
   - `user_memories` & `workspace_artifacts` (migrating `MemoryContext` out of `localStorage` while preserving local fallback during transition)
   - `workflows`, `workflow_runs`, `workflow_events` (backed by server scheduler + SSE stream)
   - `approval_audit_log` (immutable record of every `HumanApprovalModal` prompt, user decision, and executed external effect)
   - `user_connectors` / encrypted secret storage (replacing `.data/custom-connectors.json` and `localStorage` API key sync)
3. **Purge Hardcoded Personal Emails/Handles:** Remove personal email and GitHub handle fallbacks from `ConnectorsManager.tsx`, `SettingsPage.tsx`, `MemoryContext.tsx`, and `WorkflowsPage.tsx`.
