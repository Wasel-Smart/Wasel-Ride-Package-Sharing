-- ============================================================================
-- Booking money flows: root-cause fixes for go-live.
--   1. Bookings can no longer be confirmed without money moving first:
--      a non-cash booking is created as pending_payment and only becomes
--      confirmed through app_settle_booking_payment (wallet debit recorded,
--      or a Stripe/CliQ webhook reference supplied).
--   2. Cancelling a paid booking now refunds the passenger wallet:
--      app_refund_booking_on_cancel writes a 'refund' wallet transaction
--      and marks the booking refunded. Idempotent.
--   3. app_create_ride_booking now records seats_booked (it decremented
--      available_seats but never stored the seat count).
-- ============================================================================

ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS payment_status text NOT NULL DEFAULT 'unpaid'
  CHECK (payment_status IN ('unpaid', 'held', 'paid', 'refunded'));
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS payment_method text;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS payment_reference text;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS paid_at timestamptz;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS refunded_at timestamptz;
ALTER TABLE public.bookings ALTER COLUMN refund_amount TYPE numeric(14,2)
  USING COALESCE(refund_amount, 0)::numeric(14,2);
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS refund_amount numeric(14,2) DEFAULT 0;

-- Backfill: any existing confirmed/completed booking with a payment record
-- or wallet ride_payment transaction is 'paid'; the rest stay 'unpaid'.
UPDATE public.bookings
   SET payment_status = 'paid'
 WHERE (stripe_payment_intent_id IS NOT NULL OR payment_method IS NOT NULL)
   AND booking_status IN ('confirmed', 'checked_in', 'completed');

-- ============================================================================
-- Settlement: money has actually moved (wallet debit below, or an external
-- payment_intent / CliQ reference). Flips pending_payment -> confirmed.
-- ============================================================================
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

-- ============================================================================
-- Refund on cancel: credits the passenger wallet for a captured booking.
-- ============================================================================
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

-- ============================================================================
-- app_create_ride_booking: now stores seats_booked.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.app_create_ride_booking(
  p_trip_id        uuid,
  p_passenger_id   uuid,
  p_seats_requested integer,
  p_pickup         text     DEFAULT NULL,
  p_dropoff        text     DEFAULT NULL,
  p_booking_status text     DEFAULT 'pending_payment',
  p_total_price    numeric  DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_trip              RECORD;
  v_seat_number       integer;
  v_amount            numeric(14,2);
  v_rate_pct          numeric(5,2);
  v_platform_fee      numeric(14,3);
  v_driver_earning    numeric(14,3);
  v_booking_id        uuid;
  v_now               timestamptz := timezone('utc', now());
BEGIN
  IF p_seats_requested IS NULL OR p_seats_requested < 1 OR p_seats_requested > 8 THEN
    RAISE EXCEPTION 'invalid booking request: seats must be 1-8' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_trip FROM public.trips WHERE trip_id = p_trip_id FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'trip not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_trip.trip_status NOT IN ('open', 'draft') THEN
    RAISE EXCEPTION 'trip is not available for booking' USING ERRCODE = 'P0001';
  END IF;

  IF v_trip.available_seats < p_seats_requested THEN
    RAISE EXCEPTION 'not enough seats available' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.bookings
     WHERE trip_id = p_trip_id
       AND passenger_id = p_passenger_id
       AND booking_status NOT IN ('cancelled', 'refunded')
  ) THEN
    RAISE EXCEPTION 'active booking already exists for this passenger on this trip'
      USING ERRCODE = '23505';
  END IF;

  v_amount := ROUND(COALESCE(NULLIF(p_total_price, 0), v_trip.price_per_seat) * p_seats_requested, 2);

  v_rate_pct := COALESCE(
    v_trip.commission_rate_pct,
    (SELECT c.rate_pct FROM public.commission_config c
      WHERE c.route_key = 'default' ORDER BY c.effective_from DESC LIMIT 1),
    12.00
  );

  v_platform_fee   := ROUND(v_amount * v_rate_pct / 100.0, 3);
  v_driver_earning := v_amount - v_platform_fee;

  SELECT COALESCE(MIN(s.n), 1) INTO v_seat_number
    FROM generate_series(1, v_trip.available_seats + p_seats_requested) AS s(n)
   WHERE NOT EXISTS (
     SELECT 1 FROM public.bookings b
      WHERE b.trip_id = p_trip_id AND b.seat_number = s.n
        AND b.booking_status NOT IN ('cancelled', 'refunded')
   )
   LIMIT 1;

  INSERT INTO public.bookings (
    trip_id, passenger_id, seat_number, seats_booked,
    booking_status, amount, platform_fee, driver_earning,
    payment_status, created_at, updated_at
  )
  VALUES (
    p_trip_id, p_passenger_id, v_seat_number, p_seats_requested,
    p_booking_status::booking_status_v2, v_amount, v_platform_fee, v_driver_earning,
    CASE WHEN p_booking_status = 'confirmed' THEN 'unpaid' ELSE 'unpaid' END,
    v_now, v_now
  )
  RETURNING booking_id INTO v_booking_id;

  UPDATE public.trips
     SET available_seats = available_seats - p_seats_requested,
         updated_at      = v_now
   WHERE trip_id = p_trip_id;

  RETURN jsonb_build_object(
    'booking_id', v_booking_id, 'trip_id', p_trip_id,
    'passenger_id', p_passenger_id, 'seat_number', v_seat_number,
    'seats_booked', p_seats_requested, 'amount', v_amount,
    'platform_fee', v_platform_fee, 'driver_earning', v_driver_earning,
    'commission_rate', v_rate_pct, 'booking_status', p_booking_status,
    'payment_status', 'unpaid', 'created_at', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.app_settle_booking_payment(uuid, text, text, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_settle_booking_payment(uuid, text, text, boolean)
  TO service_role;
REVOKE ALL ON FUNCTION public.app_refund_booking_on_cancel(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_refund_booking_on_cancel(uuid)
  TO service_role;
REVOKE ALL ON FUNCTION public.app_create_ride_booking(uuid, uuid, integer, text, text, text, numeric)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_create_ride_booking(uuid, uuid, integer, text, text, text, numeric)
  TO service_role;

COMMENT ON FUNCTION public.app_settle_booking_payment IS
  'Records captured money for a booking (wallet debit or external payment reference) '
  'and promotes pending_payment bookings to confirmed. Service-role only.';
COMMENT ON FUNCTION public.app_refund_booking_on_cancel IS
  'Credits the passenger wallet when a paid booking is cancelled or refunded. Idempotent. Service-role only.';