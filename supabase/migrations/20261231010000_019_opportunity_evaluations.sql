/*
# Migration 019: Opportunity evaluations linked to honest-memory items

1. Why a linked table, not a third opportunity concept
   - `public.opportunities` remains the web app's tracked listing
     (link, organization, category, status).
   - `public.items` (migration 018) remains the desktop honest-memory
     capture: content + explicit reason + source.
   - `public.opportunity_evaluations` stores a scored, inspectable fit
     assessment for one saved item and the user's reason. It does not
     replace `opportunities` and does not turn every clipboard save into
     a tracked listing.
   - Optional `opportunity_id` can later point at a web-app opportunity
     when the same posting is tracked there.

2. Security
   - RLS enabled. Owner-only SELECT/INSERT/UPDATE/DELETE for authenticated.
   - anon revoked.
   - Deleting an item cascades to its evaluations.

3. Apply after 018.
*/

CREATE TABLE IF NOT EXISTS public.opportunity_evaluations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  item_id UUID NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  opportunity_id UUID REFERENCES public.opportunities(id) ON DELETE SET NULL,
  source_url TEXT,
  source_content TEXT,
  source_content_hash TEXT,
  user_reason TEXT NOT NULL,
  evaluation JSONB NOT NULL,
  overall_score INTEGER CHECK (overall_score IS NULL OR (overall_score >= 0 AND overall_score <= 100)),
  model_provider TEXT,
  model_name TEXT,
  prompt_version TEXT,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'accepted', 'discarded', 'edited')),
  user_edits JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_opportunity_evaluations_user_created
  ON public.opportunity_evaluations (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_opportunity_evaluations_item
  ON public.opportunity_evaluations (item_id);

ALTER TABLE public.opportunity_evaluations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_opportunity_evaluations" ON public.opportunity_evaluations;
CREATE POLICY "select_own_opportunity_evaluations" ON public.opportunity_evaluations FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_opportunity_evaluations" ON public.opportunity_evaluations;
CREATE POLICY "insert_own_opportunity_evaluations" ON public.opportunity_evaluations FOR INSERT
  TO authenticated WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.items i
      WHERE i.id = item_id AND i.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "update_own_opportunity_evaluations" ON public.opportunity_evaluations;
CREATE POLICY "update_own_opportunity_evaluations" ON public.opportunity_evaluations FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_opportunity_evaluations" ON public.opportunity_evaluations;
CREATE POLICY "delete_own_opportunity_evaluations" ON public.opportunity_evaluations FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

REVOKE ALL ON public.opportunity_evaluations FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.opportunity_evaluations TO authenticated;
