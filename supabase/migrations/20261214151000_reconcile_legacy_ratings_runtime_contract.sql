-- Bring the legacy ratings table forward to the canonical runtime contract.
-- The baseline creates public.ratings before the later CREATE TABLE IF NOT EXISTS
-- statement, so the canonical columns must be added explicitly.

ALTER TABLE public.ratings
  ADD COLUMN IF NOT EXISTS trip_id uuid,
  ADD COLUMN IF NOT EXISTS rider_id uuid,
  ADD COLUMN IF NOT EXISTS driver_id uuid,
  ADD COLUMN IF NOT EXISTS review text,
  ADD COLUMN IF NOT EXISTS tags text[] DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT timezone('utc', now());

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ratings' AND column_name = 'from_user_id'
  ) THEN
    ALTER TABLE public.ratings ALTER COLUMN from_user_id DROP NOT NULL;
    UPDATE public.ratings r
       SET rider_id = u.id
      FROM public.users u
     WHERE r.rider_id IS NULL
       AND u.auth_user_id = r.from_user_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ratings' AND column_name = 'rater_id'
  ) THEN
    UPDATE public.ratings r
       SET rider_id = u.id
      FROM public.users u
     WHERE r.rider_id IS NULL
       AND u.auth_user_id = r.rater_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ratings' AND column_name = 'to_user_id'
  ) THEN
    ALTER TABLE public.ratings ALTER COLUMN to_user_id DROP NOT NULL;
    UPDATE public.ratings r
       SET driver_id = d.driver_id
      FROM public.drivers d
      JOIN public.users u ON u.id = d.user_id
     WHERE r.driver_id IS NULL
       AND u.auth_user_id = r.to_user_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ratings' AND column_name = 'rated_id'
  ) THEN
    UPDATE public.ratings r
       SET driver_id = d.driver_id
      FROM public.drivers d
      JOIN public.users u ON u.id = d.user_id
     WHERE r.driver_id IS NULL
       AND u.auth_user_id = r.rated_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'booking_id'
  ) THEN
    UPDATE public.ratings r
       SET trip_id = b.trip_id
      FROM public.bookings b
     WHERE r.trip_id IS NULL
       AND b.booking_id = r.booking_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'id'
  ) THEN
    UPDATE public.ratings r
       SET trip_id = b.trip_id
      FROM public.bookings b
     WHERE r.trip_id IS NULL
       AND b.id = r.booking_id;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ratings' AND column_name = 'feedback'
  ) THEN
    UPDATE public.ratings
       SET review = feedback
     WHERE review IS NULL AND feedback IS NOT NULL;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ratings' AND column_name = 'comment'
  ) THEN
    UPDATE public.ratings
       SET review = comment
     WHERE review IS NULL AND comment IS NOT NULL;
  END IF;
END
$$;

UPDATE public.ratings
   SET tags = '{}'::text[]
 WHERE tags IS NULL;
UPDATE public.ratings
   SET created_at = timezone('utc', now())
 WHERE created_at IS NULL;
UPDATE public.ratings
   SET updated_at = coalesce(created_at, timezone('utc', now()))
 WHERE updated_at IS NULL;

ALTER TABLE public.ratings
  ALTER COLUMN tags SET DEFAULT '{}',
  ALTER COLUMN tags SET NOT NULL,
  ALTER COLUMN created_at SET DEFAULT timezone('utc', now()),
  ALTER COLUMN created_at SET NOT NULL,
  ALTER COLUMN updated_at SET DEFAULT timezone('utc', now()),
  ALTER COLUMN updated_at SET NOT NULL;

-- The restored legacy runtime identifiers are backed by partial unique indexes.
-- Foreign keys require non-partial unique keys, so provide equivalent unique
-- indexes that also permit multiple NULL values during the additive cutover.
CREATE UNIQUE INDEX IF NOT EXISTS bookings_booking_id_runtime_key
  ON public.bookings (booking_id);
CREATE UNIQUE INDEX IF NOT EXISTS trips_trip_id_runtime_key
  ON public.trips (trip_id);

-- Legacy booking foreign keys may point at the renamed legacy booking table.
-- Remove foreign keys on canonical identity columns and re-add NOT VALID
-- references to the current operating-model tables. Existing historical rows
-- remain preserved; all new or changed rows are checked.
DO $$
DECLARE
  fk record;
BEGIN
  FOR fk IN
    SELECT DISTINCT c.conname
      FROM pg_constraint c
      JOIN pg_attribute a
        ON a.attrelid = c.conrelid
       AND a.attnum = ANY (c.conkey)
     WHERE c.conrelid = 'public.ratings'::regclass
       AND c.contype = 'f'
       AND a.attname IN ('booking_id', 'trip_id', 'rider_id', 'driver_id')
  LOOP
    EXECUTE format('ALTER TABLE public.ratings DROP CONSTRAINT %I', fk.conname);
  END LOOP;

  ALTER TABLE public.ratings
    ADD CONSTRAINT ratings_booking_id_runtime_fkey
    FOREIGN KEY (booking_id) REFERENCES public.bookings(booking_id)
    ON DELETE CASCADE NOT VALID;

  ALTER TABLE public.ratings
    ADD CONSTRAINT ratings_trip_id_runtime_fkey
    FOREIGN KEY (trip_id) REFERENCES public.trips(trip_id)
    ON DELETE CASCADE NOT VALID;

  ALTER TABLE public.ratings
    ADD CONSTRAINT ratings_rider_id_runtime_fkey
    FOREIGN KEY (rider_id) REFERENCES public.users(id)
    ON DELETE CASCADE NOT VALID;

  ALTER TABLE public.ratings
    ADD CONSTRAINT ratings_driver_id_runtime_fkey
    FOREIGN KEY (driver_id) REFERENCES public.drivers(driver_id)
    ON DELETE CASCADE NOT VALID;
