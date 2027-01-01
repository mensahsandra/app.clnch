/*
# Migration 022: Optional Mem0 retrieval layer beside Supabase

1. Purpose
   Supabase remains the source of truth for items, opportunities,
   evaluations, status, reasons, RLS, and auth. This migration adds:
   - a per-user opt-in flag for the optional Mem0 layer
   - a private `mem0` schema for vector rows used only by the server

2. Why a separate schema
   Mem0 stores embeddings and extracted/confirmed text. Those rows are
   not CLNCH records. Keeping them in `mem0` (not `public`) means:
   - anon and authenticated clients cannot read or write them
   - PostgREST does not expose them unless the schema is added to the
     API extra-search-path (do not add `mem0` to exposed schemas)
   - the service role / direct Postgres URL used by the API is the only
     access path

3. Two table shapes
   Mem0's TypeScript OSS adapters expect different columns:
   - pgvector: id UUID, vector, payload
   - supabase: id TEXT, embedding, metadata
   Both live in `mem0`. Public views + `match_vectors` exist only so the
   Mem0 supabase adapter (HTTPS, Vercel-friendly) can reach the schema
   with the service role key. Views use security_invoker and are revoked
   from anon/authenticated.

4. Apply after 020 (and after 021 if that migration has already landed).
   Safe to re-run. Does not change existing public tables except adding
   `public.user_memory_settings`.
*/

CREATE EXTENSION IF NOT EXISTS vector;

CREATE SCHEMA IF NOT EXISTS mem0;

REVOKE ALL ON SCHEMA mem0 FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA mem0 TO postgres, service_role;

-- Per-user opt-in. Server MEMORY_LAYER=mem0 is not enough; the user must
-- turn this on. Default is off.
CREATE TABLE IF NOT EXISTS public.user_memory_settings (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  mem0_enabled BOOLEAN NOT NULL DEFAULT false,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.user_memory_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_user_memory_settings" ON public.user_memory_settings;
CREATE POLICY "select_own_user_memory_settings" ON public.user_memory_settings
  FOR SELECT TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_user_memory_settings" ON public.user_memory_settings;
CREATE POLICY "insert_own_user_memory_settings" ON public.user_memory_settings
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_user_memory_settings" ON public.user_memory_settings;
CREATE POLICY "update_own_user_memory_settings" ON public.user_memory_settings
  FOR UPDATE TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

REVOKE ALL ON public.user_memory_settings FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.user_memory_settings TO authenticated;
GRANT ALL ON public.user_memory_settings TO service_role;

-- pgvector adapter tables (direct Postgres). Default embedding dims = 768
-- (Gemini text-embedding-004). Recreate if you change MEM0_EMBEDDING_DIMS.
CREATE TABLE IF NOT EXISTS mem0.memories (
  id UUID PRIMARY KEY,
  vector vector(768),
  payload JSONB
);

CREATE TABLE IF NOT EXISTS mem0.memory_migrations (
  id SERIAL PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE
);

CREATE INDEX IF NOT EXISTS idx_mem0_memories_user
  ON mem0.memories ((payload->>'user_id'));
CREATE INDEX IF NOT EXISTS idx_mem0_memories_supabase_id
  ON mem0.memories ((payload->>'supabase_id'));

-- supabase adapter tables (HTTPS / PostgREST via service role).
CREATE TABLE IF NOT EXISTS mem0.oss_memories (
  id TEXT PRIMARY KEY,
  embedding vector(768),
  metadata JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS mem0.oss_memory_migrations (
  user_id TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_mem0_oss_memories_user
  ON mem0.oss_memories ((metadata->>'user_id'));
CREATE INDEX IF NOT EXISTS idx_mem0_oss_memories_supabase_id
  ON mem0.oss_memories ((metadata->>'supabase_id'));

ALTER TABLE mem0.memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE mem0.memory_migrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE mem0.oss_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE mem0.oss_memory_migrations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "service_role_mem0_memories" ON mem0.memories;
CREATE POLICY "service_role_mem0_memories" ON mem0.memories
  FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_mem0_memory_migrations" ON mem0.memory_migrations;
CREATE POLICY "service_role_mem0_memory_migrations" ON mem0.memory_migrations
  FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_mem0_oss_memories" ON mem0.oss_memories;
CREATE POLICY "service_role_mem0_oss_memories" ON mem0.oss_memories
  FOR ALL TO service_role USING (true) WITH CHECK (true);

DROP POLICY IF EXISTS "service_role_mem0_oss_memory_migrations" ON mem0.oss_memory_migrations;
CREATE POLICY "service_role_mem0_oss_memory_migrations" ON mem0.oss_memory_migrations
  FOR ALL TO service_role USING (true) WITH CHECK (true);

REVOKE ALL ON ALL TABLES IN SCHEMA mem0 FROM PUBLIC, anon, authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA mem0 TO postgres, service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA mem0 TO postgres, service_role;

-- Public wrappers for the Mem0 supabase adapter, which calls
-- `.from(tableName)` and `.rpc('match_vectors')` against the exposed API.
-- Do not GRANT these to anon or authenticated.
CREATE OR REPLACE VIEW public.mem0_oss_memories
  WITH (security_invoker = true) AS
  SELECT id, embedding, metadata, created_at, updated_at
  FROM mem0.oss_memories;

CREATE OR REPLACE VIEW public.mem0_oss_memory_migrations
  WITH (security_invoker = true) AS
  SELECT user_id, created_at
  FROM mem0.oss_memory_migrations;

REVOKE ALL ON public.mem0_oss_memories FROM PUBLIC, anon, authenticated;
REVOKE ALL ON public.mem0_oss_memory_migrations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mem0_oss_memories TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.mem0_oss_memory_migrations TO service_role;

CREATE OR REPLACE FUNCTION public.match_vectors(
  query_embedding vector(768),
  match_count INT,
  filter JSONB DEFAULT '{}'::jsonb
)
RETURNS TABLE (
  id TEXT,
  similarity FLOAT,
  metadata JSONB
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = mem0, public
AS $$
BEGIN
  RETURN QUERY
  SELECT
    t.id::text,
    1 - (t.embedding <=> query_embedding) AS similarity,
    t.metadata
  FROM mem0.oss_memories t
  WHERE CASE
    WHEN filter::text = '{}'::text THEN true
    ELSE t.metadata @> filter
  END
  ORDER BY t.embedding <=> query_embedding
  LIMIT match_count;
END;
$$;

REVOKE ALL ON FUNCTION public.match_vectors(vector, INT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_vectors(vector, INT, JSONB) TO service_role;
