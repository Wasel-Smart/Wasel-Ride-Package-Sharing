-- =============================================================================
-- Migration: Fix commission payout split in app_credit_driver_earnings
-- Date:      2026-11-27
-- Depends:   20261126030000_commission_model.sql (adds driver_earning / platform_fee)
--            20261126040000_wire_commission_into_booking_rpc.sql (populates them)
--
-- Problem
-- -------
-- app_credit_driver_earnings (defined in 20260327090000_production_operating_model.sql)
-- credits the driver wallet with v_booking.amount — the full fare — instead of
-- v_booking.driver_earning.  platform_fee is never recorded anywhere.
-- Wasel therefore receives 0% of every trip instead of the configured rate.
--
-- app_confirm_package_delivery has the same defect: it uses v_package.fee_amount
-- instead of v_package.driver_earning.
--
-- Fix
-- ---
-- 1. Create platform_fee_ledger to record Wasel's share of every settled booking.
-- 2. Replace app_credit_driver_earnings to:
--      a. Credit the driver with CASE WHEN driver_earning > 0 THEN driver_earning
--         ELSE amount END  (backward-safe: pre-commission bookings have driver_earning=0).
--      b. Record the platform_fee in platform_fee_ledger when it is non-zero.
-- 3. Replace app_confirm_package_delivery with the same fix for package deliveries.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Platform fee ledger
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.platform_fee_ledger (
  ledger_id      uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id     uuid        REFERENCES public.bookings(booking_id) ON DELETE RESTRICT,
  package_id     uuid        REFERENCES public.packages(package_id) ON DELETE RESTRICT,
  amount         NUMERIC(14,3) NOT NULL CHECK (amount > 0),
  commission_pct NUMERIC(5,2),
  reference_type text        NOT NULL CHECK (reference_type IN ('booking', 'package')),
  settled_at     timestamptz NOT NULL DEFAULT timezone('utc', now()),
  metadata       jsonb       NOT NULL DEFAULT '{}'::jsonb,
  CONSTRAINT chk_platform_fee_ledger_one_reference
    CHECK (
      (booking_id IS NOT NULL AND package_id IS NULL)
      OR
      (package_id IS NOT NULL AND booking_id IS NULL)
    )
);

-- Reconcile installations that already have the earlier package-only ledger.
-- CREATE TABLE IF NOT EXISTS alone does not add the booking settlement columns.
ALTER TABLE public.platform_fee_ledger
  ADD COLUMN IF NOT EXISTS booking_id uuid,
  ADD COLUMN IF NOT EXISTS settled_at timestamptz NOT NULL DEFAULT timezone('utc', now());

ALTER TABLE public.platform_fee_ledger
  ALTER COLUMN package_id DROP NOT NULL;

ALTER TABLE public.platform_fee_ledger
  DROP CONSTRAINT IF EXISTS platform_fee_ledger_reference_type_check;
ALTER TABLE public.platform_fee_ledger
  ADD CONSTRAINT platform_fee_ledger_reference_type_check
  CHECK (reference_type IN ('booking', 'package'));

DO $
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.platform_fee_ledger'::regclass
      AND conname = 'platform_fee_ledger_booking_id_fkey'
  ) THEN
    ALTER TABLE public.platform_fee_ledger
      ADD CONSTRAINT platform_fee_ledger_booking_id_fkey
      FOREIGN KEY (booking_id) REFERENCES public.bookings(booking_id) ON DELETE RESTRICT;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.platform_fee_ledger'::regclass
      AND conname = 'chk_platform_fee_ledger_one_reference'
  ) THEN
    ALTER TABLE public.platform_fee_ledger
      ADD CONSTRAINT chk_platform_fee_ledger_one_reference
      CHECK (
        (booking_id IS NOT NULL AND package_id IS NULL)
        OR (package_id IS NOT NULL AND booking_id IS NULL)
      );
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.platform_fee_ledger
    WHERE booking_id IS NOT NULL
    GROUP BY booking_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate booking rows exist in platform_fee_ledger; reconcile before unique index creation';
  END IF;
END
$;

