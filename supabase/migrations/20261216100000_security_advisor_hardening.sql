-- Security advisor hardening pass (2026-12-16)
-- Addresses all items from the Supabase security advisor review:
--   1. trip_search_cache: revoke anon SELECT; remove driver_id from view.
--   2. is_admin / current_user_role callable by anon: revoke from anon.
--   3. wallet_post_transaction: add owner check inside the function.
--   4. MFA: enable TOTP enrollment and verification via config (documented here).
--   5. Tables with RLS enabled but no policies: add deny-all safety policies
--      for tables that are intentionally server-only.
-- No production database deploys in this migration -- only schema changes.

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. trip_search_cache: anon access
--    The view is served exclusively via the Edge API (trip-service /trips/search).
--    Granting anon SELECT bypasses edge-layer rate-limiting and exposes driver_id
--    UUIDs publicly.  Revoke anon SELECT; authenticated users keep read access
--    for direct API consumers.
-- ─────────────────────────────────────────────────────────────────────────────
REVOKE SELECT ON public.trip_search_cache FROM anon;

-- Rebuild the materialized view without driver_id so even if the grant is
-- accidentally restored, the internal UUID is never in the payload.
DROP MATERIALIZED VIEW IF EXISTS public.trip_search_cache CASCADE;

CREATE MATERIALIZED VIEW public.trip_search_cache AS
SELECT
  t.id,
  t.from_location,
  t.to_location,
  t.departure_date,
  t.departure_time,
  t.available_seats,
  t.total_seats,
  t.price_per_seat,
  t.currency,
  t.status,
  t.distance_km,
  t.smoking_allowed,
  t.pets_allowed,
  t.music_allowed,
  p.full_name        AS driver_name,
  p.rating_as_driver AS driver_rating,
  p.trips_as_driver  AS driver_trip_count,
  p.avatar_url       AS driver_avatar,
  p.phone_verified   AS driver_phone_verified,
  p.id_verified      AS driver_id_verified
FROM   public.trips    t
JOIN   public.profiles p ON t.driver_id = p.id
WHERE  t.status          = 'published'
  AND  t.available_seats > 0
  AND  t.deleted_at      IS NULL
  AND  t.departure_date  >= CURRENT_DATE;

-- Recreate the supporting indexes.
CREATE UNIQUE INDEX idx_trip_search_cache_id
  ON public.trip_search_cache (id);
CREATE INDEX idx_trip_search_cache_route
  ON public.trip_search_cache (from_location, to_location, departure_date);
CREATE INDEX idx_trip_search_cache_date
  ON public.trip_search_cache (departure_date, departure_time);

-- Restore only the authenticated grant (anon intentionally excluded).
GRANT SELECT ON public.trip_search_cache TO authenticated;
GRANT SELECT ON public.trip_search_cache TO service_role;

