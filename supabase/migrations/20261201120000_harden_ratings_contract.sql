-- Canonical ratings contract. Legacy ratings are preserved separately by the
-- 20260326080000 cutover; this table is bound to canonical users/drivers/trips/bookings.

ALTER TABLE public.drivers
  ADD COLUMN IF NOT EXISTS average_rating NUMERIC(3,2) NOT NULL DEFAULT 0.00;
ALTER TABLE public.drivers
  ADD COLUMN IF NOT EXISTS total_ratings INTEGER NOT NULL DEFAULT 0;

-- Older deployments may have stored auth.users IDs in rider_id/driver_id.
-- Normalize those references to canonical public.users/public.drivers IDs.
UPDATE public.ratings r
SET rider_id = u.id
FROM public.users u
WHERE r.rider_id = u.auth_user_id
  AND r.rider_id <> u.id;

UPDATE public.ratings r
SET driver_id = d.driver_id
FROM public.drivers d
JOIN public.users u ON u.id = d.user_id
WHERE r.driver_id IN (u.id, u.auth_user_id)
  AND r.driver_id <> d.driver_id;

-- Do not attach historical ratings to unrelated canonical records. Stop for
-- explicit reconciliation if any rating cannot be mapped to the canonical
-- rider, driver, booking, and trip contracts.
DO $ratings_integrity$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.ratings r
    LEFT JOIN public.users u ON u.id = r.rider_id
    LEFT JOIN public.drivers d ON d.driver_id = r.driver_id
    LEFT JOIN public.bookings b ON b.booking_id = r.booking_id
    LEFT JOIN public.trips t ON t.trip_id = r.trip_id
    WHERE u.id IS NULL OR d.driver_id IS NULL OR b.booking_id IS NULL OR t.trip_id IS NULL
       OR b.passenger_id <> r.rider_id
       OR b.trip_id <> r.trip_id
       OR t.driver_id <> r.driver_id
  ) THEN
    RAISE EXCEPTION 'Existing ratings do not map to canonical users/drivers/bookings/trips; reconcile rating references before applying this migration';
  END IF;
END
$ratings_integrity$;

DO $ratings_fks$
DECLARE
  fk RECORD;
BEGIN
  FOR fk IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.ratings'::regclass
      AND contype = 'f'
      AND (
        position('rider_id' IN pg_get_constraintdef(oid)) > 0
        OR position('driver_id' IN pg_get_constraintdef(oid)) > 0
        OR position('booking_id' IN pg_get_constraintdef(oid)) > 0
        OR position('trip_id' IN pg_get_constraintdef(oid)) > 0
      )
  LOOP
    EXECUTE format('ALTER TABLE public.ratings DROP CONSTRAINT %I', fk.conname);
  END LOOP;

  ALTER TABLE public.ratings
    ADD CONSTRAINT ratings_rider_id_fkey
    FOREIGN KEY (rider_id) REFERENCES public.users(id) ON DELETE CASCADE NOT VALID;
  ALTER TABLE public.ratings
    ADD CONSTRAINT ratings_driver_id_fkey
    FOREIGN KEY (driver_id) REFERENCES public.drivers(driver_id) ON DELETE CASCADE NOT VALID;
  ALTER TABLE public.ratings
    ADD CONSTRAINT ratings_booking_id_fkey
    FOREIGN KEY (booking_id) REFERENCES public.bookings(booking_id) ON DELETE CASCADE NOT VALID;
  ALTER TABLE public.ratings
    ADD CONSTRAINT ratings_trip_id_fkey
    FOREIGN KEY (trip_id) REFERENCES public.trips(trip_id) ON DELETE CASCADE NOT VALID;

  ALTER TABLE public.ratings VALIDATE CONSTRAINT ratings_rider_id_fkey;
  ALTER TABLE public.ratings VALIDATE CONSTRAINT ratings_driver_id_fkey;
  ALTER TABLE public.ratings VALIDATE CONSTRAINT ratings_booking_id_fkey;
  ALTER TABLE public.ratings VALIDATE CONSTRAINT ratings_trip_id_fkey;
END
$ratings_fks$;

CREATE OR REPLACE FUNCTION public.can_rate_completed_booking(
  p_booking_id UUID,
  p_trip_id UUID,
  p_rider_id UUID,
  p_driver_id UUID
)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
  SELECT p_rider_id = public.current_user_id()
    AND EXISTS (
      SELECT 1
      FROM public.bookings b
      JOIN public.trips t ON t.trip_id = b.trip_id
      WHERE b.booking_id = p_booking_id
        AND b.trip_id = p_trip_id
        AND b.passenger_id = p_rider_id
        AND b.booking_status = 'completed'
        AND t.driver_id = p_driver_id
        AND t.trip_status = 'completed'
    );
