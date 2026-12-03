# CLNCH Web Intelligence & Usage Observability Architecture

## Overview

CLNCH separates external web intelligence into three distinct capabilities coordinated by a centralized `WebRetrievalRouter` (`/server/web/router.ts`), keeping all provider secrets strictly on the server:

| Capability | Primary Provider | Optional / Fallback Provider | Role in CLNCH |
| :--- | :--- | :--- | :--- |
| **Web Discovery** | **Tavily** (`/server/web/providers/tavily.ts`) | **Exa** (`EXA_API_KEY` optional) | Searches across the open web and returns cited source references without substituting synthetic AI answers for verified pages. |
| **Web Retrieval** | **Firecrawl v2** (`/server/web/providers/firecrawl.ts`) & **Firecrawl Alexandria** (`/server/web/providers/alexandria.ts`) | **TinyFish** (bounded fallback) / **Jina Reader** (opt-in extensible adapter) | Extracts primary webpage markdown via Firecrawl `/v2/scrape` (`onlyMainContent: true`) and discovers/executes specialized structured connectors via Alexandria `/v2/search` (`sources: ["alexandria"]`). |
| **Web Interaction** | **TinyFish** (`/server/web/providers/tinyfish.ts`) | **Firecrawl v2** (if static works) | Read-only interactive browser retrieval (`https://agent.tinyfish.ai/v1/automation/run`) for JS-heavy, multi-step, or bot-blocked pages. |

All providers normalize outputs into `WebRetrievalResult` (`/server/web/types.ts`), preserving `url`, `provider`, `capability`, `retrievedAt`, `status` (`success | partial | failed`), `sources`, `provenance`, `routing`, and `usageAttribution`.

---

## Firecrawl v2 & Unrestricted Alexandria Integration

1. **Firecrawl v2 Migration**: Uses `POST https://api.firecrawl.dev/v2/scrape` (`onlyMainContent: true`, `formats: ['markdown']`), checking both HTTP status and `data.metadata.statusCode` for blocked/error target pages.
2. **Alexandria Dynamic Tool Flow (`/server/web/providers/alexandria.ts`)**:
   - **Discover (Free — 0 credits)**: `POST https://api.firecrawl.dev/v2/search` with `{ query, sources: ['alexandria'], toolDetail: 'full', limit }`. Discovery never relies on a hardcoded tool catalog and is recorded as `discovery_free` (`$0.00`).
   - **Schema Validation Without Artificial Spending Caps**: CLNCH validates required fields and parameter types against the discovered tool's live `inputSchema` before calling `/v2/scrape`, while **imposing zero application-level credit limits, session caps, or unpriced-tool blocks**.
   - **Entitlements & Transparent Provider Errors**: Alexandria execution follows Firecrawl's actual account entitlements and trial allowance. Upstream HTTP `402` quota/entitlement responses are surfaced transparently as `QUOTA_EXCEEDED` and HTTP `429` responses as `RATE_LIMIT`.

---

## Usage Metering, Cost Attribution & PostHog Observability

CLNCH consolidates product analytics and AI/provider observability on **PostHog** while preserving **Supabase** as the authoritative financial usage ledger in `/server/usage/`:

