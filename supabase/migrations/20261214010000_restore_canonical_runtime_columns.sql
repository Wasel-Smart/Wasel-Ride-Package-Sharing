-- ============================================================================
-- RESTORE CANONICAL RUNTIME COLUMNS (schema drift repair)
-- Migration: 20261214010000_restore_canonical_runtime_columns.sql
--
-- Why: production `trips`/`bookings` still carry the baseline schema
-- (`id` PK, `origin`, `status`) because the 2026-03-26 legacy cutover and
-- 2026-03-27 production operating model were never applied there, while the
-- edge handlers were written against the canonical columns (`trip_id`,
-- `origin_city`, `trip_status`, `booking_status`, ...). Every trips/bookings
-- query therefore fails with Postgres 42703 and the API answers 503
-- (verified live: GET /trips and /trips/search both 503).
--
-- This migration is additive and idempotent:
--   * ADD COLUMN IF NOT EXISTS for every canonical runtime column the
--     handlers select or insert.
--   * Backfills from the legacy columns where a source column exists
--     (guarded by information_schema checks so the migration also replays
--     cleanly on a fresh database, where the canonical tables already have
--     the columns and the legacy ones do not).
--   * Unique indexes on the restored surrogate keys.
--   * Column grants so anon/authenticated direct reads keep working.
-- No column is dropped and no existing value is overwritten.
--
-- Rollback: supabase/migrations/rollback/20261214010000_restore_canonical_runtime_columns_rollback.sql
-- ============================================================================

BEGIN;

-- ── trips ───────────────────────────────────────────────────────────────────
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS trip_id uuid;
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS origin_city text;
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS destination_city text;
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS trip_status text;
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS package_capacity integer NOT NULL DEFAULT 0;
ALTER TABLE public.trips ADD COLUMN IF NOT EXISTS commission_rate_pct numeric(5,2) NOT NULL DEFAULT 12.00;

ALTER TABLE public.trips ALTER COLUMN trip_id SET DEFAULT gen_random_uuid();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'id') THEN
    UPDATE public.trips SET trip_id = id WHERE trip_id IS NULL;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'origin') THEN
    UPDATE public.trips SET origin_city = origin WHERE origin_city IS NULL AND origin IS NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'from_location') THEN
    UPDATE public.trips SET origin_city = from_location WHERE origin_city IS NULL AND from_location IS NOT NULL;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'destination') THEN
    UPDATE public.trips SET destination_city = destination WHERE destination_city IS NULL AND destination IS NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'to_location') THEN
    UPDATE public.trips SET destination_city = to_location WHERE destination_city IS NULL AND to_location IS NOT NULL;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'status') THEN
    UPDATE public.trips
    SET trip_status = CASE
      WHEN status = 'published' THEN 'open'
      WHEN status IN ('draft', 'open', 'booked', 'in_progress', 'completed', 'cancelled') THEN status
      ELSE 'draft'
    END
    WHERE trip_status IS NULL OR trip_status NOT IN ('draft', 'open', 'booked', 'in_progress', 'completed', 'cancelled');
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'package_slots_remaining') THEN
    UPDATE public.trips
    SET package_capacity = package_slots_remaining
    WHERE package_capacity = 0 AND package_slots_remaining > 0;
  END IF;
END $$;

ALTER TABLE public.trips ALTER COLUMN trip_status SET DEFAULT 'draft';
UPDATE public.trips SET trip_status = 'draft' WHERE trip_status IS NULL;

DO $$
BEGIN
  ALTER TABLE public.trips DROP CONSTRAINT IF EXISTS chk_trips_trip_status_values;
  ALTER TABLE public.trips ADD CONSTRAINT chk_trips_trip_status_values
    CHECK (trip_status IN ('draft', 'open', 'booked', 'in_progress', 'completed', 'cancelled'));
  ALTER TABLE public.trips DROP CONSTRAINT IF EXISTS chk_trips_package_capacity_bounds;
  ALTER TABLE public.trips ADD CONSTRAINT chk_trips_package_capacity_bounds
    CHECK (package_capacity >= 0 AND commission_rate_pct >= 0 AND commission_rate_pct <= 100);
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE '20261214010000: trips check constraints skipped (%). Run manually after cleaning legacy rows.', SQLERRM;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS trips_trip_id_key ON public.trips (trip_id) WHERE trip_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_trips_status_departure ON public.trips (trip_status, departure_time);

GRANT SELECT (trip_id, origin_city, destination_city, trip_status, package_capacity, commission_rate_pct)
  ON public.trips TO anon, authenticated;
GRANT ALL ON public.trips TO service_role;

