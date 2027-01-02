# Opportunity extraction

Glass-box extraction for a shared post or URL. CLNCH drafts fields. It saves nothing until the user adds a reason and confirms.

## Flow

```mermaid
flowchart TD
  share[Shared post or URL] --> extract[POST /api/opportunities/extract]
  extract --> fetch{URL only?}
  fetch -->|yes| retrieve[Web retrieval / Reddit JSON / X via providers]
  retrieve -->|fail| paste[Ask the user to paste the text]
  retrieve -->|ok| model[ROUTE_EXTRACTION chain]
  fetch -->|no| model
  model --> draft[Strict JSON draft, unknown = null]
  draft --> card[Confirm card: suggested fields, unverified deadline]
  card --> decide{User confirms with a reason?}
  decide -->|dismiss| drop[Nothing saved]
  decide -->|confirm| save[Existing opportunities row + activity log]
```

## Schema

`server/extraction/schema.ts` keeps:

- title, organisation, programme/role, type
- deadline date + deadline_text
- eligibility, funding, link, location
- evidence quotes per field

Unknown stays `null`. Dates are kept only when a real `YYYY-MM-DD` value is present **and** the source text actually states that date. CLNCH does not invent a deadline from a vague phrase.

## Confirm gate

- `POST /api/opportunities/extract` is authenticated, rate limited, and returns `saved: false`.
- The web Captures and Opportunities views, and the desktop ReasonCard for job/opportunity captures, show a one-tap confirm card.
- Confirm requires `confirm: true` and an explicit reason.
- Dismiss discards the draft.
- Duplicates are matched by URL or title and reported as `already saved`.
- After save, the user can still run Evaluate fit separately.

WhatsApp still stores the original capture. Suggested extraction fields stay unconfirmed until the user replies `CONFIRM` plus a reason.

## Fetch notes

- Reddit comment URLs are rewritten to `old.reddit.com/...json` when possible.
- X / Twitter URLs go through the existing retrieval providers. If fetch fails, the API asks for pasted text.
- No portal login and no auto-apply.

## Tests

```bash
npm run test:extraction
```
