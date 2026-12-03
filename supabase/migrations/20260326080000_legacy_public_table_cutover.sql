-- Live-safe cutover for legacy public tables whose primary-key and ownership
-- contracts conflict with the canonical Wasel operating model.
-- Data is preserved under legacy_* names; no legacy rows are silently dropped.

CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

DO $cutover$
BEGIN
  IF to_regclass('public.users') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'auth_user_id'
     ) THEN
    IF to_regclass('public.legacy_users_segments') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_users_segments already exists; manual review required before user cutover';
    END IF;
    ALTER TABLE public.users RENAME TO legacy_users_segments;
  END IF;

  IF to_regclass('public.trips') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'trips' AND column_name = 'trip_id'
     ) THEN
    IF to_regclass('public.legacy_catalog_trips') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_catalog_trips already exists; manual review required before trip cutover';
    END IF;
    ALTER TABLE public.trips RENAME TO legacy_catalog_trips;
  END IF;

  IF to_regclass('public.bookings') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'bookings' AND column_name = 'booking_id'
     ) THEN
    IF to_regclass('public.legacy_catalog_bookings') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_catalog_bookings already exists; manual review required before booking cutover';
    END IF;
    ALTER TABLE public.bookings RENAME TO legacy_catalog_bookings;
  END IF;

  IF to_regclass('public.vehicles') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'vehicles' AND column_name = 'vehicle_id'
     ) THEN
    IF to_regclass('public.legacy_vehicle_catalog') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_vehicle_catalog already exists; manual review required before vehicle cutover';
    END IF;
    ALTER TABLE public.vehicles RENAME TO legacy_vehicle_catalog;
  END IF;

  IF to_regclass('public.drivers') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'drivers' AND column_name = 'driver_id'
     ) THEN
    IF to_regclass('public.legacy_driver_profiles') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_driver_profiles already exists; manual review required before driver cutover';
    END IF;
    ALTER TABLE public.drivers RENAME TO legacy_driver_profiles;
  END IF;

  IF to_regclass('public.wallets') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'wallets' AND column_name = 'wallet_id'
     ) THEN
    IF to_regclass('public.legacy_wallets') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_wallets already exists; manual review required before wallet cutover';
    END IF;
    ALTER TABLE public.wallets RENAME TO legacy_wallets;
  END IF;

  IF to_regclass('public.transactions') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'transactions' AND column_name = 'transaction_id'
     ) THEN
    IF to_regclass('public.legacy_transactions') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_transactions already exists; manual review required before transaction cutover';
    END IF;
  
  IF to_regclass('public.notifications') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'related_booking_id'
     ) THEN
    IF to_regclass('public.legacy_notifications') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_notifications already exists; manual review required before notification cutover';
    END IF;

  IF to_regclass('public.ratings') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'ratings' AND column_name = 'driver_id'
     ) THEN
    IF to_regclass('public.legacy_ratings') IS NOT NULL THEN
      RAISE EXCEPTION 'public.legacy_ratings already exists; manual review required before ratings cutover';
    END IF;
    ALTER TABLE public.ratings RENAME TO legacy_ratings;
  END IF;
    ALTER TABLE public.notifications RENAME TO legacy_notifications;
  END IF;
    ALTER TABLE public.transactions RENAME TO legacy_transactions;
  END IF;
END
$cutover$;

DO $comments$
BEGIN
  IF to_regclass('public.legacy_users_segments') IS NOT NULL THEN
    COMMENT ON TABLE public.legacy_users_segments IS 'Legacy user data preserved during canonical Wasel contract cutover.';
  END IF;
  IF to_regclass('public.legacy_catalog_trips') IS NOT NULL THEN
    COMMENT ON TABLE public.legacy_catalog_trips IS 'Legacy trip data preserved during canonical Wasel contract cutover.';
  END IF;
  IF to_regclass('public.legacy_catalog_bookings') IS NOT NULL THEN
    COMMENT ON TABLE public.legacy_catalog_bookings IS 'Legacy booking data preserved during canonical Wasel contract cutover.';
  END IF;
  IF to_regclass('public.legacy_vehicle_catalog') IS NOT NULL THEN
    COMMENT ON TABLE public.legacy_vehicle_catalog IS 'Legacy vehicle data preserved during canonical Wasel contract cutover.';
  END IF;
  IF to_regclass('public.legacy_driver_profiles') IS NOT NULL THEN
    COMMENT ON TABLE public.legacy_driver_profiles IS 'Legacy driver profile data preserved during canonical Wasel contract cutover.';
  END IF;
  IF to_regclass('public.legacy_wallets') IS NOT NULL THEN
    COMMENT ON TABLE public.legacy_wallets IS 'Legacy wallet data preserved during canonical Wasel contract cutover.';
  END IF;
  IF to_regclass('public.legacy_transactions') IS NOT NULL THEN
    COMMENT ON TABLE public.legacy_transactions IS 'Legacy transaction data preserved during canonical Wasel contract cutover.';
  END IF;
  IF to_regclass('public.legacy_notifications') IS NOT NULL THEN
    COMMENT ON TABLE public.legacy_notifications IS 'Legacy notifications preserved during canonical runtime contract cutover.';
  END IF;
  IF to_regclass('public.legacy_ratings') IS NOT NULL THEN
    COMMENT ON TABLE public.legacy_ratings IS 'Legacy rating records preserved during canonical ratings contract cutover.';
  END IF;
END
$comments$;

-- Legacy tables may contain identity, trip, vehicle, and financial records.
-- Preserve them for controlled reconciliation, but deny direct client access.
DO $legacy_security$
DECLARE
  legacy_table TEXT;
  existing_policy RECORD;
BEGIN
  FOREACH legacy_table IN ARRAY ARRAY[
    'legacy_users_segments',
    'legacy_catalog_trips',
    'legacy_catalog_bookings',
    'legacy_vehicle_catalog',
    'legacy_driver_profiles',
    'legacy_wallets',
    'legacy_transactions',
    'legacy_notifications',
    'legacy_ratings'
  ]
  LOOP
    IF to_regclass(format('public.%I', legacy_table)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', legacy_table);
      FOR existing_policy IN
        SELECT p.policyname
        FROM pg_policies p
        WHERE p.schemaname = 'public' AND p.tablename = legacy_table
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', existing_policy.policyname, legacy_table);
      END LOOP;
      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', legacy_table);
      EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', legacy_table);
    END IF;
  END LOOP;
END
$legacy_security$;
