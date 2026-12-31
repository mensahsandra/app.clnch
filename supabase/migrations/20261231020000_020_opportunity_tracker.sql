/*
# Migration 020: Opportunity Tracker fields on public.opportunities

1. Why extend opportunities instead of a parallel table
   - `public.opportunities` is already the web app's per-user listing
     (Found, Tracking, Discover, opportunity memory).
   - A second tracker table would split the same pursuit across two records.
   - Desktop `items` and `opportunity_evaluations` stay capture/evaluation
     records and can link here through `item_id` / `evaluation_id`.

2. New columns
   Tracker status, evidence, funding words, sortable date, deadline
   verification, next action, fit, required user_reason for new writes,
   source, links, suggestions, and last activity.

3. Activity log
   `public.opportunity_activity` is owner-only. Deleting an opportunity
   cascades to its activity rows.

4. Existing rows
   Old status values are mapped onto tracker_status. Existing user_reason
   is backfilled from original_capture_note or a migration label so no
   record is dropped. New writes from the tracker require a real reason.

5. Security
   RLS remains owner-only. anon has no access.
*/

ALTER TABLE public.opportunities
  ADD COLUMN IF NOT EXISTS tracker_status TEXT,
  ADD COLUMN IF NOT EXISTS status_detail TEXT,
  ADD COLUMN IF NOT EXISTS funding TEXT,
  ADD COLUMN IF NOT EXISTS tracker_date DATE,
  ADD COLUMN IF NOT EXISTS deadline_verified BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS deadline_checked_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deadline_source_url TEXT,
  ADD COLUMN IF NOT EXISTS next_action TEXT,
  ADD COLUMN IF NOT EXISTS fit TEXT,
  ADD COLUMN IF NOT EXISTS user_reason TEXT,
  ADD COLUMN IF NOT EXISTS tracker_source TEXT,
  ADD COLUMN IF NOT EXISTS item_id UUID REFERENCES public.items(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS evaluation_id UUID REFERENCES public.opportunity_evaluations(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS suggested_fields JSONB NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN IF NOT EXISTS last_activity_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS programme TEXT;

UPDATE public.opportunities
SET tracker_status = CASE status
  WHEN 'saved' THEN 'Interested'
  WHEN 'pending' THEN 'Interested'
  WHEN 'in_progress' THEN 'Started'
  WHEN 'applied' THEN 'Submitted'
  WHEN 'shortlisted' THEN 'Interview'
  WHEN 'awarded' THEN 'Offer received'
  WHEN 'rejected' THEN 'Rejected'
  WHEN 'filed' THEN 'Closed'
  WHEN 'archived' THEN 'Closed'
  ELSE COALESCE(tracker_status, 'Interested')
END
WHERE tracker_status IS NULL;

UPDATE public.opportunities
SET tracker_date = deadline
WHERE tracker_date IS NULL AND deadline IS NOT NULL;

UPDATE public.opportunities
SET funding = COALESCE(funding, award_value)
WHERE funding IS NULL AND award_value IS NOT NULL;

UPDATE public.opportunities
SET programme = COALESCE(programme, title)
WHERE programme IS NULL AND title IS NOT NULL;

UPDATE public.opportunities
SET user_reason = COALESCE(
  NULLIF(user_reason, ''),
  NULLIF(original_capture_note, ''),
  'Migrated from an existing opportunity record'
)
WHERE user_reason IS NULL OR btrim(user_reason) = '';

UPDATE public.opportunities
SET tracker_source = COALESCE(tracker_source, 'web')
WHERE tracker_source IS NULL;

UPDATE public.opportunities
SET last_activity_at = COALESCE(last_activity_at, updated_at, created_at, now())
WHERE last_activity_at IS NULL;

ALTER TABLE public.opportunities
  DROP CONSTRAINT IF EXISTS opportunities_tracker_status_check;
ALTER TABLE public.opportunities
  ADD CONSTRAINT opportunities_tracker_status_check
  CHECK (
    tracker_status IS NULL OR tracker_status IN (
      'Interested', 'Researching', 'Account created', 'Started', 'Submitted',
      'Interview', 'Offer received', 'Offer accepted', 'Declined', 'Withdrawn',
      'Rejected', 'Closed'
    )
  );

ALTER TABLE public.opportunities
  DROP CONSTRAINT IF EXISTS opportunities_fit_check;
ALTER TABLE public.opportunities
  ADD CONSTRAINT opportunities_fit_check
  CHECK (fit IS NULL OR fit IN ('Energy', 'Related', 'Other'));

ALTER TABLE public.opportunities
  DROP CONSTRAINT IF EXISTS opportunities_tracker_source_check;
ALTER TABLE public.opportunities
  ADD CONSTRAINT opportunities_tracker_source_check
  CHECK (tracker_source IS NULL OR tracker_source IN ('capture', 'sidebar', 'manual', 'web'));

CREATE INDEX IF NOT EXISTS idx_opportunities_tracker_date
  ON public.opportunities (user_id, tracker_date);
CREATE INDEX IF NOT EXISTS idx_opportunities_tracker_status
  ON public.opportunities (user_id, tracker_status);

CREATE TABLE IF NOT EXISTS public.opportunity_activity (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id UUID NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  actor TEXT NOT NULL DEFAULT 'user',
  action TEXT NOT NULL,
  evidence TEXT,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_opportunity_activity_opp_created
  ON public.opportunity_activity (opportunity_id, created_at DESC);

ALTER TABLE public.opportunity_activity ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_opportunity_activity" ON public.opportunity_activity;
CREATE POLICY "select_own_opportunity_activity" ON public.opportunity_activity FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_opportunity_activity" ON public.opportunity_activity;
CREATE POLICY "insert_own_opportunity_activity" ON public.opportunity_activity FOR INSERT
  TO authenticated WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = opportunity_id AND o.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "delete_own_opportunity_activity" ON public.opportunity_activity;
CREATE POLICY "delete_own_opportunity_activity" ON public.opportunity_activity FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

REVOKE ALL ON public.opportunity_activity FROM PUBLIC, anon;
GRANT SELECT, INSERT, DELETE ON public.opportunity_activity TO authenticated;

REVOKE ALL ON public.opportunities FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.opportunities TO authenticated;
