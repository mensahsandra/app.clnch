# Opportunity Tracker

One place to see every opportunity the user is working on or interested in.

## Navigation

The Capture workspace tab **Threads** is replaced by **Opportunities**. Existing thread data is not deleted. Open `/captures?tab=threads` or `/threads` (redirects there) to reach the deprecated Threads view.

`/found` remains the older Found list. `/opportunities` is the tracker.

## Record

Each `public.opportunities` row can now carry tracker fields: organisation, programme/role, type, tracker status, status evidence, funding, sortable date, deadline text, deadline verification, next action, URL, fit (`Energy` / `Related` / `Other`), required `user_reason`, source, links to `items` and `opportunity_evaluations`, and `last_activity_at`.

Status history lives in `public.opportunity_activity`.

## Why extend `opportunities`

Found, Tracking, Discover, and opportunity memory already use `public.opportunities`. A parallel tracker table would split one pursuit across two records. Migration `20261231020000_020_opportunity_tracker.sql` extends that table and adds the activity log.

Existing rows are mapped onto the new status list. `user_reason` is backfilled from `original_capture_note` or a migration label so no row is dropped. New tracker writes still require a real reason.

## Trust rules

- Dates are stored only when a real `YYYY-MM-DD` value is known. Otherwise the UI shows `not found` / `date not found`.
- Every status change requires an evidence line and is logged.
- AI or capture suggestions stay in `suggested_fields` until the user confirms them.
- Deadlines from AI or a page fetch stay unverified until the user confirms against the official page.
- **Check deadline** fetches the official URL and shows found text. It never writes the date by itself.

## Activity suggestions

When a capture or email looks like a submission confirmation, interview invite, or offer, the tracker can propose a status change. The user must accept it. Nothing is advanced automatically.

## Desktop

When signed in, the desktop sidebar shows the next 3 due actions/deadlines. After an accepted evaluation, the user can save the opportunity as a tracker record. Reason is required.

## Reminders later

In-app nudges cover overdue items, deadlines within 7/14 days, and 14 days without activity. Email or routine reminders can later read the same `tracker_date`, `next_action`, and `last_activity_at` fields and send only after the user opts in.

## Migrations

1. `20261231000000_018_desktop_honest_memory_items.sql`
2. `20261231010000_019_opportunity_evaluations.sql`
3. `20261231020000_020_opportunity_tracker.sql`
