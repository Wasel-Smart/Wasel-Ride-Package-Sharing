-- Keep the hardened app_book_trip() implementation in place during rollback:
-- its seat-range and duplicate-seat checks are safe additive guards. Removing
-- the unique index alone would weaken protection for direct booking inserts,
-- so this rollback is intentionally blocked unless an operator explicitly
-- accepts that loss of protection.
DO $$
BEGIN
  RAISE EXCEPTION 'Manual review required before removing bookings_trip_active_seat_uidx; app_book_trip() retains seat-integrity checks.';
END $$;
