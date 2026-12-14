-- Normalize the legacy trips write shape to the canonical Edge Function contract.
-- Legacy production rows store departure_date + time-of-day and require the
-- legacy location/capacity columns. Current handlers write a timestamptz
-- departure_time plus origin_city/destination_city/available_seats.

DO $$
DECLARE
  departure_type text;
BEGIN
  SELECT data_type
    INTO departure_type
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'trips'
     AND column_name = 'departure_time';

  IF departure_type = 'time without time zone' THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'trips'
         AND column_name = 'departure_date'
         AND data_type = 'date'
    ) THEN
      RAISE EXCEPTION 'Cannot normalize trips.departure_time: legacy departure_date date column is missing';
    END IF;

    ALTER TABLE public.trips
      ALTER COLUMN departure_time TYPE timestamptz
      USING ((departure_date + departure_time) AT TIME ZONE 'Asia/Amman');
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.sync_trip_legacy_write_columns()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.from_location IS NULL OR btrim(NEW.from_location) = '' THEN
    NEW.from_location := NULLIF(btrim(NEW.origin_city), '');
  END IF;
  IF NEW.to_location IS NULL OR btrim(NEW.to_location) = '' THEN
    NEW.to_location := NULLIF(btrim(NEW.destination_city), '');
  END IF;

  IF NEW.origin_city IS NULL OR btrim(NEW.origin_city) = '' THEN
    NEW.origin_city := NULLIF(btrim(NEW.from_location), '');
  END IF;
  IF NEW.destination_city IS NULL OR btrim(NEW.destination_city) = '' THEN
    NEW.destination_city := NULLIF(btrim(NEW.to_location), '');
  END IF;

  IF NEW.total_seats IS NULL THEN
    NEW.total_seats := NEW.available_seats;
  END IF;

  IF NEW.from_location IS NULL OR NEW.to_location IS NULL THEN
    RAISE EXCEPTION 'Trip origin and destination are required';
  END IF;
  IF NEW.available_seats IS NULL OR NEW.total_seats IS NULL THEN
    RAISE EXCEPTION 'Trip seat capacity is required';
  END IF;
  IF NEW.total_seats < NEW.available_seats THEN
    NEW.total_seats := NEW.available_seats;
  END IF;

  -- departure_date remains NOT NULL in the legacy schema. Derive it from the
  -- canonical timestamptz in Jordan local time so new Edge Function inserts do
  -- not fail while the legacy column is retained for compatibility.
  IF NEW.departure_time IS NOT NULL THEN
    NEW.departure_date := (NEW.departure_time AT TIME ZONE 'Asia/Amman')::date;
  END IF;

  RETURN NEW;
END;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'from_location'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'to_location'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'total_seats'
  ) THEN
    DROP TRIGGER IF EXISTS sync_trip_legacy_write_columns ON public.trips;
    CREATE TRIGGER sync_trip_legacy_write_columns
      BEFORE INSERT ON public.trips
      FOR EACH ROW EXECUTE FUNCTION public.sync_trip_legacy_write_columns();
  END IF;
END
$$;

REVOKE ALL ON FUNCTION public.sync_trip_legacy_write_columns() FROM PUBLIC, anon, authenticated;
NOTIFY pgrst, 'reload schema';
