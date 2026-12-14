-- Reconcile legacy id/driver references with the canonical runtime model.
-- Older production tables retain id-based primary keys and profile-based foreign
-- keys, while current Edge Functions use trip_id, booking_id, drivers.driver_id,
-- and users.id. Preserve legacy columns but make the canonical keys equivalent.

BEGIN;

-- Backfill the canonical driver ID from the authenticated profile ID where
-- legacy trips still store profiles.id in trips.driver_id.
UPDATE public.trips t
   SET driver_id = d.driver_id
  FROM public.drivers d
  JOIN public.users u ON u.id = d.user_id
 WHERE t.driver_id = u.auth_user_id
   AND NOT EXISTS (
     SELECT 1 FROM public.drivers existing
      WHERE existing.driver_id = t.driver_id
   );

-- Canonical passenger_id is public.users.id, not profiles.id/auth.uid().
UPDATE public.bookings b
   SET passenger_id = u.id
  FROM public.users u
 WHERE b.passenger_id = u.auth_user_id
   AND NOT EXISTS (
     SELECT 1 FROM public.users existing
      WHERE existing.id = b.passenger_id
   );

-- The previous runtime-column repair backfilled these aliases from id. Refuse
-- to overwrite any divergent values; they need an explicit data reconciliation.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'id'
  ) AND EXISTS (
    SELECT 1 FROM public.trips
     WHERE trip_id IS NOT NULL AND trip_id IS DISTINCT FROM id
  ) THEN
    RAISE EXCEPTION 'trips.id and trips.trip_id diverge; reconcile these identifiers before applying canonical key constraints';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'id'
  ) AND EXISTS (
    SELECT 1 FROM public.bookings
     WHERE booking_id IS NOT NULL AND booking_id IS DISTINCT FROM id
  ) THEN
    RAISE EXCEPTION 'bookings.id and bookings.booking_id diverge; reconcile these identifiers before applying canonical key constraints';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.trips t
     WHERE t.driver_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.drivers d WHERE d.driver_id = t.driver_id)
  ) THEN
    RAISE EXCEPTION 'trips.driver_id contains values that do not resolve to public.drivers.driver_id';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.bookings b
     WHERE b.passenger_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.users u WHERE u.id = b.passenger_id)
  ) THEN
    RAISE EXCEPTION 'bookings.passenger_id contains values that do not resolve to public.users.id';
  END IF;
END
$$;

-- On legacy tables, make the two key columns aliases of the existing primary
-- keys. Canonical clean installs already have trip_id/booking_id as primary keys
-- and do not need these compatibility triggers.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'id'
  ) THEN
    UPDATE public.trips SET trip_id = id WHERE trip_id IS NULL;
    ALTER TABLE public.trips ALTER COLUMN trip_id DROP DEFAULT;
    ALTER TABLE public.trips ALTER COLUMN trip_id SET NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'id'
  ) THEN
    UPDATE public.bookings SET booking_id = id WHERE booking_id IS NULL;
    ALTER TABLE public.bookings ALTER COLUMN booking_id DROP DEFAULT;
    ALTER TABLE public.bookings ALTER COLUMN booking_id SET NOT NULL;
  END IF;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS trips_trip_id_runtime_key
  ON public.trips (trip_id);
CREATE UNIQUE INDEX IF NOT EXISTS bookings_booking_id_runtime_key
  ON public.bookings (booking_id);

CREATE OR REPLACE FUNCTION public.sync_trip_runtime_id_alias()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.trip_id := COALESCE(NEW.trip_id, NEW.id);
    NEW.id := NEW.trip_id;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.trip_id IS DISTINCT FROM OLD.trip_id THEN
    RAISE EXCEPTION 'trip identifiers are immutable';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_booking_runtime_id_alias()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.booking_id := COALESCE(NEW.booking_id, NEW.id);
    NEW.id := NEW.booking_id;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.booking_id IS DISTINCT FROM OLD.booking_id THEN
    RAISE EXCEPTION 'booking identifiers are immutable';
  END IF;
  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'id'
  ) THEN
    DROP TRIGGER IF EXISTS sync_trip_runtime_id_alias ON public.trips;
    CREATE TRIGGER sync_trip_runtime_id_alias
      BEFORE INSERT OR UPDATE OF id, trip_id ON public.trips
      FOR EACH ROW EXECUTE FUNCTION public.sync_trip_runtime_id_alias();
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'id'
  ) THEN
    DROP TRIGGER IF EXISTS sync_booking_runtime_id_alias ON public.bookings;
    CREATE TRIGGER sync_booking_runtime_id_alias
      BEFORE INSERT OR UPDATE OF id, booking_id ON public.bookings
      FOR EACH ROW EXECUTE FUNCTION public.sync_booking_runtime_id_alias();
  END IF;
END
$$;

-- Replace the legacy profile-based relationships with canonical foreign keys.
ALTER TABLE public.trips DROP CONSTRAINT IF EXISTS trips_driver_id_fkey;
ALTER TABLE public.trips DROP CONSTRAINT IF EXISTS trips_driver_id_runtime_fkey;
ALTER TABLE public.trips
  ADD CONSTRAINT trips_driver_id_runtime_fkey
  FOREIGN KEY (driver_id) REFERENCES public.drivers(driver_id)
  ON DELETE RESTRICT NOT VALID;
ALTER TABLE public.trips VALIDATE CONSTRAINT trips_driver_id_runtime_fkey;

ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS bookings_passenger_id_fkey;
ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS bookings_passenger_id_runtime_fkey;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_passenger_id_runtime_fkey
  FOREIGN KEY (passenger_id) REFERENCES public.users(id)
  ON DELETE CASCADE NOT VALID;
ALTER TABLE public.bookings VALIDATE CONSTRAINT bookings_passenger_id_runtime_fkey;

ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS bookings_trip_id_fkey;
ALTER TABLE public.bookings DROP CONSTRAINT IF EXISTS bookings_trip_id_runtime_fkey;
ALTER TABLE public.bookings
  ADD CONSTRAINT bookings_trip_id_runtime_fkey
  FOREIGN KEY (trip_id) REFERENCES public.trips(trip_id)
  ON DELETE CASCADE NOT VALID;
ALTER TABLE public.bookings VALIDATE CONSTRAINT bookings_trip_id_runtime_fkey;

REVOKE ALL ON FUNCTION public.sync_trip_runtime_id_alias() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_booking_runtime_id_alias() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';