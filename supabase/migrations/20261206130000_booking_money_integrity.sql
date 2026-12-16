-- ============================================================================
-- Booking money integrity (follow-up to 20261204120000_booking_money_flows).
--
--  1. app_settle_booking_payment can no longer mark a booking 'paid' without
--     money moving. Wallet settlement ALWAYS debits the wallet; any other
--     method must carry a provider reference, and terminal bookings are refused.
--  2. app_refund_booking_on_cancel restores the seats the booking held (once),
--     and refuses to refund a booking that was already completed (the driver
--     has been paid).
--  3. app_complete_cash_booking lets the trip's driver complete a cash booking.
--     Cash never touches a wallet, so no earnings are credited; the platform fee
--     is recorded in cash_commission_due so it can be collected from the driver.
-- ============================================================================

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS cash_commission_due numeric(14,2) NOT NULL DEFAULT 0;

-- ---------------------------------------------------------------------------
-- 1. Settlement
-- ---------------------------------------------------------------------------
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
  v_method         text;
  v_debit          boolean;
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

  IF v_booking.booking_status::text IN ('cancelled', 'refunded', 'completed', 'rejected')
     OR v_booking.payment_status = 'refunded' THEN
    RAISE EXCEPTION 'booking can no longer be paid' USING ERRCODE = 'P0001';
  END IF;

  -- Wallet settlement always debits. A caller can no longer pass
  -- debit_wallet=false and still obtain a 'paid' booking.
  v_debit  := p_debit_wallet OR p_payment_method = 'wallet_balance';
  v_method := CASE WHEN v_debit THEN 'wallet_balance' ELSE p_payment_method END;

  IF NOT v_debit THEN
    IF p_payment_method NOT IN ('card_payment', 'local_gateway', 'government_api') THEN
      RAISE EXCEPTION 'unsupported payment method' USING ERRCODE = '22023';
    END IF;
    IF p_payment_reference IS NULL OR length(btrim(p_payment_reference)) < 6 THEN
      RAISE EXCEPTION 'a provider payment reference is required' USING ERRCODE = '22023';
    END IF;
  END IF;

  v_amount := COALESCE(v_booking.amount, 0);

  IF v_debit THEN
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
         payment_method      = v_method,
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

-- ---------------------------------------------------------------------------
-- 2. Refund on cancel: restore seats once, never refund a completed booking
-- ---------------------------------------------------------------------------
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
  v_holds_seats  boolean;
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

  -- The driver is paid when a booking completes; refunding afterwards would
  -- pay the same fare twice.
  IF v_booking.booking_status::text = 'completed' THEN
    RAISE EXCEPTION 'booking can no longer be paid' USING ERRCODE = 'P0001';
  END IF;

  v_holds_seats := v_booking.booking_status::text NOT IN ('cancelled', 'refunded', 'rejected');
  v_amount := CASE WHEN v_booking.payment_status IN ('paid', 'succeeded', 'settled', 'captured') THEN COALESCE(v_booking.amount, 0) ELSE 0 END;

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

  IF v_holds_seats THEN
    UPDATE public.trips
       SET available_seats = available_seats + GREATEST(COALESCE(v_booking.seats_booked, 1), 1),
           updated_at      = v_now
     WHERE trip_id = v_booking.trip_id;
  END IF;

  RETURN jsonb_build_object(
    'booking_id', p_booking_id,
    'refund_amount', v_amount,
    'wallet_transaction_id', v_txn_id,
    'seats_restored', v_holds_seats
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- 3. Cash booking completion
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.app_complete_cash_booking(
  p_booking_id     uuid,
  p_actor_user_id  uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_booking  record;
  v_driver   uuid;
  v_actor    uuid;
  v_now      timestamptz := timezone('utc', now());
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE booking_id = p_booking_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'booking not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_booking.booking_status::text = 'completed' THEN
    RETURN jsonb_build_object('booking_id', p_booking_id, 'already_completed', true);
  END IF;

  IF COALESCE(v_booking.payment_method, '') <> 'cash' THEN
    RAISE EXCEPTION 'booking is not a cash booking' USING ERRCODE = 'P0001';
  END IF;

  IF v_booking.booking_status::text NOT IN ('confirmed', 'checked_in') THEN
    RAISE EXCEPTION 'booking is not ready to complete' USING ERRCODE = 'P0001';
  END IF;

  SELECT t.driver_id INTO v_driver FROM public.trips t WHERE t.trip_id = v_booking.trip_id;
  SELECT d.driver_id INTO v_actor  FROM public.drivers d WHERE d.user_id = p_actor_user_id;
  IF v_driver IS NULL OR v_actor IS NULL OR v_driver <> v_actor THEN
    RAISE EXCEPTION 'only the trip driver may complete this booking' USING ERRCODE = '42501';
  END IF;

  UPDATE public.bookings
     SET payment_status      = 'paid',
         paid_at             = COALESCE(paid_at, v_now),
         booking_status      = 'completed'::booking_status_v2,
         cash_commission_due = COALESCE(platform_fee, 0),
         updated_at          = v_now
   WHERE booking_id = p_booking_id;

  RETURN jsonb_build_object(
    'booking_id', p_booking_id,
    'payment_status', 'paid',
    'cash_commission_due', COALESCE(v_booking.platform_fee, 0)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.app_settle_booking_payment(uuid, text, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_settle_booking_payment(uuid, text, text, boolean) TO service_role;

REVOKE ALL ON FUNCTION public.app_refund_booking_on_cancel(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_refund_booking_on_cancel(uuid) TO service_role;

REVOKE ALL ON FUNCTION public.app_complete_cash_booking(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_complete_cash_booking(uuid, uuid) TO service_role;

COMMENT ON FUNCTION public.app_complete_cash_booking IS
  'Completes a cash booking for the trip driver. No wallet credit: cash was collected directly; the platform fee is recorded in cash_commission_due. Service-role only.';
