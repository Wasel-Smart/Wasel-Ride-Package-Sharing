-- Secure and serialize ride booking for the canonical Edge API and booking-service.
-- Apply after 20261213230306_add_pending_driver_booking_status.sql.
-- Preserve the optional pickup/drop-off details already accepted by both APIs.
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS pickup_location text,
  ADD COLUMN IF NOT EXISTS dropoff_location text;

CREATE OR REPLACE FUNCTION public.app_create_ride_booking(
  p_trip_id         uuid,
  p_passenger_id    uuid,
  p_seats_requested integer,
  p_pickup          text DEFAULT NULL,
  p_dropoff         text DEFAULT NULL,
  p_booking_status  text DEFAULT 'pending_driver',
  p_total_price     numeric DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_trip            public.trips%ROWTYPE;
  v_passenger       public.users%ROWTYPE;
  v_seat_number     integer;
  v_amount          numeric(14,2);
  v_rate_pct        numeric(5,2);
  v_platform_fee    numeric(14,3);
  v_driver_earning  numeric(14,3);
  v_booking_id      uuid;
  v_now             timestamptz := timezone('utc', now());
BEGIN
  IF p_seats_requested IS NULL OR p_seats_requested < 1 OR p_seats_requested > 8 THEN
    RAISE EXCEPTION 'invalid booking request: seats must be 1-8' USING ERRCODE = '22023';
  END IF;

  IF p_booking_status NOT IN ('pending_driver', 'pending_payment', 'confirmed') THEN
    RAISE EXCEPTION 'invalid booking request: status is not allowed' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_trip
    FROM public.trips
   WHERE trip_id = p_trip_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'trip not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_trip.trip_status <> 'open' THEN
    RAISE EXCEPTION 'trip is not available for booking' USING ERRCODE = 'P0001';
  END IF;
  IF v_trip.available_seats < p_seats_requested THEN
    RAISE EXCEPTION 'not enough seats available' USING ERRCODE = 'P0001';
  END IF;

  SELECT * INTO v_passenger
    FROM public.users
   WHERE id = p_passenger_id;
  IF NOT FOUND OR v_passenger.phone_verified_at IS NULL THEN
    RAISE EXCEPTION 'verified phone number required' USING ERRCODE = 'P0001';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.trips t
      JOIN public.drivers d ON d.driver_id = t.driver_id
     WHERE t.trip_id = p_trip_id
       AND d.user_id = p_passenger_id
  ) THEN
    RAISE EXCEPTION 'drivers cannot book their own trip' USING ERRCODE = 'P0001';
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

  -- Search only valid seat blocks within the physical vehicle capacity. A
  -- multi-seat booking reserves one contiguous range, not a single seat label.
  SELECT s.n INTO v_seat_number
    FROM generate_series(1, v_trip.total_seats - p_seats_requested + 1) AS s(n)
   WHERE NOT EXISTS (
     SELECT 1
       FROM public.bookings b
      WHERE b.trip_id = p_trip_id
        AND b.booking_status NOT IN ('cancelled', 'refunded')
        AND int4range(
              b.seat_number,
              b.seat_number + GREATEST(COALESCE(b.seats_booked, 1), 1),
              '[)'
            ) && int4range(s.n, s.n + p_seats_requested, '[)')
   )
   ORDER BY s.n
   LIMIT 1;

  IF v_seat_number IS NULL THEN
    RAISE EXCEPTION 'no contiguous seats available' USING ERRCODE = 'P0001';
  END IF;

  v_amount := ROUND(
    COALESCE(NULLIF(p_total_price, 0), v_trip.price_per_seat) * p_seats_requested,
    2
  );
  v_rate_pct := COALESCE(
    v_trip.commission_rate_pct,
    (SELECT c.rate_pct FROM public.commission_config c
      WHERE c.route_key = 'default' ORDER BY c.effective_from DESC LIMIT 1),
    12.00
  );
  v_platform_fee := ROUND(v_amount * v_rate_pct / 100.0, 3);
  v_driver_earning := v_amount - v_platform_fee;

  INSERT INTO public.bookings (
    trip_id, passenger_id, seat_number, seats_booked,
    pickup_location, dropoff_location,
    booking_status, amount, platform_fee, driver_earning,
    payment_status, created_at, updated_at
  ) VALUES (
    p_trip_id, p_passenger_id, v_seat_number, p_seats_requested,
    NULLIF(BTRIM(p_pickup), ''), NULLIF(BTRIM(p_dropoff), ''),
    p_booking_status::public.booking_status_v2, v_amount, v_platform_fee,
    v_driver_earning, 'unpaid', v_now, v_now
  ) RETURNING booking_id INTO v_booking_id;

  UPDATE public.trips
     SET available_seats = available_seats - p_seats_requested,
         updated_at = v_now
   WHERE trip_id = p_trip_id;

  RETURN jsonb_build_object(
    'booking_id', v_booking_id,
    'trip_id', p_trip_id,
    'passenger_id', p_passenger_id,
    'seat_number', v_seat_number,
    'seats_booked', p_seats_requested,
    'amount', v_amount,
    'platform_fee', v_platform_fee,
    'driver_earning', v_driver_earning,
    'commission_rate', v_rate_pct,
    'booking_status', p_booking_status,
    'payment_status', 'unpaid',
    'created_at', v_now
  );
END;
$$;

REVOKE ALL ON FUNCTION public.app_create_ride_booking(uuid, uuid, integer, text, text, text, numeric)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_create_ride_booking(uuid, uuid, integer, text, text, text, numeric)
  TO service_role;

COMMENT ON FUNCTION public.app_create_ride_booking IS
  'Service-role-only atomic ride reservation with phone verification, self-booking, open-trip, and contiguous-seat guards.';