END
$$;

CREATE INDEX IF NOT EXISTS idx_ratings_driver_created
  ON public.ratings (driver_id, created_at DESC)
  WHERE driver_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ratings_trip
  ON public.ratings (trip_id)
  WHERE trip_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ratings_rider
  ON public.ratings (rider_id, created_at DESC)
  WHERE rider_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM pg_index i
     WHERE i.indrelid = 'public.ratings'::regclass
       AND i.indisunique
       AND (
         SELECT array_agg(a.attname ORDER BY a.attname)
           FROM unnest(i.indkey) WITH ORDINALITY k(attnum, ord)
           JOIN pg_attribute a
             ON a.attrelid = i.indrelid
            AND a.attnum = k.attnum
          WHERE k.ord <= i.indnkeyatts
       ) = ARRAY['booking_id', 'rider_id']::name[]
  ) THEN
    CREATE UNIQUE INDEX idx_ratings_booking_rider_runtime
      ON public.ratings (booking_id, rider_id)
      WHERE rider_id IS NOT NULL;
  END IF;
END
$$;

-- The old trigger references reviewee_id, which is not part of either the
-- legacy or canonical ratings contract. Replace it with a driver-aware summary.
DROP TRIGGER IF EXISTS trigger_update_profile_rating ON public.ratings;
DROP TRIGGER IF EXISTS update_driver_rating_summary ON public.ratings;

CREATE OR REPLACE FUNCTION public.set_ratings_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.updated_at = timezone('utc', now());
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.update_driver_rating_summary()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  affected_driver_id uuid;
  affected_auth_user_id uuid;
  average_value numeric(3,2);
  ratings_count integer;
  assignments text[];
  driver_ids uuid[];
BEGIN
  driver_ids := ARRAY(
    SELECT DISTINCT candidate
      FROM unnest(ARRAY[
        CASE WHEN TG_OP <> 'INSERT' THEN OLD.driver_id END,
        CASE WHEN TG_OP <> 'DELETE' THEN NEW.driver_id END
      ]) AS ids(candidate)
     WHERE candidate IS NOT NULL
  );

  FOREACH affected_driver_id IN ARRAY driver_ids LOOP
    SELECT u.auth_user_id
      INTO affected_auth_user_id
      FROM public.drivers d
      JOIN public.users u ON u.id = d.user_id
     WHERE d.driver_id = affected_driver_id;

    SELECT coalesce(round(avg(r.rating)::numeric, 2), 0)::numeric(3,2),
           count(*)::integer
      INTO average_value, ratings_count
      FROM public.ratings r
     WHERE r.driver_id = affected_driver_id;

    assignments := ARRAY[]::text[];
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'average_rating'
    ) THEN
      assignments := array_append(assignments, format('average_rating = %L', average_value));
    END IF;
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'total_ratings'
    ) THEN
      assignments := array_append(assignments, format('total_ratings = %L', ratings_count));
    END IF;
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'rating_as_driver'
    ) THEN
      assignments := array_append(assignments, format('rating_as_driver = %L', average_value));
    END IF;
    IF EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'total_ratings_received'
    ) THEN
      assignments := array_append(assignments, format('total_ratings_received = %L', ratings_count));
    END IF;

    IF affected_auth_user_id IS NOT NULL AND cardinality(assignments) > 0 THEN
      EXECUTE format(
        'UPDATE public.profiles SET %s WHERE id = $1',
        array_to_string(assignments, ', ')
      ) USING affected_auth_user_id;
    END IF;
  END LOOP;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS set_ratings_updated_at ON public.ratings;
CREATE TRIGGER set_ratings_updated_at
  BEFORE UPDATE ON public.ratings
  FOR EACH ROW EXECUTE FUNCTION public.set_ratings_updated_at();
CREATE TRIGGER update_driver_rating_summary
  AFTER INSERT OR UPDATE OR DELETE ON public.ratings
  FOR EACH ROW EXECUTE FUNCTION public.update_driver_rating_summary();

ALTER TABLE public.ratings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ratings_select_authenticated ON public.ratings;
CREATE POLICY ratings_select_authenticated
  ON public.ratings
  FOR SELECT
  TO authenticated
  USING (true);

-- The mobile app only reads driver_id and rating for score aggregation.
-- Review text and user identifiers remain available to the trusted Edge Function
-- using service_role; authenticated clients receive only the two required columns.
REVOKE ALL ON TABLE public.ratings FROM PUBLIC, anon, authenticated;
GRANT SELECT (driver_id, rating) ON TABLE public.ratings TO authenticated;
GRANT ALL ON TABLE public.ratings TO service_role;

REVOKE ALL ON FUNCTION public.set_ratings_updated_at() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.update_driver_rating_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_ratings_updated_at() TO service_role;
GRANT EXECUTE ON FUNCTION public.update_driver_rating_summary() TO service_role;

NOTIFY pgrst, 'reload schema';
