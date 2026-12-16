-- Follow-up to 20260326080000_legacy_public_table_cutover.
-- The earlier migration is already applied in production and must remain immutable.
-- This migration recognizes legacy table shapes that shared some column names with
-- the canonical model, then preserves them under legacy names before the operating
-- model migration creates canonical tables.
BEGIN;


DO $$
BEGIN
  IF to_regclass('public.drivers') IS NOT NULL AND (
    NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'drivers' AND column_name = 'driver_id'
    )
    OR NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'drivers' AND column_name = 'user_id'
    )
  ) THEN
    IF to_regclass('public.legacy_drivers') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_drivers already exists; manual review required before cutover';
    END IF;
    ALTER TABLE public.drivers RENAME TO legacy_drivers;
  END IF;

  IF to_regclass('public.trips') IS NOT NULL AND (
    NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'trip_id'
    )
    OR NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'trip_status'
    )
  ) THEN
    IF to_regclass('public.legacy_catalog_trips') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_catalog_trips already exists; manual review required before cutover';
    END IF;
    ALTER TABLE public.trips RENAME TO legacy_catalog_trips;
  END IF;

  IF to_regclass('public.bookings') IS NOT NULL AND (
    NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'booking_id'
    )
    OR NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'booking_status'
    )
  ) THEN
    IF to_regclass('public.legacy_catalog_bookings') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_catalog_bookings already exists; manual review required before cutover';
    END IF;
    ALTER TABLE public.bookings RENAME TO legacy_catalog_bookings;
  END IF;

  IF to_regclass('public.wallets') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'wallets' AND column_name = 'wallet_id'
  ) THEN
    IF to_regclass('public.legacy_wallets') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_wallets already exists; manual review required before cutover';
    END IF;
    ALTER TABLE public.wallets RENAME TO legacy_wallets;
  END IF;

  IF to_regclass('public.transactions') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'transactions' AND column_name = 'transaction_id'
  ) THEN
    IF to_regclass('public.legacy_transactions') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_transactions already exists; manual review required before cutover';
    END IF;
    ALTER TABLE public.transactions RENAME TO legacy_transactions;
  END IF;
END
$$;

DO $$
BEGIN
  IF to_regclass('public.legacy_drivers') IS NOT NULL THEN
    COMMENT ON TABLE public.legacy_drivers IS
      'Legacy driver records preserved before canonical operating-model table creation.';
  END IF;
  IF to_regclass('public.legacy_catalog_trips') IS NOT NULL THEN
    COMMENT ON TABLE public.legacy_catalog_trips IS
      'Legacy trip records preserved before canonical operating-model table creation.';
  END IF;
  IF to_regclass('public.legacy_catalog_bookings') IS NOT NULL THEN
    COMMENT ON TABLE public.legacy_catalog_bookings IS
      'Legacy booking records preserved before canonical operating-model table creation.';
  END IF;
  IF to_regclass('public.legacy_wallets') IS NOT NULL THEN
    COMMENT ON TABLE public.legacy_wallets IS
      'Legacy wallet records preserved before canonical operating-model table creation.';
  END IF;
  IF to_regclass('public.legacy_transactions') IS NOT NULL THEN
    COMMENT ON TABLE public.legacy_transactions IS
      'Legacy transaction records preserved before canonical operating-model table creation.';
  END IF;
END
$$;

COMMIT;
