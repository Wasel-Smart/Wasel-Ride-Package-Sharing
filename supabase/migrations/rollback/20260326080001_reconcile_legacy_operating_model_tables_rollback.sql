-- Run only after rolling back the canonical operating-model migration that
-- creates the replacement tables. This script refuses to overwrite live tables.
BEGIN;
DO $$
BEGIN
  IF to_regclass('public.drivers') IS NOT NULL AND to_regclass('public.legacy_drivers') IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot restore legacy_drivers while canonical public.drivers exists';
  END IF;
  IF to_regclass('public.trips') IS NOT NULL AND to_regclass('public.legacy_catalog_trips') IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot restore legacy_catalog_trips while canonical public.trips exists';
  END IF;
  IF to_regclass('public.bookings') IS NOT NULL AND to_regclass('public.legacy_catalog_bookings') IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot restore legacy_catalog_bookings while canonical public.bookings exists';
  END IF;
  IF to_regclass('public.wallets') IS NOT NULL AND to_regclass('public.legacy_wallets') IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot restore legacy_wallets while canonical public.wallets exists';
  END IF;
  IF to_regclass('public.transactions') IS NOT NULL AND to_regclass('public.legacy_transactions') IS NOT NULL THEN
    RAISE EXCEPTION 'Cannot restore legacy_transactions while canonical public.transactions exists';
  END IF;

  IF to_regclass('public.legacy_drivers') IS NOT NULL THEN
    ALTER TABLE public.legacy_drivers RENAME TO drivers;
  END IF;
  IF to_regclass('public.legacy_catalog_trips') IS NOT NULL THEN
    ALTER TABLE public.legacy_catalog_trips RENAME TO trips;
  END IF;
  IF to_regclass('public.legacy_catalog_bookings') IS NOT NULL THEN
    ALTER TABLE public.legacy_catalog_bookings RENAME TO bookings;
  END IF;
  IF to_regclass('public.legacy_wallets') IS NOT NULL THEN
    ALTER TABLE public.legacy_wallets RENAME TO wallets;
  END IF;
  IF to_regclass('public.legacy_transactions') IS NOT NULL THEN
    ALTER TABLE public.legacy_transactions RENAME TO transactions;
  END IF;
END
$$;
COMMIT;
