/*
# Migration 016: Canonical Opportunity Memory + WhatsApp Channel Identity & Idempotency

1. Purpose
   - Extends the existing `public.opportunities` table so Web and WhatsApp share ONE canonical
     opportunity-memory record (no duplicate WhatsApp opportunity database).
   - Preserves original source URL, image provenance, exact original capture note (immutable),
     user-edited notes, verification status, evidence references, and channel metadata.
   - Adds owner-scoped capture/feedback event log (`public.opportunity_capture_events`).
   - Adds verified WhatsApp identity link table (`public.whatsapp_links`) and webhook idempotency
     table (`public.whatsapp_webhook_events`).

2. Safety & Security
   - All tables enable RLS and scope policies strictly `TO authenticated` using `auth.uid() = user_id`.
   - `REVOKE ALL ... FROM PUBLIC, anon;` prevents unauthenticated access even when project default grants apply.
   - `whatsapp_webhook_events` is service_role-only (webhook processing runs server-side with HMAC verification).
   - Do NOT auto-run against production; apply manually in Supabase SQL Editor after review.
*/

-- ============================================================================
-- PART A: Extend public.opportunities into the Canonical Memory Record
-- ============================================================================

ALTER TABLE public.opportunities
  ADD COLUMN IF NOT EXISTS source_domain TEXT,
  ADD COLUMN IF NOT EXISTS source_title TEXT,
  ADD COLUMN IF NOT EXISTS source_content TEXT,
  ADD COLUMN IF NOT EXISTS source_url_normalized TEXT,
  ADD COLUMN IF NOT EXISTS image_url TEXT,
  ADD COLUMN IF NOT EXISTS image_origin TEXT CHECK (
    image_origin IS NULL OR image_origin IN (
      'captured_image', 'og_image', 'twitter_image', 'page_image', 'fallback_category'
    )
  ),
  ADD COLUMN IF NOT EXISTS image_storage_path TEXT,
  ADD COLUMN IF NOT EXISTS image_captured_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS funding_type TEXT,
  ADD COLUMN IF NOT EXISTS eligibility TEXT,
  ADD COLUMN IF NOT EXISTS deadline_text TEXT,
  ADD COLUMN IF NOT EXISTS verification_status TEXT NOT NULL DEFAULT 'source_captured' CHECK (
    verification_status IN (
      'source_captured', 'details_extracted', 'independently_checked', 'needs_checking', 'not_established'
    )
  ),
  ADD COLUMN IF NOT EXISTS memory_state TEXT NOT NULL DEFAULT 'saved' CHECK (
    memory_state IN (
      'newly_captured', 'saved', 'researching', 'verified', 'needs_checking',
      'deadline_approaching', 'expired', 'applied', 'archived'
    )
  ),
  ADD COLUMN IF NOT EXISTS evidence_refs JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS original_capture_note TEXT,
  ADD COLUMN IF NOT EXISTS user_notes TEXT,
  ADD COLUMN IF NOT EXISTS user_corrections JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS capture_channel TEXT NOT NULL DEFAULT 'web' CHECK (
    capture_channel IN ('web', 'whatsapp', 'extension', 'manual')
  ),
  ADD COLUMN IF NOT EXISTS captured_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS last_investigated_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_opportunities_user_source_norm
  ON public.opportunities (user_id, source_url_normalized)
  WHERE source_url_normalized IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_opportunities_verification_status
  ON public.opportunities (verification_status);

-- ============================================================================
-- PART B: Capture, Retrieval, Confirmation & Note-Edit Event Log
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.opportunity_capture_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id UUID NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL CHECK (channel IN ('web', 'whatsapp', 'extension', 'manual')),
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'captured', 'duplicate_merged', 'retrieved', 'confirmed_match',
      'rejected_match', 'note_edited', 'reminder_requested', 'correction_saved'
    )
  ),
  raw_message TEXT,
  note_snapshot TEXT,
  image_storage_path TEXT,
  external_message_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.opportunity_capture_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_opportunity_events" ON public.opportunity_capture_events;
CREATE POLICY "select_own_opportunity_events"
  ON public.opportunity_capture_events FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_opportunity_events" ON public.opportunity_capture_events;
CREATE POLICY "insert_own_opportunity_events"
  ON public.opportunity_capture_events FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = opportunity_id AND o.user_id = auth.uid()
    )
  );

REVOKE ALL ON TABLE public.opportunity_capture_events FROM PUBLIC, anon;
GRANT SELECT, INSERT ON TABLE public.opportunity_capture_events TO authenticated;
GRANT ALL ON TABLE public.opportunity_capture_events TO service_role;

CREATE INDEX IF NOT EXISTS idx_opp_capture_events_opp
  ON public.opportunity_capture_events (opportunity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_opp_capture_events_user
  ON public.opportunity_capture_events (user_id, created_at DESC);

-- ============================================================================
-- PART C: Verified WhatsApp Identity Mapping (Prevents Cross-User Access)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.whatsapp_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  whatsapp_phone_e164 TEXT NOT NULL UNIQUE,
  verified_at TIMESTAMPTZ,
  pending_conversation_state JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.whatsapp_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "select_own_whatsapp_links" ON public.whatsapp_links;
CREATE POLICY "select_own_whatsapp_links"
  ON public.whatsapp_links FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "insert_own_whatsapp_links" ON public.whatsapp_links;
CREATE POLICY "insert_own_whatsapp_links"
  ON public.whatsapp_links FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "update_own_whatsapp_links" ON public.whatsapp_links;
CREATE POLICY "update_own_whatsapp_links"
  ON public.whatsapp_links FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "delete_own_whatsapp_links" ON public.whatsapp_links;
CREATE POLICY "delete_own_whatsapp_links"
  ON public.whatsapp_links FOR DELETE TO authenticated
  USING (auth.uid() = user_id);

REVOKE ALL ON TABLE public.whatsapp_links FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.whatsapp_links TO authenticated;
GRANT ALL ON TABLE public.whatsapp_links TO service_role;

-- ============================================================================
-- PART D: WhatsApp Webhook Idempotency Log (Service Role Only)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.whatsapp_webhook_events (
  event_key TEXT PRIMARY KEY,
  phone_e164 TEXT,
  user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  opportunity_id UUID REFERENCES public.opportunities(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'processed', 'ignored', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.whatsapp_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.whatsapp_webhook_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.whatsapp_webhook_events TO service_role;

-- Private storage bucket guidance (create via Supabase Dashboard → Storage):
-- Bucket name: opportunity-media (Private = ON, never public!)
-- Policy (authenticated owner only):
--   (storage.foldername(name))[1] = auth.uid()::text

NOTIFY pgrst, 'reload schema';
