-- ============================================================================
-- Rollback for 20261206130000_booking_money_integrity.sql
--
-- Restores app_settle_booking_payment and app_refund_booking_on_cancel to the
-- definitions from 20261204120000_booking_money_flows.sql and drops
-- app_complete_cash_booking.
--
-- WARNING: the restored settle function allows debit_wallet=false to mark a
-- booking 'paid' without money moving. Only roll back if the new functions are
-- actively breaking production, and re-apply the forward migration afterwards.
--
-- bookings.cash_commission_due is dropped only when no booking carries a
-- non-zero amount, so recorded driver commission is never destroyed silently.
-- ============================================================================

DROP FUNCTION IF EXISTS public.app_complete_cash_booking(uuid, uuid);

CREATE OR REPLACE FUNCTION public.app_settle_booking_payment(
  p_booking_id         uuid,
  p_payment_method     text,
  p_payment_reference  text DEFAULT NULL,
  p_debit_wallet       boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking        record;
  v_wallet_id      uuid;
  v_debit_txn_id   uuid;
  v_amount         numeric(14,2);
  v_now            timestamptz := timezone('utc', now());
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE booking_id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'booking not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_booking.payment_status = 'paid' THEN
    RETURN jsonb_build_object('booking_id', p_booking_id, 'payment_status', 'paid',
      'already_settled', true);
  END IF;

  v_amount := COALESCE(v_booking.amount, 0);

  IF p_debit_wallet THEN
    SELECT wallet_id INTO v_wallet_id FROM public.wallets WHERE user_id = v_booking.passenger_id;
    IF v_wallet_id IS NULL THEN
      RAISE EXCEPTION 'passenger wallet not found' USING ERRCODE = 'P0002';
    END IF;
    IF (SELECT balance FROM public.wallets WHERE wallet_id = v_wallet_id FOR UPDATE) < v_amount THEN
      RAISE EXCEPTION 'insufficient wallet balance' USING ERRCODE = 'P0001';
    END IF;
    v_debit_txn_id := public.wallet_post_transaction(
      v_wallet_id, v_amount, 'ride_payment'::transaction_type_v2,
      'wallet_balance'::payment_method_v2, 'debit', 'booking', p_booking_id,
      jsonb_build_object('reason', 'ride_booking_payment', 'booking_id', p_booking_id)
    );
  END IF;

  UPDATE public.bookings
     SET payment_status      = 'paid',
         payment_method      = p_payment_method,
         payment_reference   = COALESCE(p_payment_reference, payment_reference),
         paid_at             = v_now,
         booking_status      = CASE WHEN booking_status = 'pending_payment'::booking_status_v2
                                    THEN 'confirmed'::booking_status_v2
                                    ELSE booking_status END,
         updated_at          = v_now
   WHERE booking_id = p_booking_id;

  RETURN jsonb_build_object(
    'booking_id', p_booking_id,
    'payment_status', 'paid',
    'amount', v_amount,
    'wallet_debit_transaction_id', v_debit_txn_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.app_refund_booking_on_cancel(
  p_booking_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking      record;
  v_wallet_id    uuid;
  v_txn_id       uuid;
  v_amount       numeric(14,2);
  v_now          timestamptz := timezone('utc', now());
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE booking_id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'booking not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_booking.payment_status = 'refunded' THEN
    RETURN jsonb_build_object('booking_id', p_booking_id, 'refund_amount', 0,
      'already_refunded', true);
  END IF;

  v_amount := CASE WHEN v_booking.payment_status = 'paid' THEN COALESCE(v_booking.amount, 0) ELSE 0 END;

  IF v_amount > 0 THEN
    SELECT wallet_id INTO v_wallet_id FROM public.wallets WHERE user_id = v_booking.passenger_id;
    IF v_wallet_id IS NULL THEN
      RAISE EXCEPTION 'passenger wallet not found' USING ERRCODE = 'P0002';
    END IF;
    v_txn_id := public.wallet_post_transaction(
      v_wallet_id, v_amount, 'refund'::transaction_type_v2,
      COALESCE(NULLIF(v_booking.payment_method, ''), 'wallet_balance')::payment_method_v2,
      'credit', 'booking', p_booking_id,
      jsonb_build_object('reason', 'booking_cancelled', 'booking_id', p_booking_id)
    );
  END IF;

  UPDATE public.bookings
     SET payment_status = 'refunded',
         booking_status = 'refunded'::booking_status_v2,
         refund_amount  = COALESCE(refund_amount, 0) + v_amount,
         refunded_at    = v_now,
         updated_at     = v_now
   WHERE booking_id = p_booking_id;

  RETURN jsonb_build_object(
    'booking_id', p_booking_id,
    'refund_amount', v_amount,
    'wallet_transaction_id', v_txn_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.app_settle_booking_payment(uuid, text, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_settle_booking_payment(uuid, text, text, boolean) TO service_role;

REVOKE ALL ON FUNCTION public.app_refund_booking_on_cancel(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_refund_booking_on_cancel(uuid) TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.bookings WHERE cash_commission_due <> 0) THEN
    ALTER TABLE public.bookings DROP COLUMN IF EXISTS cash_commission_due;
  ELSE
    RAISE NOTICE 'bookings.cash_commission_due kept: rows with recorded commission exist';
  END IF;
END
$$;
