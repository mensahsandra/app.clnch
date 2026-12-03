-- Alexandria Credit Governance & Spending Control Tables + Atomic RPCs
-- Enforces per-user + per-session credit caps safely under concurrent requests.

CREATE TABLE IF NOT EXISTS public.alexandria_session_allowances (
  scope_key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  session_cap INTEGER NOT NULL CHECK (session_cap > 0),
  credits_reserved INTEGER NOT NULL DEFAULT 0 CHECK (credits_reserved >= 0),
  credits_consumed INTEGER NOT NULL DEFAULT 0 CHECK (credits_consumed >= 0),
  execution_count INTEGER NOT NULL DEFAULT 0,
  discovery_count INTEGER NOT NULL DEFAULT 0,
  rejected_count INTEGER NOT NULL DEFAULT 0,
  reset_policy TEXT NOT NULL DEFAULT 'per_session',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.alexandria_execution_ledger (
  id TEXT PRIMARY KEY,
  scope_key TEXT NOT NULL,
  user_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  capability TEXT NOT NULL,
  estimated_credits INTEGER NOT NULL CHECK (estimated_credits >= 0),
  confirmed_credits INTEGER,
  is_provider_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
  remaining_allowance INTEGER NOT NULL DEFAULT 0,
  outcome TEXT NOT NULL,
  billing_status TEXT NOT NULL,
  rejected_by_limit BOOLEAN NOT NULL DEFAULT FALSE,
  rejection_reason TEXT,
  request_signature TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_alexandria_ledger_scope
  ON public.alexandria_execution_ledger (scope_key, created_at DESC);

ALTER TABLE public.alexandria_session_allowances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alexandria_execution_ledger ENABLE ROW LEVEL SECURITY;

-- Atomic reservation with FOR UPDATE row lock to prevent concurrent allowance overspend
CREATE OR REPLACE FUNCTION public.reserve_alexandria_credits(
  p_scope_key TEXT,
  p_user_id TEXT,
  p_session_id TEXT,
  p_session_cap INTEGER,
  p_estimated_credits INTEGER,
  p_provider TEXT,
  p_capability TEXT,
  p_reservation_id TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_row public.alexandria_session_allowances%ROWTYPE;
  v_remaining INTEGER;
BEGIN
  INSERT INTO public.alexandria_session_allowances (
    scope_key, user_id, session_id, session_cap
  )
  VALUES (
    p_scope_key, p_user_id, p_session_id, p_session_cap
  )
  ON CONFLICT (scope_key) DO NOTHING;

  SELECT *
  INTO v_row
  FROM public.alexandria_session_allowances
  WHERE scope_key = p_scope_key
  FOR UPDATE;

  IF (v_row.credits_consumed + v_row.credits_reserved + p_estimated_credits) > p_session_cap THEN
    v_remaining := GREATEST(0, p_session_cap - v_row.credits_consumed - v_row.credits_reserved);

    UPDATE public.alexandria_session_allowances
    SET rejected_count = rejected_count + 1,
        session_cap = p_session_cap,
        updated_at = NOW()
    WHERE scope_key = p_scope_key;

    INSERT INTO public.alexandria_execution_ledger (
      id, scope_key, user_id, session_id, provider, capability,
      estimated_credits, confirmed_credits, is_provider_confirmed,
      remaining_allowance, outcome, billing_status, rejected_by_limit, rejection_reason
    )
    VALUES (
      p_reservation_id || '_rej', p_scope_key, p_user_id, p_session_id, p_provider, p_capability,
      p_estimated_credits, NULL, FALSE,
      v_remaining, 'rejected', 'rejected_by_limit', TRUE,
      'Session credit cap exceeded under atomic allowance lock.'
    );

    RETURN jsonb_build_object(
      'allowed', FALSE,
      'remaining_allowance', v_remaining
    );
  END IF;

  UPDATE public.alexandria_session_allowances
  SET credits_reserved = credits_reserved + p_estimated_credits,
      session_cap = p_session_cap,
      updated_at = NOW()
  WHERE scope_key = p_scope_key;

  v_remaining := GREATEST(0, p_session_cap - v_row.credits_consumed - (v_row.credits_reserved + p_estimated_credits));

  RETURN jsonb_build_object(
    'allowed', TRUE,
    'remaining_allowance', v_remaining
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.settle_alexandria_credits(
  p_scope_key TEXT,
  p_reservation_id TEXT,
  p_estimated_credits INTEGER,
  p_charged_credits INTEGER,
  p_confirmed_credits INTEGER,
  p_is_provider_confirmed BOOLEAN,
  p_outcome TEXT,
  p_billing_status TEXT,
  p_provider TEXT,
  p_capability TEXT,
  p_request_signature TEXT
) RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_row public.alexandria_session_allowances%ROWTYPE;
  v_remaining INTEGER;
BEGIN
  SELECT *
  INTO v_row
  FROM public.alexandria_session_allowances
  WHERE scope_key = p_scope_key
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('settled', FALSE);
  END IF;

  UPDATE public.alexandria_session_allowances
  SET credits_reserved = GREATEST(0, credits_reserved - p_estimated_credits),
      credits_consumed = credits_consumed + GREATEST(0, p_charged_credits),
      execution_count = execution_count + 1,
      updated_at = NOW()
  WHERE scope_key = p_scope_key
  RETURNING * INTO v_row;

  v_remaining := GREATEST(0, v_row.session_cap - v_row.credits_consumed - v_row.credits_reserved);

  INSERT INTO public.alexandria_execution_ledger (
    id, scope_key, user_id, session_id, provider, capability,
    estimated_credits, confirmed_credits, is_provider_confirmed,
    remaining_allowance, outcome, billing_status, rejected_by_limit, request_signature
  )
  VALUES (
    p_reservation_id, p_scope_key, v_row.user_id, v_row.session_id, p_provider, p_capability,
    p_estimated_credits, p_confirmed_credits, p_is_provider_confirmed,
    v_remaining, p_outcome, p_billing_status, FALSE, p_request_signature
  )
  ON CONFLICT (id) DO NOTHING;

  RETURN jsonb_build_object(
    'settled', TRUE,
    'remaining_allowance', v_remaining,
    'credits_consumed', v_row.credits_consumed
  );
END;
$$;
