-- Server-owned booking creation and pricing.
-- The Edge Function is the only caller of app_create_ride_booking; clients
-- cannot write booking rows directly or choose their own amount/status.

CREATE OR REPLACE FUNCTION public.app_create_ride_booking(
  p_trip_id UUID,
  p_passenger_id UUID,
  p_seats_requested INTEGER,
  p_pickup TEXT DEFAULT NULL,
  p_dropoff TEXT DEFAULT NULL,
  p_booking_status TEXT DEFAULT 'pending_driver',
  p_total_price NUMERIC DEFAULT 0
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
DECLARE
  v_trip RECORD;
  v_passenger RECORD;
  v_driver_user_id UUID;
  v_seat_number INTEGER;
  v_amount NUMERIC(14,2);
  v_rate_pct NUMERIC(5,2);
  v_platform_fee NUMERIC(14,3);
  v_driver_earning NUMERIC(14,3);
  v_booking_id UUID;
  v_now TIMESTAMPTZ := now();
BEGIN
  IF p_seats_requested IS NULL OR p_seats_requested < 1 OR p_seats_requested > 8 THEN
    RAISE EXCEPTION 'invalid booking request: seats must be 1-8' USING ERRCODE = '22023';
  END IF;

  SELECT *
    INTO v_trip
    FROM public.trips
   WHERE trip_id = p_trip_id
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'trip not found' USING ERRCODE = 'P0002';
  END IF;

  IF v_trip.trip_status <> 'open' THEN
    RAISE EXCEPTION 'trip is not available for booking' USING ERRCODE = 'P0001';
  END IF;

  -- Recheck the driver's identity, verification, and active vehicle at booking
  -- time. A trip that was published before a vehicle suspension cannot remain bookable.
  SELECT d.user_id
    INTO v_driver_user_id
    FROM public.drivers d
    JOIN public.users u ON u.id = d.user_id
    JOIN auth.users au ON au.id = u.auth_user_id
   WHERE d.driver_id = v_trip.driver_id
     AND d.driver_status IN ('approved', 'online', 'offline', 'busy')
     AND d.verification_level = 'level_3'
     AND d.background_check_status = 'verified'
     AND NULLIF(BTRIM(d.license_number), '') IS NOT NULL
     AND u.phone_verified_at IS NOT NULL
     AND au.email_confirmed_at IS NOT NULL
     AND EXISTS (
       SELECT 1
         FROM public.vehicles v
        WHERE v.driver_id = d.driver_id
          AND v.registration_status = 'active'
     )
   LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'driver is not verified or has no approved vehicle' USING ERRCODE = '42501';
  END IF;

  SELECT *
    INTO v_passenger
    FROM public.users
   WHERE id = p_passenger_id
     AND phone_verified_at IS NOT NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'verified phone number is required before booking' USING ERRCODE = '42501';
  END IF;

  IF p_passenger_id = v_driver_user_id THEN
    RAISE EXCEPTION 'drivers cannot book their own trips' USING ERRCODE = '42501';
  END IF;

  IF v_trip.available_seats < p_seats_requested THEN
    RAISE EXCEPTION 'not enough seats available' USING ERRCODE = 'P0001';
  END IF;

  IF v_trip.price_per_seat IS NULL OR v_trip.price_per_seat <= 0 THEN
    RAISE EXCEPTION 'trip has no valid server-side price' USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
      FROM public.bookings
     WHERE trip_id = p_trip_id
       AND passenger_id = p_passenger_id
       AND booking_status NOT IN ('cancelled', 'refunded')
  ) THEN
    RAISE EXCEPTION 'active booking already exists for this passenger on this trip'
      USING ERRCODE = '23505';
  END IF;

  -- Never trust p_total_price or p_booking_status. Both remain in the function
  -- signature only for backwards compatibility with deployed Edge callers.
  v_amount := ROUND(v_trip.price_per_seat * p_seats_requested, 2);
  v_rate_pct := COALESCE(
    v_trip.commission_rate_pct,
    (
      SELECT c.rate_pct
        FROM public.commission_config c
       WHERE c.route_key = 'default'
       ORDER BY c.effective_from DESC
       LIMIT 1
    ),
    12.00
  );

  IF v_rate_pct < 0 OR v_rate_pct > 100 THEN
    RAISE EXCEPTION 'invalid commission rate configured for trip' USING ERRCODE = '22023';
  END IF;

  v_platform_fee := ROUND(v_amount * v_rate_pct / 100.0, 3);
  v_driver_earning := v_amount - v_platform_fee;

  SELECT COALESCE(MIN(s.n), 1)
    INTO v_seat_number
    FROM generate_series(1, v_trip.available_seats + p_seats_requested) AS s(n)
   WHERE NOT EXISTS (
     SELECT 1
       FROM public.bookings b
      WHERE b.trip_id = p_trip_id
        AND b.seat_number = s.n
        AND b.booking_status NOT IN ('cancelled', 'refunded')
   )
   LIMIT 1;

  INSERT INTO public.bookings (
    trip_id,
    passenger_id,
    seat_number,
    booking_status,
    amount,
    platform_fee,
    driver_earning,
    created_at,
    updated_at
  )
  VALUES (
    p_trip_id,
    p_passenger_id,
    v_seat_number,
    'pending_driver'::booking_status_v2,
    v_amount,
    v_platform_fee,
    v_driver_earning,
    v_now,
    v_now
  )
  RETURNING booking_id INTO v_booking_id;

  UPDATE public.trips
     SET available_seats = available_seats - p_seats_requested,
         updated_at = v_now
   WHERE trip_id = p_trip_id;

  RETURN jsonb_build_object(
    'booking_id', v_booking_id,
    'trip_id', p_trip_id,
    'passenger_id', p_passenger_id,
    'seat_number', v_seat_number,
    'amount', v_amount,
    'platform_fee', v_platform_fee,
    'driver_earning', v_driver_earning,
    'commission_rate', v_rate_pct,
    'booking_status', 'pending_driver',
    'created_at', v_now
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.app_create_ride_booking(UUID, UUID, INTEGER, TEXT, TEXT, TEXT, NUMERIC)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_create_ride_booking(UUID, UUID, INTEGER, TEXT, TEXT, TEXT, NUMERIC)
  TO service_role;

-- Bookings are read by authenticated participants, but every write goes through
-- the server-side booking RPC or a trusted Edge Function.
ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
DO $booking_write_policies$
DECLARE
  existing_policy RECORD;
BEGIN
  FOR existing_policy IN
    SELECT policyname
      FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'bookings'
       AND cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.bookings', existing_policy.policyname);
  END LOOP;
END
$booking_write_policies$;

REVOKE ALL ON TABLE public.bookings FROM PUBLIC, anon, authenticated;
DO $revoke_booking_column_grants$
DECLARE
  target_column RECORD;
BEGIN
  FOR target_column IN
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'bookings'
  LOOP
    EXECUTE format('REVOKE SELECT (%I) ON TABLE public.bookings FROM PUBLIC, anon, authenticated', target_column.column_name);
    EXECUTE format('REVOKE INSERT (%I) ON TABLE public.bookings FROM PUBLIC, anon, authenticated', target_column.column_name);
    EXECUTE format('REVOKE UPDATE (%I) ON TABLE public.bookings FROM PUBLIC, anon, authenticated', target_column.column_name);
    EXECUTE format('REVOKE REFERENCES (%I) ON TABLE public.bookings FROM PUBLIC, anon, authenticated', target_column.column_name);
  END LOOP;
END
$revoke_booking_column_grants$;

GRANT SELECT ON TABLE public.bookings TO authenticated;
GRANT ALL ON TABLE public.bookings TO service_role;

-- Re-apply notification least-privilege after the broad legacy grant reset.
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.notifications FROM PUBLIC, anon, authenticated;
DO $revoke_notification_column_grants$
DECLARE
  target_column RECORD;
BEGIN
  FOR target_column IN
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'notifications'
  LOOP
    EXECUTE format('REVOKE SELECT (%I) ON TABLE public.notifications FROM PUBLIC, anon, authenticated', target_column.column_name);
    EXECUTE format('REVOKE INSERT (%I) ON TABLE public.notifications FROM PUBLIC, anon, authenticated', target_column.column_name);
    EXECUTE format('REVOKE UPDATE (%I) ON TABLE public.notifications FROM PUBLIC, anon, authenticated', target_column.column_name);
    EXECUTE format('REVOKE REFERENCES (%I) ON TABLE public.notifications FROM PUBLIC, anon, authenticated', target_column.column_name);
  END LOOP;
END
$revoke_notification_column_grants$;
GRANT SELECT ON TABLE public.notifications TO authenticated;
GRANT UPDATE (is_read, read_at) ON TABLE public.notifications TO authenticated;
GRANT ALL ON TABLE public.notifications TO service_role;

-- The legacy KV store is not a client API. If present on an older deployment,
-- make it service-role-only and remove all broad policies.
DO $kv_store_security$
DECLARE
  existing_policy RECORD;
  target_column RECORD;
BEGIN
  IF to_regclass('public.kv_store_0b1f4071') IS NOT NULL THEN
    ALTER TABLE public.kv_store_0b1f4071 ENABLE ROW LEVEL SECURITY;
    FOR existing_policy IN
      SELECT policyname
        FROM pg_policies
       WHERE schemaname = 'public'
         AND tablename = 'kv_store_0b1f4071'
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.kv_store_0b1f4071', existing_policy.policyname);
    END LOOP;
    REVOKE ALL ON TABLE public.kv_store_0b1f4071 FROM PUBLIC, anon, authenticated;
    FOR target_column IN
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'kv_store_0b1f4071'
    LOOP
      EXECUTE format('REVOKE SELECT (%I) ON TABLE public.kv_store_0b1f4071 FROM PUBLIC, anon, authenticated', target_column.column_name);
      EXECUTE format('REVOKE INSERT (%I) ON TABLE public.kv_store_0b1f4071 FROM PUBLIC, anon, authenticated', target_column.column_name);
      EXECUTE format('REVOKE UPDATE (%I) ON TABLE public.kv_store_0b1f4071 FROM PUBLIC, anon, authenticated', target_column.column_name);
      EXECUTE format('REVOKE REFERENCES (%I) ON TABLE public.kv_store_0b1f4071 FROM PUBLIC, anon, authenticated', target_column.column_name);
    END LOOP;
    GRANT ALL ON TABLE public.kv_store_0b1f4071 TO service_role;
  END IF;
END
$kv_store_security$;

COMMENT ON FUNCTION public.app_create_ride_booking(UUID, UUID, INTEGER, TEXT, TEXT, TEXT, NUMERIC) IS
  'Service-role-only atomic booking creation. Locks the trip, verifies passenger and driver eligibility plus active vehicle, derives fare and commission from server data, and always creates pending_driver bookings.';
