-- Enforce one active reservation per physical seat, including writes that
-- bypass app_book_trip(). The RPC also validates seat bounds and occupancy
-- while holding the trip row lock for a clear, race-safe failure.
BEGIN;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.bookings
    WHERE seat_number IS NOT NULL
      AND COALESCE(booking_status, 'pending_payment') NOT IN ('cancelled', 'refunded')
    GROUP BY trip_id, seat_number
    HAVING COUNT(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot enforce active seat uniqueness: duplicate active trip/seat assignments exist';
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_trip_active_seat_uidx
  ON public.bookings (trip_id, seat_number)
  WHERE seat_number IS NOT NULL
    AND COALESCE(booking_status, 'pending_payment') NOT IN ('cancelled', 'refunded');

CREATE OR REPLACE FUNCTION public.app_book_trip(
  p_trip_id uuid,
  p_passenger_id uuid,
  p_seat_number integer,
  p_payment_method public.payment_method_v2 DEFAULT 'wallet_balance'::public.payment_method_v2
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'auth'
AS $function$
DECLARE
  v_trip record;
  v_wallet_id uuid;
  v_booking_id uuid;
  v_transaction_id uuid;
  v_passenger_level public.verification_level_v2;
BEGIN
  IF COALESCE(auth.jwt() ->> 'role', '') <> 'service_role'
     AND (auth.uid() IS NULL OR p_passenger_id IS DISTINCT FROM public.current_user_id()) THEN
    RAISE EXCEPTION 'Not authorized to book for this passenger' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_trip
  FROM public.trips
  WHERE trip_id = p_trip_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Trip not found'; END IF;

  IF p_seat_number IS NULL OR p_seat_number < 1 OR p_seat_number > v_trip.total_seats THEN
    RAISE EXCEPTION 'Seat number is outside this trip capacity' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.bookings b
    WHERE b.trip_id = p_trip_id
      AND b.seat_number = p_seat_number
      AND COALESCE(b.booking_status, 'pending_payment') NOT IN ('cancelled', 'refunded')
  ) THEN
    RAISE EXCEPTION 'Seat is already reserved' USING ERRCODE = '23505';
  END IF;

  IF v_trip.trip_status NOT IN ('open', 'booked') THEN
    RAISE EXCEPTION 'Trip is not open for booking';
  END IF;
  IF v_trip.available_seats <= 0 THEN
    RAISE EXCEPTION 'No seats available';
  END IF;

  SELECT verification_level INTO v_passenger_level
  FROM public.users
  WHERE id = p_passenger_id;
  IF v_passenger_level IS NULL OR v_passenger_level = 'level_0' THEN
    RAISE EXCEPTION 'Passenger must complete phone verification before booking';
  END IF;

  IF p_payment_method IS DISTINCT FROM 'wallet_balance'::public.payment_method_v2 THEN
    RAISE EXCEPTION 'Use the secure payment checkout for non-wallet payment methods' USING ERRCODE = '22023';
  END IF;

  SELECT wallet_id INTO v_wallet_id
  FROM public.wallets
  WHERE user_id = p_passenger_id;
  IF v_wallet_id IS NULL THEN
    RAISE EXCEPTION 'Passenger wallet not found';
  END IF;

  v_transaction_id := public.wallet_post_transaction(
    v_wallet_id, v_trip.price_per_seat, 'ride_payment', p_payment_method, 'debit',
    'trip', p_trip_id, jsonb_build_object('seat_number', p_seat_number)
  );

  INSERT INTO public.bookings (
    trip_id, passenger_id, seat_number, booking_status, amount, payment_transaction_id
  )
  VALUES (
    p_trip_id, p_passenger_id, p_seat_number, 'confirmed', v_trip.price_per_seat, v_transaction_id
  )
  RETURNING booking_id INTO v_booking_id;

  UPDATE public.trips
  SET available_seats = available_seats - 1,
      trip_status = CASE WHEN available_seats - 1 = 0 THEN 'booked' ELSE trip_status END
  WHERE trip_id = p_trip_id;

  RETURN v_booking_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.app_book_trip(uuid,uuid,integer,public.payment_method_v2)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_book_trip(uuid,uuid,integer,public.payment_method_v2)
  TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
