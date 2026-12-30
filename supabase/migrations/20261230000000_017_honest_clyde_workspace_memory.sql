/*
# Migration 017: Honest Clyde workspace memory

1. Purpose
   Persist per-user memories, wiki notes, reminders, About You summaries,
   imports, workflows, goals, and goal links. Also ensure the captures /
   threads tables from migration 012 exist so capture why-notes can be stored
   as the source of truth.

2. Security
   - RLS enabled on every new table.
   - Policies restrict SELECT/INSERT/UPDATE/DELETE to `auth.uid() = user_id`
     for `authenticated` users only.
   - anon has no access.

3. Apply
   Apply manually in the Supabase SQL editor or via `supabase db push`.
   Safe to re-run (`IF NOT EXISTS`, dropped/recreated policies).
*/

-- ---------------------------------------------------------------------------
-- Ensure canonical capture / thread tables exist (idempotent with 012)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.captures (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  capture_type TEXT NOT NULL DEFAULT 'link'
    CHECK (capture_type IN ('link', 'screenshot', 'document', 'note', 'conversation', 'email', 'idea')),
  title TEXT NOT NULL,
  source_url TEXT,
  domain TEXT,
  source_label TEXT,
  raw_content TEXT,
  user_reason TEXT,
  ai_interpretation TEXT,
  thumbnail_url TEXT,
  file_name TEXT,
  file_type TEXT,
  file_size TEXT,
  opportunity_id UUID REFERENCES public.opportunities(id) ON DELETE SET NULL,
  session_id UUID REFERENCES public.application_sessions(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  legacy_id TEXT
);

ALTER TABLE public.captures ADD COLUMN IF NOT EXISTS legacy_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_captures_user_legacy
  ON public.captures (user_id, legacy_id)
  WHERE legacy_id IS NOT NULL;

ALTER TABLE public.captures ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "select_own_captures" ON public.captures;
CREATE POLICY "select_own_captures" ON public.captures FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_captures" ON public.captures;
CREATE POLICY "insert_own_captures" ON public.captures FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_captures" ON public.captures;
CREATE POLICY "update_own_captures" ON public.captures FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_captures" ON public.captures;
CREATE POLICY "delete_own_captures" ON public.captures FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT '',
  thread_type TEXT NOT NULL DEFAULT 'exploratory'
    CHECK (thread_type IN ('application', 'research', 'product', 'exploratory')),
  status TEXT NOT NULL DEFAULT 'exploring'
    CHECK (status IN ('exploring', 'in_progress', 'prepared', 'submitted', 'paused', 'archived')),
  primary_session_id UUID REFERENCES public.application_sessions(id) ON DELETE SET NULL,
  primary_opportunity_id UUID REFERENCES public.opportunities(id) ON DELETE SET NULL,
  badge_style TEXT NOT NULL DEFAULT 'compass',
  monogram TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  legacy_id TEXT
);

ALTER TABLE public.threads ADD COLUMN IF NOT EXISTS legacy_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_threads_user_legacy
  ON public.threads (user_id, legacy_id)
  WHERE legacy_id IS NOT NULL;

ALTER TABLE public.threads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "select_own_threads" ON public.threads;
CREATE POLICY "select_own_threads" ON public.threads FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_threads" ON public.threads;
CREATE POLICY "insert_own_threads" ON public.threads FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_threads" ON public.threads;
CREATE POLICY "update_own_threads" ON public.threads FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_threads" ON public.threads;
CREATE POLICY "delete_own_threads" ON public.threads FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.capture_threads (
  capture_id UUID NOT NULL REFERENCES public.captures(id) ON DELETE CASCADE,
  thread_id UUID NOT NULL REFERENCES public.threads(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  link_reason TEXT,
  linked_by TEXT NOT NULL DEFAULT 'user'
    CHECK (linked_by IN ('user', 'suggestion_accepted', 'initial')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (capture_id, thread_id)
);

ALTER TABLE public.capture_threads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "select_own_capture_threads" ON public.capture_threads;
CREATE POLICY "select_own_capture_threads" ON public.capture_threads FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_capture_threads" ON public.capture_threads;
CREATE POLICY "insert_own_capture_threads" ON public.capture_threads FOR INSERT
  TO authenticated WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM public.captures c WHERE c.id = capture_id AND c.user_id = auth.uid())
    AND EXISTS (SELECT 1 FROM public.threads t WHERE t.id = thread_id AND t.user_id = auth.uid())
  );
