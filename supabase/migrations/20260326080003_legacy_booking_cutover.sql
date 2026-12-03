-- Preserve the baseline booking table before the canonical operating model
-- creates public.bookings(booking_id). passenger_id alone is not a reliable
-- marker for the canonical contract: the legacy table already has it.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'bookings'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'booking_id'
  ) THEN
    IF EXISTS (
      SELECT 1 FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = 'legacy_catalog_bookings'
    ) THEN
      RAISE EXCEPTION 'public.legacy_catalog_bookings already exists; manual review required before booking cutover';
    END IF;

    ALTER TABLE public.bookings RENAME TO legacy_catalog_bookings;
    COMMENT ON TABLE public.legacy_catalog_bookings IS
      'Legacy booking table preserved during canonical Wasel booking contract cutover.';
  END IF;
END;
$$;