COMMENT ON TABLE public.platform_fee_ledger IS
  'Append-only record of Wasel''s platform fee share on every settled booking or '
  'package delivery. Populated by app_credit_driver_earnings and '
  'app_confirm_package_delivery. Never delete rows.';

CREATE UNIQUE INDEX IF NOT EXISTS uq_platform_fee_ledger_booking_id
  ON public.platform_fee_ledger (booking_id)
  WHERE booking_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_platform_fee_ledger_settled_at
  ON public.platform_fee_ledger (settled_at DESC);

-- Service-role only: the ledger is an internal revenue record.
ALTER TABLE public.platform_fee_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_fee_ledger FROM anon, authenticated;

-- ---------------------------------------------------------------------------
-- 2. app_credit_driver_earnings — fixed version
-- ---------------------------------------------------------------------------
-- Changes vs. original:
--   • Credits driver_earning (not amount) when driver_earning > 0.
--   • Inserts a row in platform_fee_ledger when platform_fee > 0.
--   • SECURITY DEFINER + search_path hardening (matches newer RPCs).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_credit_driver_earnings(p_booking_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking         RECORD;
  v_driver_user_id  uuid;
  v_driver_wallet_id uuid;
  v_transaction_id  uuid;
  v_payout_amount   NUMERIC(14,3);
  v_platform_fee    NUMERIC(14,3);
BEGIN
  SELECT b.*, t.driver_id
    INTO v_booking
    FROM public.bookings b
    JOIN public.trips t ON t.trip_id = b.trip_id
   WHERE b.booking_id = p_booking_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Booking not found' USING ERRCODE = 'P0002';
  END IF;

  -- Use the commission-split columns when they carry a real value.
  -- Pre-commission bookings (driver_earning = 0 or NULL) fall back to the full
  -- amount so their drivers are not under-paid.
  v_payout_amount := CASE
    WHEN COALESCE(v_booking.driver_earning, 0) > 0
    THEN v_booking.driver_earning::NUMERIC(14,3)
    ELSE v_booking.amount::NUMERIC(14,3)
  END;

  v_platform_fee := CASE
    WHEN COALESCE(v_booking.driver_earning, 0) > 0
    THEN COALESCE(v_booking.platform_fee, 0)::NUMERIC(14,3)
    ELSE 0
  END;

  SELECT user_id INTO v_driver_user_id
    FROM public.drivers
   WHERE driver_id = v_booking.driver_id;

  SELECT wallet_id INTO v_driver_wallet_id
    FROM public.wallets
   WHERE user_id = v_driver_user_id;

  IF v_driver_wallet_id IS NULL THEN
    RAISE EXCEPTION 'Driver wallet not found for booking %', p_booking_id USING ERRCODE = 'P0002';
  END IF;

  v_transaction_id := public.wallet_post_transaction(
    v_driver_wallet_id,
    v_payout_amount,
    'driver_earning',
    'wallet_balance',
    'credit',
    'booking',
    p_booking_id,
    jsonb_build_object(
      'trip_id',         v_booking.trip_id,
      'payout_amount',   v_payout_amount,
      'platform_fee',    v_platform_fee,
      'full_amount',     v_booking.amount
    )
  );

  -- Record Wasel's share in the platform fee ledger.
  IF v_platform_fee > 0 THEN
    INSERT INTO public.platform_fee_ledger (
      booking_id, amount, commission_pct, reference_type, metadata
    )
    VALUES (
      p_booking_id,
      v_platform_fee,
      CASE WHEN v_booking.amount > 0
           THEN ROUND(v_platform_fee / v_booking.amount * 100, 2)
           ELSE NULL END,
      'booking',
      jsonb_build_object(
        'trip_id',       v_booking.trip_id,
        'driver_id',     v_booking.driver_id,
        'full_amount',   v_booking.amount,
        'payout_amount', v_payout_amount
      )
    );
  END IF;

  UPDATE public.bookings
     SET booking_status = 'completed'
   WHERE booking_id = p_booking_id;

  RETURN v_transaction_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. app_confirm_package_delivery — fixed version
-- ---------------------------------------------------------------------------
-- Changes vs. original:
--   • Credits driver_earning (not fee_amount) when driver_earning > 0.
--   • Inserts a row in platform_fee_ledger when platform_fee > 0.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_confirm_package_delivery(
  p_package_id uuid,
  p_driver_id  uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_package         RECORD;
  v_driver_user_id  uuid;
  v_driver_wallet_id uuid;
  v_transaction_id  uuid;
  v_payout_amount   NUMERIC(14,3);
  v_platform_fee    NUMERIC(14,3);
BEGIN
  SELECT * INTO v_package
    FROM public.packages
   WHERE package_id = p_package_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Package not found' USING ERRCODE = 'P0002';
  END IF;

  -- Use the commission-split columns when populated; fall back to fee_amount.
  v_payout_amount := CASE
    WHEN COALESCE(v_package.driver_earning, 0) > 0
    THEN v_package.driver_earning::NUMERIC(14,3)
    ELSE v_package.fee_amount::NUMERIC(14,3)
  END;

  v_platform_fee := CASE
    WHEN COALESCE(v_package.driver_earning, 0) > 0
    THEN COALESCE(v_package.platform_fee, 0)::NUMERIC(14,3)
    ELSE 0
  END;

  SELECT user_id INTO v_driver_user_id
    FROM public.drivers
   WHERE driver_id = p_driver_id;

  SELECT wallet_id INTO v_driver_wallet_id
    FROM public.wallets
   WHERE user_id = v_driver_user_id;

  IF v_driver_wallet_id IS NULL THEN
    RAISE EXCEPTION 'Driver wallet not found for package delivery %', p_package_id USING ERRCODE = 'P0002';
  END IF;

  v_transaction_id := public.wallet_post_transaction(
    v_driver_wallet_id,
    v_payout_amount,
    'driver_earning',
    'wallet_balance',
    'credit',
    'package',
    p_package_id,
    jsonb_build_object(
      'trip_id',       v_package.trip_id,
      'payout_amount', v_payout_amount,
      'platform_fee',  v_platform_fee,
      'full_fee',      v_package.fee_amount
    )
  );

  -- Record Wasel's share in the platform fee ledger.
  IF v_platform_fee > 0 THEN
    INSERT INTO public.platform_fee_ledger (
      package_id, amount, commission_pct, reference_type, metadata
    )
    VALUES (
      p_package_id,
      v_platform_fee,
      CASE WHEN v_package.fee_amount > 0
           THEN ROUND(v_platform_fee / v_package.fee_amount * 100, 2)
           ELSE NULL END,
      'package',
      jsonb_build_object(
        'driver_id',     p_driver_id,
        'trip_id',       v_package.trip_id,
        'full_fee',      v_package.fee_amount,
        'payout_amount', v_payout_amount
      )
    );
  END IF;

  UPDATE public.packages
     SET package_status = 'delivered',
         delivered_at   = timezone('utc', now())
   WHERE package_id = p_package_id;

  INSERT INTO public.package_events (package_id, event_type, event_status, notes, created_by)
  VALUES (p_package_id, 'delivery', 'delivered', 'Package delivery confirmed', v_driver_user_id);

  RETURN v_transaction_id;
END;
$$;

-- ---------------------------------------------------------------------------
-- 4. Lock down both RPCs to service_role only
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.app_credit_driver_earnings(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_credit_driver_earnings(uuid)
  TO service_role;

REVOKE ALL ON FUNCTION public.app_confirm_package_delivery(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_confirm_package_delivery(uuid, uuid)
  TO service_role;

COMMENT ON FUNCTION public.app_credit_driver_earnings IS
  'Settle a completed booking: credit the driver''s wallet with driver_earning '
  '(not the full amount), record platform_fee in platform_fee_ledger, and mark '
  'the booking completed. Falls back to the full amount for pre-commission rows '
  '(driver_earning = 0).';

COMMENT ON FUNCTION public.app_confirm_package_delivery IS
  'Confirm package delivery: credit the carrier''s wallet with driver_earning '
  '(not the full fee_amount), record platform_fee in platform_fee_ledger, and '
  'mark the package delivered.';
