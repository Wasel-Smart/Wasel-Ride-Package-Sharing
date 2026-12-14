-- Rollback for 20261214010000_restore_canonical_runtime_columns.sql
-- Drops only the columns/indexes/constraints that migration added.
-- Safe on databases where the canonical columns predate the migration:
-- those columns are NOT dropped if other runtime code depends on them —
-- review before executing on a canonical-schema database.

BEGIN;

DROP INDEX IF EXISTS public.idx_trips_status_departure;
DROP INDEX IF EXISTS public.trips_trip_id_key;
DROP INDEX IF EXISTS public.bookings_booking_id_key;
DROP INDEX IF EXISTS public.idx_packages_status_created;

ALTER TABLE public.trips DROP CONSTRAINT IF EXISTS chk_trips_trip_status_values;
ALTER TABLE public.trips DROP CONSTRAINT IF EXISTS chk_trips_package_capacity_bounds;
ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS chk_bookings_booking_status_values;
ALTER TABLE public.packages DROP CONSTRAINT IF EXISTS chk_packages_package_status_values;

ALTER TABLE public.trips DROP COLUMN IF EXISTS commission_rate_pct;
ALTER TABLE public.trips DROP COLUMN IF EXISTS package_capacity;
ALTER TABLE public.trips DROP COLUMN IF EXISTS trip_status;
ALTER TABLE public.trips DROP COLUMN IF EXISTS destination_city;
ALTER TABLE public.trips DROP COLUMN IF EXISTS origin_city;
ALTER TABLE public.trips DROP COLUMN IF EXISTS trip_id;

ALTER TABLE public.bookings DROP COLUMN IF EXISTS schedule_mode;
ALTER TABLE public.bookings DROP COLUMN IF EXISTS seat_preference;
ALTER TABLE public.bookings DROP COLUMN IF EXISTS departure_time;
ALTER TABLE public.bookings DROP COLUMN IF EXISTS schedule_date;
ALTER TABLE public.bookings DROP COLUMN IF EXISTS service_type;
ALTER TABLE public.bookings DROP COLUMN IF EXISTS seat_number;
ALTER TABLE public.bookings DROP COLUMN IF EXISTS amount;
ALTER TABLE public.bookings DROP COLUMN IF EXISTS booking_status;
ALTER TABLE public.bookings DROP COLUMN IF EXISTS booking_id;

ALTER TABLE public.packages DROP COLUMN IF EXISTS destination_city;
ALTER TABLE public.packages DROP COLUMN IF EXISTS origin_city;
ALTER TABLE public.packages DROP COLUMN IF EXISTS package_status;
ALTER TABLE public.packages DROP COLUMN IF EXISTS receiver_id;

COMMIT;