- **Per-User & Account/Tenant Attribution (`/server/usage/ledger.ts`, `/server/usage/auth.ts`)**: Even when shared server API keys are used, every execution is attributed to verified internal `userId`, `accountId`/`tenantId`, `sessionId`, `requestId`, `feature`, `provider`, `providerCapability`, `latencyMs`, `retryCount`, and `nativeUsageUnits`.
- **Append-Only Persistent Ledger**: Stored in Supabase Postgres (`supabase/migrations/20261203010000_010_usage_intelligence_ledger.sql`) with database trigger protection (`trg_usage_events_append_only`) preventing `UPDATE`/`DELETE` mutations and preserving historical records migrated from `alexandria_execution_ledger`. Local development uses an atomic mutex-serialized file ledger (`.data/usage-ledger.json`), while production mode fails explicitly (`UsageStoreUnavailableError`) rather than silently falling back to instance-local files unless `ALLOW_LOCAL_USAGE_FILE_FALLBACK=true`.
- **Honest Cost Attribution (`/server/usage/pricing.ts`)**: Distinguishes explicitly between provider-reported `confirmedCostUsd`, documented/configured `estimatedCostUsd`, `discovery_free` (`$0`), `provider_error`, and `unavailable` pricing—never fabricating confirmed billing figures. Supports manual per-unit USD overrides and invoice reconciliation (`/api/admin/reconcile`).
- **PostHog Backend AI & Provider Observability (`/server/usage/posthog.ts`)**: Uses `posthog-node` to capture `$ai_trace` for agent orchestration, `$ai_generation` (following PostHog AI observability conventions) for Gemini calls, and structured `clnch_provider_request` + `$ai_span` events for Firecrawl, Alexandria, TinyFish, Tavily, Exa, and Jina. Redacts secrets via `redactSecrets()`, strips full private prompts/documents/conversation content, and strictly fails open when `POSTHOG_PROJECT_TOKEN` is absent or delivery fails.
- **PostHog Frontend Product Analytics (`/src/services/analytics.ts`)**: Uses `posthog-js` initialized once with consent gating (`opt_out_capturing_by_default: true`, `respect_dnt: true`) and session-recording input/text masking (`maskAllInputs: true`, `[data-ph-mask]`), identifying Supabase users on sign-in, resetting on logout, and tracking page views, auth, onboarding, captures, research, feature usage, and safe client errors.
- **Non-Blocking Cost Alerts (`/server/usage/alerts.ts`)**: Evaluates monthly spend thresholds, provider spikes, high single-account spend, repeated `402`/`429` quota errors, and invoice reconciliation divergences. Alerts notify operators without ever blocking user workflows.

---

## Security & Operator Access Boundaries

- **Server-Side Keys Only**: `GEMINI_API_KEY`, `FIRECRAWL_API_KEY`, `TINYFISH_API_KEY`, `TAVILY_API_KEY`, `EXA_API_KEY`, `POSTHOG_PROJECT_TOKEN`, and `SUPABASE_SERVICE_ROLE_KEY` reside strictly in `server/` and are redacted from logs/errors/traces. Frontend `VITE_POSTHOG_KEY` is intentionally scoped for public browser ingestion only.
- **User Isolation vs. Operator Console**:
  - `GET /api/usage/me` returns strictly the authenticated caller's own request counts and native usage summary (`401` when unauthenticated).
  - `/admin/usage` and `/api/admin/*` routes (`overview`, `events`, `pricing`, `alerts`, `reconcile`) require server-verified operator authorization (`app_metadata.role === 'admin'` or verified email in `CLNCH_ADMIN_EMAILS`). Ordinary users receive `403 Forbidden` and do not see operator navigation links.
- **SSRF, Prompt Injection & Human Approval Gates**: All URL validation (`validateTargetUrl`, `verifyPublicDnsResolution`), untrusted content isolation (`<external_source_data>`), read-only TinyFish enforcement (`assertReadOnlyBrowserGoal`), and `WAITING_FOR_APPROVAL` human decision gates remain active across all execution paths.

---

## Deployment Environment Variables

- `GEMINI_API_KEY`
- `FIRECRAWL_API_KEY`
- `TAVILY_API_KEY`
- `TINYFISH_API_KEY`
- `EXA_API_KEY` (optional)
- `VITE_POSTHOG_KEY` (frontend project token)
- `VITE_POSTHOG_HOST` (e.g. `https://us.i.posthog.com` or `https://eu.i.posthog.com`)
- `POSTHOG_PROJECT_TOKEN` (backend server-side project token)
- `POSTHOG_HOST` (e.g. `https://us.i.posthog.com` or `https://eu.i.posthog.com`)
- `CLNCH_ADMIN_EMAILS` (comma-separated authorized operator emails)
- `ALLOW_LOCAL_USAGE_FILE_FALLBACK` (`false` in production)
