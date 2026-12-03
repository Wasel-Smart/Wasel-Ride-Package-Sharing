-- Preserve the baseline ratings table before the canonical runtime migration
-- creates public.ratings(driver_id, rider_id). The baseline table is keyed by
-- rater_id/rated_id and does not contain driver_id.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'ratings'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'ratings'
      AND column_name = 'driver_id'
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = 'legacy_ratings'
    ) THEN
      RAISE EXCEPTION 'public.legacy_ratings already exists; manual review required before ratings cutover';
    END IF;

    ALTER TABLE public.ratings RENAME TO legacy_ratings;
    COMMENT ON TABLE public.legacy_ratings IS
      'Legacy ratings table preserved during canonical Wasel ratings contract cutover.';
  END IF;
END;
$$;
