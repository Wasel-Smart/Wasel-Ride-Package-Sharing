-- Preserve the baseline trips table before the canonical operating model
-- creates public.trips(trip_id). The baseline table has driver_id but is still
-- keyed by id; driver_id alone is not a sufficient canonical-schema marker.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'trips'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'trips'
      AND column_name = 'trip_id'
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = 'legacy_catalog_trips'
    ) THEN
      RAISE EXCEPTION 'public.legacy_catalog_trips already exists; manual review required before trip cutover';
    END IF;

    ALTER TABLE public.trips RENAME TO legacy_catalog_trips;
    COMMENT ON TABLE public.legacy_catalog_trips IS
      'Legacy trip catalog preserved during canonical Wasel trip contract cutover.';
  END IF;
END;
$$;