$function$;

REVOKE ALL ON FUNCTION public.can_rate_completed_booking(UUID, UUID, UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_rate_completed_booking(UUID, UUID, UUID, UUID) TO authenticated, service_role;

DROP POLICY IF EXISTS ratings_select_authenticated ON public.ratings;
CREATE POLICY ratings_select_authenticated
  ON public.ratings FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS ratings_insert_own_completed_booking ON public.ratings;
CREATE POLICY ratings_insert_own_completed_booking
  ON public.ratings FOR INSERT TO authenticated
  WITH CHECK (public.can_rate_completed_booking(booking_id, trip_id, rider_id, driver_id));

DROP POLICY IF EXISTS ratings_update_own_recent ON public.ratings;
CREATE POLICY ratings_update_own_recent
  ON public.ratings FOR UPDATE TO authenticated
  USING (
    rider_id = public.current_user_id()
    AND created_at >= now() - interval '24 hours'
    AND public.can_rate_completed_booking(booking_id, trip_id, rider_id, driver_id)
  )
  WITH CHECK (
    rider_id = public.current_user_id()
    AND created_at >= now() - interval '24 hours'
    AND public.can_rate_completed_booking(booking_id, trip_id, rider_id, driver_id)
  );

-- Clients may read ratings, but may only submit or edit their own rating fields.
REVOKE ALL ON TABLE public.ratings FROM PUBLIC, anon, authenticated;
DO $revoke_rating_column_grants$
DECLARE
  target_column RECORD;
BEGIN
  FOR target_column IN
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ratings'
  LOOP
    EXECUTE format('REVOKE SELECT (%I) ON TABLE public.ratings FROM PUBLIC, anon, authenticated', target_column.column_name);
    EXECUTE format('REVOKE INSERT (%I) ON TABLE public.ratings FROM PUBLIC, anon, authenticated', target_column.column_name);
    EXECUTE format('REVOKE UPDATE (%I) ON TABLE public.ratings FROM PUBLIC, anon, authenticated', target_column.column_name);
    EXECUTE format('REVOKE REFERENCES (%I) ON TABLE public.ratings FROM PUBLIC, anon, authenticated', target_column.column_name);
  END LOOP;
END
$revoke_rating_column_grants$;

GRANT SELECT ON TABLE public.ratings TO authenticated;
GRANT INSERT (booking_id, trip_id, rider_id, driver_id, rating, review, tags)
  ON TABLE public.ratings TO authenticated;
GRANT UPDATE (rating, review, tags) ON TABLE public.ratings TO authenticated;
GRANT ALL ON TABLE public.ratings TO service_role;

CREATE OR REPLACE FUNCTION public.recompute_driver_rating_summary(p_driver_id UUID)
RETURNS VOID
LANGUAGE SQL
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
  UPDATE public.drivers d
  SET average_rating = COALESCE(s.average_rating, 0.00),
      total_ratings = s.total_ratings
  FROM (
    SELECT COALESCE(ROUND(AVG(r.rating)::numeric, 2), 0.00) AS average_rating,
           COUNT(*)::integer AS total_ratings
    FROM public.ratings r
    WHERE r.driver_id = p_driver_id
  ) s
  WHERE d.driver_id = p_driver_id;
$function$;

REVOKE ALL ON FUNCTION public.recompute_driver_rating_summary(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.recompute_driver_rating_summary(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.update_driver_rating_summary()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
BEGIN
  IF TG_OP = 'DELETE' OR (TG_OP = 'UPDATE' AND OLD.driver_id IS DISTINCT FROM NEW.driver_id) THEN
    PERFORM public.recompute_driver_rating_summary(OLD.driver_id);
  END IF;
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND NEW.driver_id IS DISTINCT FROM OLD.driver_id) THEN
    PERFORM public.recompute_driver_rating_summary(NEW.driver_id);
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$function$;

REVOKE ALL ON FUNCTION public.update_driver_rating_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_driver_rating_summary() TO service_role;

DROP TRIGGER IF EXISTS update_driver_rating_summary ON public.ratings;
CREATE TRIGGER update_driver_rating_summary
  AFTER INSERT OR UPDATE OR DELETE ON public.ratings
  FOR EACH ROW EXECUTE FUNCTION public.update_driver_rating_summary();

COMMENT ON TABLE public.ratings IS
  'Canonical driver ratings linked to a completed booking, trip, rider, and driver.';
