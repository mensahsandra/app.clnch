/*
# Migration 014: Stage 0 — Fix handle_new_user() Signup Trigger & Repair Usage Ledger Schema

1. Purpose
   - Fixes `public.handle_new_user()` broken by migration 008 (which attempted to insert into nonexistent `email` column and passed `NEW.id` into `id` instead of `user_id`).
   - Idempotently repairs/provisions `public.usage_events` and companion usage intelligence tables from migration 010 so PostgREST sees them cleanly (`NOTIFY pgrst, 'reload schema'`).

2. Safety & Deployment
   - Do NOT execute automatically against production from code; apply manually via Supabase SQL Editor or `supabase db push` after review.
   - Safe and idempotent (`CREATE OR REPLACE`, `CREATE TABLE IF NOT EXISTS`, `ON CONFLICT (user_id) DO NOTHING`).
*/

-- ============================================================================
-- PART A: Fix public.handle_new_user() Signup Trigger
-- ============================================================================

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP FUNCTION IF EXISTS public.handle_new_user();

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_full_name TEXT;
  v_preferred_name TEXT;
BEGIN
  v_full_name := NULLIF(
    BTRIM(COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', '')),
    ''
  );
  v_preferred_name := NULLIF(
    BTRIM(
      COALESCE(
        NEW.raw_user_meta_data->>'preferred_name',
        SPLIT_PART(COALESCE(v_full_name, ''), ' ', 1),
        ''
      )
    ),
    ''
  );

  INSERT INTO public.user_profiles (
    user_id,
    full_name,
    preferred_name,
    onboarding_completed,
    onboarding_step,
    created_at,
    updated_at
  )
  VALUES (
    NEW.id,
    v_full_name,
    v_preferred_name,
    false,
    0,
    now(),
    now()
  )
  ON CONFLICT (user_id) DO NOTHING;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- PART B: Repair / Ensure Usage Intelligence Tables (Migration 010)
-- ============================================================================

DROP FUNCTION IF EXISTS public.reserve_alexandria_credits(TEXT, TEXT, TEXT, INTEGER, INTEGER, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.settle_alexandria_credits(TEXT, TEXT, INTEGER, INTEGER, INTEGER, BOOLEAN, TEXT, TEXT, TEXT, TEXT, TEXT);

CREATE TABLE IF NOT EXISTS public.usage_events (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL,
  trace_id TEXT,
  user_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  feature TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_capability TEXT NOT NULL,
  endpoint TEXT,
  operation TEXT,
  model TEXT,
  request_timestamp TIMESTAMPTZ NOT NULL,
  response_timestamp TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('success', 'partial', 'failed')),
  latency_ms INTEGER NOT NULL DEFAULT 0 CHECK (latency_ms >= 0),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  native_usage_units JSONB NOT NULL DEFAULT '{}'::jsonb,
  pricing_source TEXT NOT NULL DEFAULT 'unavailable',
  pricing_version TEXT,
  estimated_cost_usd NUMERIC(14, 6),
  confirmed_cost_usd NUMERIC(14, 6),
  billing_status TEXT NOT NULL DEFAULT 'unavailable' CHECK (
    billing_status IN ('confirmed', 'estimated', 'unavailable', 'provider_error', 'discovery_free')
  ),
  error_code TEXT,
  error_message TEXT,
  langfuse_trace_id TEXT,
  langfuse_delivery_status TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_usage_events_user_created
  ON public.usage_events (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_usage_events_account_created
  ON public.usage_events (account_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_usage_events_provider_created
  ON public.usage_events (provider, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_usage_events_feature_created
  ON public.usage_events (feature, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_usage_events_session
  ON public.usage_events (session_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_usage_events_created
  ON public.usage_events (created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_usage_events_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'public.usage_events is append-only; rows cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_usage_events_append_only ON public.usage_events;
CREATE TRIGGER trg_usage_events_append_only
  BEFORE UPDATE OR DELETE ON public.usage_events
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_usage_events_mutation();

-- Preserve any historical Alexandria ledger rows if legacy table exists
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'alexandria_execution_ledger'
  ) THEN
    INSERT INTO public.usage_events (
      id,
      request_id,
      user_id,
      account_id,
      session_id,
      feature,
      provider,
      provider_capability,
      endpoint,
      operation,
      request_timestamp,
      response_timestamp,
      status,
      latency_ms,
      retry_count,
      native_usage_units,
      pricing_source,
      estimated_cost_usd,
      confirmed_cost_usd,
      billing_status,
      error_message,
      metadata,
      created_at
    )
    SELECT
      'hist_' || l.id,
      l.id,
      COALESCE(NULLIF(l.user_id, ''), 'anonymous'),
      COALESCE(NULLIF(l.user_id, ''), 'anonymous'),
      COALESCE(NULLIF(l.session_id, ''), 'legacy_session'),
      'alexandria_research',
      'alexandria',
      l.provider || '/' || l.capability,
      '/v2/scrape',
      'alexandria_execution',
      l.created_at,
      l.created_at,
      CASE
        WHEN l.outcome = 'success' THEN 'success'
        WHEN l.outcome = 'partial' THEN 'partial'
        ELSE 'failed'
      END,
      0,
      0,
      jsonb_build_object(
        'legacyEstimatedCredits', l.estimated_credits,
        'legacyConfirmedCredits', l.confirmed_credits,
        'isProviderConfirmed', l.is_provider_confirmed,
        'requests', 1
      ),
      'legacy_migrated',
      NULL,
      NULL,
      CASE
        WHEN l.outcome IN ('provider_failure', 'rejected') THEN 'provider_error'
        ELSE 'unavailable'
      END,
      l.rejection_reason,
      jsonb_build_object(
        'migratedFrom', 'alexandria_execution_ledger',
        'legacyBillingStatus', l.billing_status
      ),
      l.created_at
    FROM public.alexandria_execution_ledger l
    ON CONFLICT (id) DO NOTHING;
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.provider_pricing_configs (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  capability_or_model TEXT NOT NULL,
  unit_type TEXT NOT NULL,
  unit_price_usd NUMERIC(14, 8),
  output_unit_price_usd NUMERIC(14, 8),
  cached_unit_price_usd NUMERIC(14, 8),
  pricing_source TEXT NOT NULL DEFAULT 'manual_override',
  version TEXT NOT NULL DEFAULT 'v1',
  notes TEXT,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, capability_or_model)
);

CREATE TABLE IF NOT EXISTS public.usage_alert_rules (
  id TEXT PRIMARY KEY,
  rule_type TEXT NOT NULL CHECK (
    rule_type IN (
      'monthly_spend_threshold',
      'provider_spike',
      'account_spend_threshold',
      'repeated_provider_errors',
      'cost_divergence'
    )
  ),
  name TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  threshold_value NUMERIC(14, 4) NOT NULL,
  window_hours INTEGER NOT NULL DEFAULT 24,
  provider TEXT,
  account_id TEXT,
  cooldown_minutes INTEGER NOT NULL DEFAULT 60,
  updated_by TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.usage_alerts (
  id TEXT PRIMARY KEY,
  rule_id TEXT REFERENCES public.usage_alert_rules(id) ON DELETE SET NULL,
  rule_type TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  provider TEXT,
  account_id TEXT,
  metric_value NUMERIC(14, 6),
  threshold_value NUMERIC(14, 6),
  acknowledged BOOLEAN NOT NULL DEFAULT FALSE,
  acknowledged_by TEXT,
  acknowledged_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_usage_alerts_created
  ON public.usage_alerts (created_at DESC);

CREATE TABLE IF NOT EXISTS public.billing_reconciliations (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  internal_request_count INTEGER NOT NULL DEFAULT 0,
  internal_native_units JSONB NOT NULL DEFAULT '{}'::jsonb,
  internal_estimated_usd NUMERIC(14, 6),
  provider_reported_usage JSONB NOT NULL DEFAULT '{}'::jsonb,
  provider_confirmed_billed_usd NUMERIC(14, 6) NOT NULL,
  unreconciled_usd NUMERIC(14, 6),
  divergence_pct NUMERIC(8, 2),
  status TEXT NOT NULL DEFAULT 'reconciled' CHECK (status IN ('reconciled', 'discrepancy_flagged', 'pending')),
  notes TEXT,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_billing_reconciliations_provider_period
  ON public.billing_reconciliations (provider, period_start DESC);

-- RLS & Grants
ALTER TABLE public.usage_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_pricing_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_alert_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usage_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.billing_reconciliations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read own usage events" ON public.usage_events;
CREATE POLICY "Users can read own usage events"
  ON public.usage_events
  FOR SELECT TO authenticated
  USING (
    auth.uid()::text = user_id
    OR (auth.jwt() -> 'app_metadata' ->> 'role') = 'admin'
  );

DROP POLICY IF EXISTS "Admins manage provider pricing configs" ON public.provider_pricing_configs;
CREATE POLICY "Admins manage provider pricing configs"
  ON public.provider_pricing_configs
  FOR ALL TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS "Admins manage usage alert rules" ON public.usage_alert_rules;
CREATE POLICY "Admins manage usage alert rules"
  ON public.usage_alert_rules
  FOR ALL TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS "Admins manage usage alerts" ON public.usage_alerts;
CREATE POLICY "Admins manage usage alerts"
  ON public.usage_alerts
  FOR ALL TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

DROP POLICY IF EXISTS "Admins manage billing reconciliations" ON public.billing_reconciliations;
CREATE POLICY "Admins manage billing reconciliations"
  ON public.billing_reconciliations
  FOR ALL TO authenticated
  USING ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin')
  WITH CHECK ((auth.jwt() -> 'app_metadata' ->> 'role') = 'admin');

REVOKE ALL ON TABLE
  public.usage_events,
  public.provider_pricing_configs,
  public.usage_alert_rules,
  public.usage_alerts,
  public.billing_reconciliations
FROM PUBLIC, anon;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT ON TABLE public.usage_events TO authenticated;
GRANT ALL ON TABLE
  public.usage_events,
  public.provider_pricing_configs,
  public.usage_alert_rules,
  public.usage_alerts,
  public.billing_reconciliations
TO service_role;

-- Reload PostgREST schema cache so API requests immediately recognize usage tables
NOTIFY pgrst, 'reload schema';

/*
================================================================================
SAFE SIGNUP VERIFICATION (run manually inside a rolled-back SQL transaction):

BEGIN;
INSERT INTO auth.users (id, instance_id, email, encrypted_password, aud, role, raw_user_meta_data, created_at, updated_at)
VALUES (
  '00000000-0000-4000-8000-000000009999',
  '00000000-0000-0000-0000-000000000000',
  'stage0-signup-test@example.com',
  'test-hash',
  'authenticated',
  'authenticated',
  '{"full_name":"Stage Zero Test User"}'::jsonb,
  now(),
  now()
);
SELECT user_id, full_name, preferred_name, onboarding_completed, onboarding_step
FROM public.user_profiles
WHERE user_id = '00000000-0000-4000-8000-000000009999';
ROLLBACK;

ROLLBACK INSTRUCTIONS (if needed to revert trigger):
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP FUNCTION IF EXISTS public.handle_new_user();
-- Then restore previous function/trigger definition if required (note migration 008 itself was broken;
-- rollback should either disable trigger temporarily or restore migration 004 definition).
================================================================================
*/
