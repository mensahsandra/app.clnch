-- Durable user-owned Custom Connectors (MCP & REST) table
-- Replaces ephemeral local/tmp filesystem storage with RLS-enforced Supabase persistence.

CREATE TABLE IF NOT EXISTS public.custom_connectors (
  id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('mcp_sse', 'mcp_stdio', 'rest_api')),
  endpoint_url TEXT NOT NULL,
  auth_method TEXT NOT NULL DEFAULT 'none' CHECK (auth_method IN ('bearer', 'api_key_header', 'basic', 'none')),
  credential_masked TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'unverified', 'error')),
  last_tested_at TIMESTAMPTZ,
  discovered_tools JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_custom_connectors_user_created
  ON public.custom_connectors (user_id, created_at DESC);

ALTER TABLE public.custom_connectors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_custom_connectors" ON public.custom_connectors;
CREATE POLICY "select_own_custom_connectors"
  ON public.custom_connectors
  FOR SELECT
  TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_custom_connectors" ON public.custom_connectors;
CREATE POLICY "insert_own_custom_connectors"
  ON public.custom_connectors
  FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_custom_connectors" ON public.custom_connectors;
CREATE POLICY "update_own_custom_connectors"
  ON public.custom_connectors
  FOR UPDATE
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_custom_connectors" ON public.custom_connectors;
CREATE POLICY "delete_own_custom_connectors"
  ON public.custom_connectors
  FOR DELETE
  TO authenticated
  USING (auth.uid() = user_id);
