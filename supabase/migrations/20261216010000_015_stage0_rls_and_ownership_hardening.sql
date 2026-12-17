/*
# Migration 015: Stage 0 — Remove Over-Permissive Anon RLS & Harden User Ownership

1. Purpose
   - Removes anonymous (`anon`) read/insert/update policies allowing unauthenticated access to `user_id IS NULL` rows on `voice_profiles`, `application_sessions`, and `application_answers` (from migrations 002 & 003).
   - Ensures `DEFAULT auth.uid()` is set on `opportunities`, `voice_profiles`, `application_sessions`, and `application_answers` so authenticated client/extension writes automatically bind ownership.
   - Tightens `application_answers` INSERT and UPDATE policies so authenticated users can only write answers to sessions they own (`s.user_id = auth.uid()`).

2. Non-Destructive Legacy Row Handling
   - Does NOT delete legacy `user_id IS NULL` rows automatically.
   - Once anonymous RLS policies are dropped, `user_id IS NULL` rows are inaccessible to `anon` and ordinary `authenticated` users (accessible only to operators via SQL/service role for auditing).

3. Safety & Deployment
   - Do NOT execute automatically against production from code; apply manually via Supabase SQL Editor or `supabase db push`.
*/

-- 1. Drop over-permissive anon RLS policies from migrations 002 & 003
DROP POLICY IF EXISTS "anon_insert_voice_profiles" ON public.voice_profiles;
DROP POLICY IF EXISTS "anon_select_voice_profiles" ON public.voice_profiles;

DROP POLICY IF EXISTS "anon_insert_sessions" ON public.application_sessions;
DROP POLICY IF EXISTS "anon_select_sessions" ON public.application_sessions;
DROP POLICY IF EXISTS "anon_update_sessions" ON public.application_sessions;

DROP POLICY IF EXISTS "anon_insert_answers" ON public.application_answers;
DROP POLICY IF EXISTS "anon_select_answers" ON public.application_answers;

-- 2. Bind default user_id = auth.uid() on core user-owned tables
ALTER TABLE public.opportunities
  ALTER COLUMN user_id SET DEFAULT auth.uid();

ALTER TABLE public.voice_profiles
  ALTER COLUMN user_id SET DEFAULT auth.uid();

ALTER TABLE public.application_sessions
  ALTER COLUMN user_id SET DEFAULT auth.uid();

ALTER TABLE public.application_answers
  ALTER COLUMN user_id SET DEFAULT auth.uid();

-- 3. Strengthen application_answers policies to enforce parent session ownership
DROP POLICY IF EXISTS "select_own_answers" ON public.application_answers;
CREATE POLICY "select_own_answers"
  ON public.application_answers
  FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.application_sessions s
      WHERE s.id = application_answers.session_id
        AND s.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "insert_own_answers" ON public.application_answers;
CREATE POLICY "insert_own_answers"
  ON public.application_answers
  FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.application_sessions s
      WHERE s.id = application_answers.session_id
        AND s.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "update_own_answers" ON public.application_answers;
CREATE POLICY "update_own_answers"
  ON public.application_answers
  FOR UPDATE
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.application_sessions s
      WHERE s.id = application_answers.session_id
        AND s.user_id = auth.uid()
    )
  )
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.application_sessions s
      WHERE s.id = application_answers.session_id
        AND s.user_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "delete_own_answers" ON public.application_answers;
CREATE POLICY "delete_own_answers"
  ON public.application_answers
  FOR DELETE
  TO authenticated
  USING (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1
      FROM public.application_sessions s
      WHERE s.id = application_answers.session_id
        AND s.user_id = auth.uid()
    )
  );

NOTIFY pgrst, 'reload schema';

/*
================================================================================
LEGACY NULL-ROW AUDIT QUERY (run manually with service/admin privileges):

SELECT 'voice_profiles' AS tbl, COUNT(*) AS null_rows FROM public.voice_profiles WHERE user_id IS NULL
UNION ALL
SELECT 'application_sessions' AS tbl, COUNT(*) AS null_rows FROM public.application_sessions WHERE user_id IS NULL
UNION ALL
SELECT 'application_answers' AS tbl, COUNT(*) AS null_rows FROM public.application_answers WHERE user_id IS NULL
UNION ALL
SELECT 'opportunities' AS tbl, COUNT(*) AS null_rows FROM public.opportunities WHERE user_id IS NULL;

ROLLBACK INSTRUCTIONS (if needed):
-- Re-enabling anon policies is NOT recommended; to revert parent session ownership check only:
DROP POLICY IF EXISTS "select_own_answers" ON public.application_answers;
CREATE POLICY "select_own_answers" ON public.application_answers FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_answers" ON public.application_answers;
CREATE POLICY "insert_own_answers" ON public.application_answers FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_answers" ON public.application_answers;
CREATE POLICY "update_own_answers" ON public.application_answers FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_answers" ON public.application_answers;
CREATE POLICY "delete_own_answers" ON public.application_answers FOR DELETE TO authenticated USING (auth.uid() = user_id);
================================================================================
*/
