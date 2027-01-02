/*
# Migration 023: Helper stories, handoffs, and link log

1. Purpose
   Specialised helpers share one user-scoped memory. Stories are
   user-confirmed STAR records. Handoffs move work between helpers
   only when the user asks or sends the next message. link_log
   records normalised URLs for dedupe.

2. Security
   RLS owner-only. anon revoked. No background sends.

3. Apply after 022. Safe to re-run.
*/

CREATE TABLE IF NOT EXISTS public.helper_stories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  title TEXT NOT NULL,
  situation TEXT,
  task TEXT,
  action TEXT,
  result TEXT,
  profile_fact_refs JSONB NOT NULL DEFAULT '[]'::jsonb,
  confirmed BOOLEAN NOT NULL DEFAULT false,
  user_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.helper_handoffs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  from_helper TEXT NOT NULL,
  to_helper TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  context_refs JSONB NOT NULL DEFAULT '{}'::jsonb,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'working', 'waiting_on_user', 'done', 'canceled')),
  result JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.link_log (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  url TEXT NOT NULL,
  normalized_url TEXT NOT NULL,
  title TEXT,
  source TEXT,
  opportunity_id UUID REFERENCES public.opportunities(id) ON DELETE SET NULL,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  fetched_title TEXT,
  fetched_markdown TEXT,
  fetched_at TIMESTAMPTZ,
  cache_expires_at TIMESTAMPTZ,
  UNIQUE (user_id, normalized_url)
);

ALTER TABLE public.link_log ADD COLUMN IF NOT EXISTS fetched_title TEXT;
ALTER TABLE public.link_log ADD COLUMN IF NOT EXISTS fetched_markdown TEXT;
ALTER TABLE public.link_log ADD COLUMN IF NOT EXISTS fetched_at TIMESTAMPTZ;
ALTER TABLE public.link_log ADD COLUMN IF NOT EXISTS cache_expires_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.helper_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  kind TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'working', 'waiting_on_user', 'done', 'failed', 'canceled')),
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  result JSONB,
  error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_helper_stories_user_updated
  ON public.helper_stories (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_helper_handoffs_user_status
  ON public.helper_handoffs (user_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_link_log_user_url
  ON public.link_log (user_id, normalized_url);
CREATE INDEX IF NOT EXISTS idx_helper_jobs_user_status
  ON public.helper_jobs (user_id, status, created_at DESC);

ALTER TABLE public.helper_stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.helper_handoffs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.link_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.helper_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_helper_stories" ON public.helper_stories;
CREATE POLICY "select_own_helper_stories" ON public.helper_stories
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_helper_stories" ON public.helper_stories;
CREATE POLICY "insert_own_helper_stories" ON public.helper_stories
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_helper_stories" ON public.helper_stories;
CREATE POLICY "update_own_helper_stories" ON public.helper_stories
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "delete_own_helper_stories" ON public.helper_stories;
CREATE POLICY "delete_own_helper_stories" ON public.helper_stories
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "select_own_helper_handoffs" ON public.helper_handoffs;
CREATE POLICY "select_own_helper_handoffs" ON public.helper_handoffs
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_helper_handoffs" ON public.helper_handoffs;
CREATE POLICY "insert_own_helper_handoffs" ON public.helper_handoffs
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_helper_handoffs" ON public.helper_handoffs;
CREATE POLICY "update_own_helper_handoffs" ON public.helper_handoffs
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "select_own_link_log" ON public.link_log;
CREATE POLICY "select_own_link_log" ON public.link_log
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_link_log" ON public.link_log;
CREATE POLICY "insert_own_link_log" ON public.link_log
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_link_log" ON public.link_log;
CREATE POLICY "update_own_link_log" ON public.link_log
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "select_own_helper_jobs" ON public.helper_jobs;
CREATE POLICY "select_own_helper_jobs" ON public.helper_jobs
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "insert_own_helper_jobs" ON public.helper_jobs;
CREATE POLICY "insert_own_helper_jobs" ON public.helper_jobs
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "update_own_helper_jobs" ON public.helper_jobs;
CREATE POLICY "update_own_helper_jobs" ON public.helper_jobs
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

REVOKE ALL ON public.helper_stories FROM PUBLIC, anon;
REVOKE ALL ON public.helper_handoffs FROM PUBLIC, anon;
REVOKE ALL ON public.link_log FROM PUBLIC, anon;
REVOKE ALL ON public.helper_jobs FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.helper_stories TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.helper_handoffs TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.link_log TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.helper_jobs TO authenticated;
GRANT ALL ON public.helper_stories TO service_role;
GRANT ALL ON public.helper_handoffs TO service_role;
GRANT ALL ON public.link_log TO service_role;
GRANT ALL ON public.helper_jobs TO service_role;

CREATE OR REPLACE FUNCTION public.search_user_history(p_user_id UUID, p_query TEXT, p_limit INT DEFAULT 20)
RETURNS TABLE (
  source_table TEXT,
  source_id TEXT,
  title TEXT,
  snippet TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_user_id IS NULL OR p_query IS NULL OR btrim(p_query) = '' THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT * FROM (
    SELECT
      'captures'::text,
      c.id::text,
      c.title,
      left(coalesce(c.raw_content, c.user_reason, ''), 280),
      c.created_at
    FROM public.captures c
    WHERE c.user_id = p_user_id
      AND (
        c.title ILIKE '%' || p_query || '%'
        OR coalesce(c.raw_content, '') ILIKE '%' || p_query || '%'
        OR coalesce(c.user_reason, '') ILIKE '%' || p_query || '%'
      )
    UNION ALL
    SELECT
      'items'::text,
      i.id::text,
      left(i.reason, 80),
      left(i.content, 280),
      i.created_at
    FROM public.items i
    WHERE i.user_id = p_user_id
      AND (i.content ILIKE '%' || p_query || '%' OR i.reason ILIKE '%' || p_query || '%')
    UNION ALL
    SELECT
      'opportunities'::text,
      o.id::text,
      coalesce(o.programme, o.title, 'Opportunity'),
      left(coalesce(o.original_capture_note, o.user_notes, o.user_reason, ''), 280),
      o.created_at
    FROM public.opportunities o
    WHERE o.user_id = p_user_id
      AND (
        coalesce(o.title, '') ILIKE '%' || p_query || '%'
        OR coalesce(o.programme, '') ILIKE '%' || p_query || '%'
        OR coalesce(o.organization, '') ILIKE '%' || p_query || '%'
        OR coalesce(o.original_capture_note, '') ILIKE '%' || p_query || '%'
      )
    UNION ALL
    SELECT
      'user_memories'::text,
      m.id::text,
      coalesce(m.title, 'Memory'),
      left(coalesce(m.content, ''), 280),
      m.created_at
    FROM public.user_memories m
    WHERE m.user_id = p_user_id
      AND m.confirmed = true
      AND (coalesce(m.title, '') ILIKE '%' || p_query || '%' OR coalesce(m.content, '') ILIKE '%' || p_query || '%')
  ) hits
  ORDER BY created_at DESC
  LIMIT greatest(1, least(coalesce(p_limit, 20), 50));
END;
$$;

REVOKE ALL ON FUNCTION public.search_user_history(UUID, TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_user_history(UUID, TEXT, INT) TO authenticated, service_role;
