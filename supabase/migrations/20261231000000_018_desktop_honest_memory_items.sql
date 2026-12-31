/*
# Migration 018: Desktop honest-memory items

1. Purpose
   Store clipboard (and later other desktop) captures together with the
   explicit reason the user saved them. This is the inspectable memory
   table for the CLNCH desktop companion.

2. Table
   public.items (
     id, content, reason, source, created_at, user_id, tags
   )

3. Security
   - RLS enabled.
   - SELECT / INSERT / UPDATE / DELETE restricted to authenticated owners
     (`auth.uid() = user_id`).
   - anon has no access.
   - user_id defaults to auth.uid() so a signed-in client write binds ownership.

4. MVP auth tradeoff
   The desktop app signs in with the existing CLNCH email/password auth, so
   inserts set user_id and RLS works from day one. Do NOT open this table to
   anonymous clients.

   Opt-in local-only demo policy (commented). Enable only on a throwaway
   project if you must demo without auth — never on production:

   -- CREATE POLICY "dev_anon_all_items" ON public.items
   --   FOR ALL TO anon
   --   USING (true)
   --   WITH CHECK (true);

5. Apply
   Apply manually in the Supabase SQL editor or via `supabase db push`.
   Safe to re-run (`IF NOT EXISTS`, dropped/recreated policies).
*/

CREATE TABLE IF NOT EXISTS public.items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  content TEXT NOT NULL,
  reason TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'clipboard',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  user_id UUID NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tags TEXT[] NOT NULL DEFAULT '{}'::text[]
);

ALTER TABLE public.items
  ALTER COLUMN user_id SET DEFAULT auth.uid();

CREATE INDEX IF NOT EXISTS idx_items_user_created
  ON public.items (user_id, created_at DESC);

ALTER TABLE public.items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_items" ON public.items;
CREATE POLICY "select_own_items" ON public.items FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_items" ON public.items;
CREATE POLICY "insert_own_items" ON public.items FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_items" ON public.items;
CREATE POLICY "update_own_items" ON public.items FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_items" ON public.items;
CREATE POLICY "delete_own_items" ON public.items FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

REVOKE ALL ON public.items FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.items TO authenticated;