DROP POLICY IF EXISTS "delete_own_capture_threads" ON public.capture_threads;
CREATE POLICY "delete_own_capture_threads" ON public.capture_threads FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Confirmed user memories (Clyde's durable facts)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  legacy_id TEXT,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'facts',
  source_type TEXT NOT NULL DEFAULT 'user_provided',
  source_name TEXT,
  source_url TEXT,
  connections JSONB NOT NULL DEFAULT '[]'::jsonb,
  archived BOOLEAN NOT NULL DEFAULT false,
  confirmed BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_user_memories_user_legacy
  ON public.user_memories (user_id, legacy_id)
  WHERE legacy_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'user_memories_user_legacy_unique'
  ) THEN
    ALTER TABLE public.user_memories
      ADD CONSTRAINT user_memories_user_legacy_unique UNIQUE (user_id, legacy_id);
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_user_memories_user_created
  ON public.user_memories (user_id, created_at DESC);

ALTER TABLE public.user_memories ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "select_own_user_memories" ON public.user_memories;
CREATE POLICY "select_own_user_memories" ON public.user_memories FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_user_memories" ON public.user_memories;
CREATE POLICY "insert_own_user_memories" ON public.user_memories FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_user_memories" ON public.user_memories;
CREATE POLICY "update_own_user_memories" ON public.user_memories FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_user_memories" ON public.user_memories;
CREATE POLICY "delete_own_user_memories" ON public.user_memories FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Workspace documents stored as JSON blobs with RLS (wiki, reminders, etc.)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_workspace_docs (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  doc_key TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, doc_key)
);

ALTER TABLE public.user_workspace_docs ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "select_own_user_workspace_docs" ON public.user_workspace_docs;
CREATE POLICY "select_own_user_workspace_docs" ON public.user_workspace_docs FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_user_workspace_docs" ON public.user_workspace_docs;
CREATE POLICY "insert_own_user_workspace_docs" ON public.user_workspace_docs FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_user_workspace_docs" ON public.user_workspace_docs;
CREATE POLICY "update_own_user_workspace_docs" ON public.user_workspace_docs FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_user_workspace_docs" ON public.user_workspace_docs;
CREATE POLICY "delete_own_user_workspace_docs" ON public.user_workspace_docs FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- Goals and goal-item links
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  legacy_id TEXT NOT NULL,
  title TEXT NOT NULL,
  subtitle TEXT,
  domain TEXT,
  icon_kind TEXT,
  tone TEXT,
  source TEXT,
  archived BOOLEAN NOT NULL DEFAULT false,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, legacy_id)
);

ALTER TABLE public.user_goals ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "select_own_user_goals" ON public.user_goals;
CREATE POLICY "select_own_user_goals" ON public.user_goals FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_user_goals" ON public.user_goals;
CREATE POLICY "insert_own_user_goals" ON public.user_goals FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_user_goals" ON public.user_goals;
CREATE POLICY "update_own_user_goals" ON public.user_goals FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_user_goals" ON public.user_goals;
CREATE POLICY "delete_own_user_goals" ON public.user_goals FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.user_goal_links (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  link_id TEXT NOT NULL,
  goal_legacy_id TEXT NOT NULL,
  item_type TEXT NOT NULL,
  item_id TEXT NOT NULL,
  title TEXT,
  linked_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, link_id)
);

ALTER TABLE public.user_goal_links ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "select_own_user_goal_links" ON public.user_goal_links;
CREATE POLICY "select_own_user_goal_links" ON public.user_goal_links FOR SELECT
  TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_user_goal_links" ON public.user_goal_links;
CREATE POLICY "insert_own_user_goal_links" ON public.user_goal_links FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_user_goal_links" ON public.user_goal_links;
CREATE POLICY "update_own_user_goal_links" ON public.user_goal_links FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_user_goal_links" ON public.user_goal_links;
CREATE POLICY "delete_own_user_goal_links" ON public.user_goal_links FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

REVOKE ALL ON public.user_memories FROM PUBLIC, anon;
REVOKE ALL ON public.user_workspace_docs FROM PUBLIC, anon;
REVOKE ALL ON public.user_goals FROM PUBLIC, anon;
REVOKE ALL ON public.user_goal_links FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_memories TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_workspace_docs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_goals TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_goal_links TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.captures TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.threads TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.capture_threads TO authenticated;