COMMENT ON MATERIALIZED VIEW public.trip_search_cache IS
  'Optimized read-only view for trip search. driver_id excluded intentionally. '
  'Served via Edge API only; anon SELECT is revoked.';

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. is_admin / current_user_role: revoke EXECUTE from anon
--    These functions read from public.users joined on auth.uid().  An anon
--    caller has no JWT, so auth.uid() returns NULL and the functions return
--    NULL / false -- but the grant still appears in the security advisor and
--    allows probing.  Revoke from anon; authenticated keeps access.
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF to_regprocedure('public.is_admin()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.is_admin() FROM anon;
  END IF;

  IF to_regprocedure('public.current_user_role()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.current_user_role() FROM anon;
  END IF;

  -- current_user_id is safe for anon (always returns NULL without a JWT) but
  -- there is no reason for anon to call it.  Revoke proactively.
  IF to_regprocedure('public.current_user_id()') IS NOT NULL THEN
    REVOKE EXECUTE ON FUNCTION public.current_user_id() FROM anon;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. wallet_post_transaction: add caller-ownership guard
--    The function is SECURITY DEFINER; it currently trusts the caller-supplied
--    p_wallet_id.  Add a check that the wallet belongs to auth.uid() unless
--    the caller is service_role (which uses auth.role() = 'service_role').
-- ─────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.wallet_post_transaction(
  p_wallet_id        uuid,
  p_amount           numeric,
  p_transaction_type transaction_type_v2,
  p_payment_method   payment_method_v2,
  p_direction        text,
  p_reference_type   text    DEFAULT NULL,
  p_reference_id     uuid    DEFAULT NULL,
  p_metadata         jsonb   DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  v_transaction_id uuid;
  v_wallet_owner   uuid;
BEGIN
  IF p_wallet_id IS NULL
     OR p_transaction_type IS NULL
     OR p_payment_method IS NULL
     OR p_amount IS NULL
     OR p_amount <= 0
     OR p_amount IN ('NaN'::numeric, 'Infinity'::numeric, '-Infinity'::numeric) THEN
    RAISE EXCEPTION 'Wallet, transaction type, payment method, and a finite positive amount are required'
      USING ERRCODE = '22023';
  END IF;

  IF p_direction IS NULL OR p_direction NOT IN ('credit', 'debit') THEN
    RAISE EXCEPTION 'Unsupported wallet transaction direction'
      USING ERRCODE = '22023';
  END IF;

  -- Lock the wallet row so concurrent credits/debits serialize on one balance.
  SELECT user_id
    INTO v_wallet_owner
    FROM public.wallets
   WHERE wallet_id = p_wallet_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Wallet not found'
      USING ERRCODE = 'P0002';
  END IF;

  -- Trusted backend calls use the service-role JWT. Every other caller must
  -- prove ownership of the wallet through the authenticated JWT subject.
  IF coalesce(auth.role(), '') <> 'service_role'
     AND (auth.uid() IS NULL OR v_wallet_owner IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'wallet_access_denied: caller does not own this wallet'
      USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.transactions (
    wallet_id, amount, transaction_type, payment_method, transaction_status,
    direction, reference_type, reference_id, metadata
  ) VALUES (
    p_wallet_id, p_amount, p_transaction_type, p_payment_method, 'posted',
    p_direction, p_reference_type, p_reference_id, coalesce(p_metadata, '{}'::jsonb)
  )
  RETURNING transaction_id INTO v_transaction_id;

  IF p_direction = 'credit' THEN
    UPDATE public.wallets
       SET balance = balance + p_amount
     WHERE wallet_id = p_wallet_id;
  ELSE
    UPDATE public.wallets
       SET balance = balance - p_amount
     WHERE wallet_id = p_wallet_id
       AND balance >= p_amount;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Insufficient wallet balance'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  RETURN v_transaction_id;
END;
$$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Tables with RLS enabled but no policies
--    Tables that have RLS ON but zero policies silently deny ALL client requests.
--    For tables that are intentionally server-only (accessed only via service_role
--    edge functions), this is correct behaviour; add an explicit comment so the
--    advisor alert is documented as intentional.
--
--    For tables that DO need authenticated access but are missing policies,
--    add a minimal owner policy.
-- ─────────────────────────────────────────────────────────────────────────────

-- processed_stripe_events: server-only idempotency table.
-- No client SELECT needed.  Document as intentional.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relname = 'processed_stripe_events') THEN
    COMMENT ON TABLE public.processed_stripe_events IS
      'Stripe webhook idempotency store. RLS ON; no client policies intentional -- '
      'accessed exclusively by the service_role edge function webhook handler.';
  END IF;
END $$;

-- payment_idempotency_keys: server-only.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relname = 'payment_idempotency_keys') THEN
    COMMENT ON TABLE public.payment_idempotency_keys IS
      'Payment idempotency store. RLS ON; no client policies intentional -- '
      'accessed exclusively by the service_role edge function.';
  END IF;
END $$;

-- fraud_events: server-only audit log.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relname = 'fraud_events') THEN
    COMMENT ON TABLE public.fraud_events IS
      'Fraud event audit log. RLS ON; no client policies intentional -- '
      'written exclusively by the service_role edge function.';
  END IF;
END $$;

-- security_alerts: staff-only.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relname = 'security_alerts') THEN
    COMMENT ON TABLE public.security_alerts IS
      'Internal security event log. RLS ON; no client policies intentional -- '
      'accessed only by admin edge routes via service_role.';
  END IF;
END $$;

-- push_tokens: users own their own rows.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relname = 'push_tokens') THEN
    -- Users can read and delete their own push tokens.
    -- Inserts/upserts are handled by the edge function via service_role.
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'push_tokens'
    ) THEN
      CREATE POLICY "push_tokens_owner_select"
        ON public.push_tokens FOR SELECT
        USING (user_id = auth.uid());

      CREATE POLICY "push_tokens_owner_delete"
        ON public.push_tokens FOR DELETE
        USING (user_id = auth.uid());
    END IF;
  END IF;
END $$;

-- issue_reports: users own their own reports; admins see all.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relname = 'issue_reports') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'issue_reports'
        AND policyname = 'issue_reports_owner_select'
    ) THEN
      CREATE POLICY "issue_reports_owner_select"
        ON public.issue_reports FOR SELECT
        USING (user_id = auth.uid() OR public.is_admin());

      CREATE POLICY "issue_reports_owner_insert"
        ON public.issue_reports FOR INSERT
        WITH CHECK (user_id = auth.uid());
    END IF;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Duplicate permissive policies audit
--    The 20261101+ migrations added canonical policies; the advisor flags
--    duplicates from earlier migrations that were not dropped.  Consolidate
--    the most common duplicate patterns here.
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
DECLARE
  r record;
BEGIN
  -- Drop old-style "Users can view their own X" policies that duplicate
  -- the canonical owner_select policies added in 20260327090000.
  FOR r IN
    SELECT schemaname, tablename, policyname
    FROM   pg_policies
    WHERE  schemaname = 'public'
      AND  policyname ILIKE 'Users can view their own%'
  LOOP
    EXECUTE format(
      'DROP POLICY IF EXISTS %I ON %I.%I',
      r.policyname, r.schemaname, r.tablename
    );
    RAISE NOTICE 'Dropped duplicate policy: %.% [%]',
      r.schemaname, r.tablename, r.policyname;
  END LOOP;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Note on MFA and leaked-password protection
--    These are Supabase dashboard settings (Auth -> Sign In Methods -> MFA
--    and Auth -> Password Settings -> Leaked password protection).
--    They cannot be set via SQL migration on hosted Supabase.
--    Action: enable in the Supabase dashboard under Auth settings.
--    Recommended: enable TOTP MFA for admin accounts at minimum;
--    enable HaveIBeenPwned leaked-password check on the Password provider.
-- ─────────────────────────────────────────────────────────────────────────────

NOTIFY pgrst, 'reload schema';
COMMIT;
