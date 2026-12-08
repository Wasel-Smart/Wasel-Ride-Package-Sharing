-- ============================================================================
-- FIX: unique_active_booking must only cover live bookings.
-- Migration: 20261019000001_fix_unique_active_booking_constraint.sql
--
-- A blanket UNIQUE(trip_id, passenger_id) prevents a passenger from booking
-- the same trip again after a cancellation or rejection. Keep the invariant
-- for active bookings only; terminal rows remain in the audit history.
-- ============================================================================

BEGIN;

ALTER TABLE public.bookings
  DROP CONSTRAINT IF EXISTS unique_active_booking;

DROP INDEX IF EXISTS public.unique_active_booking;

CREATE UNIQUE INDEX unique_active_booking
  ON public.bookings (trip_id, passenger_id)
  WHERE booking_status NOT IN (
    'cancelled'::booking_status_v2,
    'refunded'::booking_status_v2,
    'rejected'::booking_status_v2
  );

COMMIT;