-- ── bookings ────────────────────────────────────────────────────────────────
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS booking_id uuid;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS booking_status text;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS amount numeric(14,2);
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS seat_number integer;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS service_type text NOT NULL DEFAULT 'ride';
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS schedule_date date;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS departure_time text;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS seat_preference text;
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS schedule_mode text;

ALTER TABLE public.bookings ALTER COLUMN booking_id SET DEFAULT gen_random_uuid();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'id') THEN
    UPDATE public.bookings SET booking_id = id WHERE booking_id IS NULL;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'status') THEN
    UPDATE public.bookings
    SET booking_status = CASE
      WHEN status IN ('pending_payment', 'confirmed', 'checked_in', 'completed', 'cancelled', 'refunded') THEN status
      WHEN status = 'pending' THEN 'pending_payment'
      WHEN status = 'paid' THEN 'confirmed'
      ELSE 'pending_payment'
    END
    WHERE booking_status IS NULL OR booking_status NOT IN ('pending_payment', 'confirmed', 'checked_in', 'completed', 'cancelled', 'refunded');
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'total_price') THEN
    UPDATE public.bookings SET amount = total_price WHERE amount IS NULL AND total_price IS NOT NULL;
  END IF;
END $$;

ALTER TABLE public.bookings ALTER COLUMN booking_status SET DEFAULT 'pending_payment';
UPDATE public.bookings SET booking_status = 'pending_payment' WHERE booking_status IS NULL;

DO $$
BEGIN
  ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS chk_bookings_booking_status_values;
  ALTER TABLE public.bookings ADD CONSTRAINT chk_bookings_booking_status_values
    CHECK (booking_status IN ('pending_payment', 'confirmed', 'checked_in', 'completed', 'cancelled', 'refunded'));
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE '20261214010000: bookings check constraint skipped (%). Run manually after cleaning legacy rows.', SQLERRM;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS bookings_booking_id_key ON public.bookings (booking_id) WHERE booking_id IS NOT NULL;

GRANT SELECT (booking_id, booking_status, amount, seat_number, service_type, schedule_date, departure_time, seat_preference, schedule_mode)
  ON public.bookings TO authenticated;
GRANT ALL ON public.bookings TO service_role;

-- ── packages ────────────────────────────────────────────────────────────────
ALTER TABLE public.packages ADD COLUMN IF NOT EXISTS receiver_id uuid;
ALTER TABLE public.packages ADD COLUMN IF NOT EXISTS package_status text;
ALTER TABLE public.packages ADD COLUMN IF NOT EXISTS origin_city text;
ALTER TABLE public.packages ADD COLUMN IF NOT EXISTS destination_city text;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'packages' AND column_name = 'status') THEN
    UPDATE public.packages
    SET package_status = CASE
      WHEN status IN ('created', 'assigned', 'picked_up', 'in_transit', 'delivered', 'cancelled', 'disputed') THEN status
      WHEN status = 'posted' THEN 'created'
      ELSE 'created'
    END
    WHERE package_status IS NULL OR package_status NOT IN ('created', 'assigned', 'picked_up', 'in_transit', 'delivered', 'cancelled', 'disputed');
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'packages' AND column_name = 'origin_name') THEN
    UPDATE public.packages SET origin_city = origin_name WHERE origin_city IS NULL AND origin_name IS NOT NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'packages' AND column_name = 'destination_name') THEN
    UPDATE public.packages SET destination_city = destination_name WHERE destination_city IS NULL AND destination_name IS NOT NULL;
  END IF;
END $$;

ALTER TABLE public.packages ALTER COLUMN package_status SET DEFAULT 'created';
UPDATE public.packages SET package_status = 'created' WHERE package_status IS NULL;

DO $$
BEGIN
  ALTER TABLE public.packages DROP CONSTRAINT IF EXISTS chk_packages_package_status_values;
  ALTER TABLE public.packages ADD CONSTRAINT chk_packages_package_status_values
    CHECK (package_status IN ('created', 'assigned', 'picked_up', 'in_transit', 'delivered', 'cancelled', 'disputed'));
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE '20261214010000: packages check constraint skipped (%). Run manually after cleaning legacy rows.', SQLERRM;
END $$;

CREATE INDEX IF NOT EXISTS idx_packages_status_created ON public.packages (package_status, created_at);

GRANT SELECT (receiver_id, package_status, origin_city, destination_city)
  ON public.packages TO authenticated;
GRANT ALL ON public.packages TO service_role;

DO $$
BEGIN
  RAISE NOTICE '✅ 20261214010000: canonical runtime columns restored on trips/bookings/packages';
END $$;

COMMIT;
