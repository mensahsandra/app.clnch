/*
# Migration 012: Unified Captures, Threads, and Many-to-Many Links

1. Purpose
   Connects CLNCH Captures (independent records brought into CLNCH) and
   Threads (ongoing pursuits, goals, projects, research, and explorations)
   through a true many-to-many relationship while preserving existing
   `opportunities`, `application_sessions`, and `application_answers` tables.

2. Tables Added
   - `captures`: Canonical user-scoped Capture records preserving source provenance,
     timestamp, user-provided reason (`user_reason`), raw content, and labeled
     AI interpretation (`ai_interpretation`). Can exist independently with zero threads.
   - `threads`: First-class Thread workspaces with explicit `thread_type`
     ('application' | 'research' | 'product' | 'exploratory'), `purpose`, `status`,
     and optional links to primary sessions/opportunities. Can exist with zero captures.
   - `capture_threads`: Many-to-many join table linking `captures` and `threads`.
     Deleting a thread or removing a join row never deletes the underlying Capture.

3. Security
   - Row Level Security (RLS) enabled on all three tables.
   - All SELECT, INSERT, UPDATE, and DELETE policies restrict access strictly
     to `auth.uid() = user_id` for `authenticated` users.
   - Join rows additionally verify ownership of both referenced records.

4. Idempotency
   - Uses `CREATE TABLE IF NOT EXISTS` and `CREATE INDEX IF NOT EXISTS`.
   - Do not apply directly to a production database without explicit authorization.
*/

-- 1. Canonical Captures table
CREATE TABLE IF NOT EXISTS captures (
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
  opportunity_id UUID REFERENCES opportunities(id) ON DELETE SET NULL,
  session_id UUID REFERENCES application_sessions(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE captures ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_captures" ON captures;
CREATE POLICY "select_own_captures" ON captures FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_captures" ON captures;
CREATE POLICY "insert_own_captures" ON captures FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_captures" ON captures;
CREATE POLICY "update_own_captures" ON captures FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_captures" ON captures;
CREATE POLICY "delete_own_captures" ON captures FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_captures_user_id ON captures(user_id);
CREATE INDEX IF NOT EXISTS idx_captures_captured_at ON captures(captured_at DESC);
CREATE INDEX IF NOT EXISTS idx_captures_type ON captures(capture_type);
CREATE INDEX IF NOT EXISTS idx_captures_status ON captures(status);

-- 2. Canonical Threads table
CREATE TABLE IF NOT EXISTS threads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT '',
  thread_type TEXT NOT NULL DEFAULT 'exploratory'
    CHECK (thread_type IN ('application', 'research', 'product', 'exploratory')),
  status TEXT NOT NULL DEFAULT 'exploring'
    CHECK (status IN ('exploring', 'in_progress', 'prepared', 'submitted', 'paused', 'archived')),
  primary_session_id UUID REFERENCES application_sessions(id) ON DELETE SET NULL,
  primary_opportunity_id UUID REFERENCES opportunities(id) ON DELETE SET NULL,
  badge_style TEXT NOT NULL DEFAULT 'compass',
  monogram TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE threads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_threads" ON threads;
CREATE POLICY "select_own_threads" ON threads FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_threads" ON threads;
CREATE POLICY "insert_own_threads" ON threads FOR INSERT
  TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_threads" ON threads;
CREATE POLICY "update_own_threads" ON threads FOR UPDATE
  TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_threads" ON threads;
CREATE POLICY "delete_own_threads" ON threads FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_threads_user_id ON threads(user_id);
CREATE INDEX IF NOT EXISTS idx_threads_status ON threads(status);
CREATE INDEX IF NOT EXISTS idx_threads_updated_at ON threads(updated_at DESC);

-- 3. Many-to-Many Junction: capture_threads
CREATE TABLE IF NOT EXISTS capture_threads (
  capture_id UUID NOT NULL REFERENCES captures(id) ON DELETE CASCADE,
  thread_id UUID NOT NULL REFERENCES threads(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  link_reason TEXT,
  linked_by TEXT NOT NULL DEFAULT 'user'
    CHECK (linked_by IN ('user', 'suggestion_accepted', 'initial')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (capture_id, thread_id)
);

ALTER TABLE capture_threads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_capture_threads" ON capture_threads;
CREATE POLICY "select_own_capture_threads" ON capture_threads FOR SELECT
  TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_capture_threads" ON capture_threads;
CREATE POLICY "insert_own_capture_threads" ON capture_threads FOR INSERT
  TO authenticated WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (SELECT 1 FROM captures c WHERE c.id = capture_id AND c.user_id = auth.uid())
    AND EXISTS (SELECT 1 FROM threads t WHERE t.id = thread_id AND t.user_id = auth.uid())
  );

DROP POLICY IF EXISTS "delete_own_capture_threads" ON capture_threads;
CREATE POLICY "delete_own_capture_threads" ON capture_threads FOR DELETE
  TO authenticated USING (auth.uid() = user_id);

CREATE INDEX IF NOT EXISTS idx_capture_threads_user_id ON capture_threads(user_id);
CREATE INDEX IF NOT EXISTS idx_capture_threads_capture_id ON capture_threads(capture_id);
CREATE INDEX IF NOT EXISTS idx_capture_threads_thread_id ON capture_threads(thread_id);
