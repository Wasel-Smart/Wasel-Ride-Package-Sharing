-- Behavioral coverage for app_create_ride_booking hardening.
-- Run after migrations on a disposable/reconciled database:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/ride_booking_reservation_hardening.sql
-- The fixture and all successful reservations are rolled back at the end.

BEGIN;

DO $$
DECLARE
  v_driver_user uuid := 'd3100000-0000-4000-8000-000000000001';
  v_rider uuid := 'd3100000-0000-4000-8000-000000000002';
  v_unverified uuid := 'd3100000-0000-4000-8000-000000000003';
  v_driver_id uuid;
  v_multi_trip uuid := 'd3200000-0000-4000-8000-000000000001';
  v_fragmented_trip uuid := 'd3200000-0000-4000-8000-000000000002';
  v_draft_trip uuid := 'd3200000-0000-4000-8000-000000000003';
  v_result jsonb;
  v_pickup text;
  v_dropoff text;
  v_failed boolean;
BEGIN
  INSERT INTO public.users (id, full_name, phone_number, email, phone_verified_at)
  VALUES
    (v_driver_user, 'Booking Test Driver', '+962790000091', 'booking-driver@example.invalid', now()),
    (v_rider, 'Booking Test Rider', '+962790000092', 'booking-rider@example.invalid', now()),
    (v_unverified, 'Booking Test Unverified', '+962790000093', 'booking-unverified@example.invalid', NULL);

  INSERT INTO public.drivers (user_id, license_number)
  VALUES (v_driver_user, 'BOOKING-TEST-DRIVER-01')
  RETURNING driver_id INTO v_driver_id;

  INSERT INTO public.trips (
    trip_id, driver_id, origin_city, destination_city, departure_time,
    total_seats, available_seats, price_per_seat, trip_status
  ) VALUES
    (v_multi_trip, v_driver_id, 'Amman', 'Aqaba', now() + interval '2 days', 4, 4, 10, 'open'),
    (v_fragmented_trip, v_driver_id, 'Amman', 'Irbid', now() + interval '3 days', 4, 2, 8, 'open'),
    (v_draft_trip, v_driver_id, 'Amman', 'Salt', now() + interval '4 days', 4, 4, 5, 'draft');

  -- A multi-seat request reserves a contiguous range and persists its size.
  v_result := public.app_create_ride_booking(
    v_multi_trip, v_rider, 2, '  North station  ', '  Aqaba center  ', 'pending_driver', 0
  );
  IF (v_result->>'seat_number')::integer < 1 OR (v_result->>'seat_number')::integer > 3
     OR (v_result->>'seats_booked')::integer <> 2
     OR v_result->>'booking_status' <> 'pending_driver' THEN
    RAISE EXCEPTION 'multi-seat booking response is inconsistent: %', v_result;
  END IF;
  SELECT pickup_location, dropoff_location
    INTO v_pickup, v_dropoff
    FROM public.bookings
   WHERE booking_id = (v_result->>'booking_id')::uuid;
  IF v_pickup <> 'North station' OR v_dropoff <> 'Aqaba center' THEN
    RAISE EXCEPTION 'pickup/drop-off details were not persisted as normalized text';
  END IF;

  -- Two free seats in aggregate are insufficient if no adjacent block exists.
  INSERT INTO public.bookings (
    trip_id, passenger_id, seat_number, seats_booked, booking_status,
    amount, platform_fee, driver_earning, payment_status
  ) VALUES
    (v_fragmented_trip, v_rider, 1, 1, 'confirmed', 8, 0, 8, 'paid'),
    (v_fragmented_trip, v_unverified, 3, 1, 'confirmed', 8, 0, 8, 'paid');
  v_failed := false;
  BEGIN
    PERFORM public.app_create_ride_booking(v_fragmented_trip, v_driver_user, 2, NULL, NULL, 'pending_driver', 0);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_failed := SQLERRM = 'no contiguous seats available';
  END;
  IF NOT v_failed THEN
    RAISE EXCEPTION 'fragmented seats were incorrectly treated as a contiguous pair';
  END IF;

  v_failed := false;
  BEGIN
    PERFORM public.app_create_ride_booking(v_multi_trip, v_unverified, 1, NULL, NULL, 'pending_driver', 0);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_failed := SQLERRM = 'verified phone number required';
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'unverified rider was allowed to book'; END IF;

  v_failed := false;
  BEGIN
    PERFORM public.app_create_ride_booking(v_multi_trip, v_driver_user, 1, NULL, NULL, 'pending_driver', 0);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_failed := SQLERRM = 'drivers cannot book their own trip';
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'driver was allowed to book own trip'; END IF;

  v_failed := false;
  BEGIN
    PERFORM public.app_create_ride_booking(v_draft_trip, v_rider, 1, NULL, NULL, 'pending_driver', 0);
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    v_failed := SQLERRM = 'trip is not available for booking';
  END;
  IF NOT v_failed THEN RAISE EXCEPTION 'draft trip was bookable'; END IF;
END;
$$;

ROLLBACK;
