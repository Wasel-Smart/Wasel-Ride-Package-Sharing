-- Preserve the baseline drivers table before the canonical operating model
-- creates public.drivers(driver_id). The old table is keyed by id and is still
-- referenced by legacy vehicles; renaming preserves those foreign keys/data.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.tables
    WHERE table_schema = 'public'
      AND table_name = 'drivers'
  ) AND NOT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'drivers'
      AND column_name = 'driver_id'
  ) THEN
    IF EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public'
        AND table_name = 'legacy_driver_profiles'
    ) THEN
      RAISE EXCEPTION 'public.legacy_driver_profiles already exists; manual review required before driver cutover';
    END IF;

    ALTER TABLE public.drivers RENAME TO legacy_driver_profiles;
    COMMENT ON TABLE public.legacy_driver_profiles IS
      'Legacy driver profile table preserved during canonical Wasel driver contract cutover.';
  END IF;
END;
$$;
