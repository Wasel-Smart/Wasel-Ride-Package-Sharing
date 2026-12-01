-- Live-safe cutover for older public table families that conflict with the
-- canonical Wasel runtime contract introduced in the operating-model era.
--
-- This migration preserves legacy data by renaming conflicting tables before
-- the canonical tables are created by later migrations.

create extension if not exists "pgcrypto";
create extension if not exists "uuid-ossp";
do $$
begin
  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name = 'users'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'users'
      and column_name = 'auth_user_id'
  ) then
    if exists (
      select 1
      from information_schema.tables
      where table_schema = 'public'
        and table_name = 'legacy_users_segments'
    ) then
      raise exception 'public.legacy_users_segments already exists; manual review required before cutover';
    end if;

    alter table public.users rename to legacy_users_segments;
  end if;

  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name = 'trips'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'trips'
      and column_name = 'trip_id'
  ) then
    if exists (
      select 1
      from information_schema.tables
      where table_schema = 'public'
        and table_name = 'legacy_catalog_trips'
    ) then
      raise exception 'public.legacy_catalog_trips already exists; manual review required before cutover';
    end if;

    alter table public.trips rename to legacy_catalog_trips;
  end if;

  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name = 'bookings'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'bookings'
      and column_name = 'booking_id'
  ) then
    if exists (
      select 1
      from information_schema.tables
      where table_schema = 'public'
        and table_name = 'legacy_catalog_bookings'
    ) then
      raise exception 'public.legacy_catalog_bookings already exists; manual review required before cutover';
    end if;

    alter table public.bookings rename to legacy_catalog_bookings;
  end if;

  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name = 'vehicles'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'vehicles'
      and column_name = 'vehicle_id'
  ) then
    if exists (
      select 1
      from information_schema.tables
      where table_schema = 'public'
        and table_name = 'legacy_vehicle_catalog'
    ) then
      raise exception 'public.legacy_vehicle_catalog already exists; manual review required before cutover';
    end if;

    alter table public.vehicles rename to legacy_vehicle_catalog;
  end if;

DO $$
BEGIN
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'drivers'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'drivers' and column_name = 'driver_id'
  ) then
    if to_regclass('public.legacy_driver_profiles') is not null then
      raise exception 'public.legacy_driver_profiles already exists; manual review required before driver cutover';
    end if;
    alter table public.drivers rename to legacy_driver_profiles;
  end if;

  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'wallets'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'wallets' and column_name = 'wallet_id'
  ) then
    if to_regclass('public.legacy_wallets') is not null then
      raise exception 'public.legacy_wallets already exists; manual review required before wallet cutover';
    end if;
    alter table public.wallets rename to legacy_wallets;
  end if;

  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'transactions'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'transactions' and column_name = 'transaction_id'
  ) then
    if to_regclass('public.legacy_transactions') is not null then
      raise exception 'public.legacy_transactions already exists; manual review required before transaction cutover';
    end if;
    alter table public.transactions rename to legacy_transactions;
  end if;
end $$;
END $$;

do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public'
      and table_name = 'legacy_users_segments'
  ) then
    comment on table public.legacy_users_segments is
      'Legacy segmentation table preserved during canonical Wasel contract cutover.';
  end if;

  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public'
      and table_name = 'legacy_catalog_trips'
  ) then
    comment on table public.legacy_catalog_trips is
      'Legacy catalog trips table preserved during canonical Wasel contract cutover.';
  end if;

  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public'
      and table_name = 'legacy_catalog_bookings'
  ) then
    comment on table public.legacy_catalog_bookings is
      'Legacy bookings table preserved during canonical Wasel contract cutover.';
  end if;

  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public'
      and table_name = 'legacy_vehicle_catalog'
  ) then
    comment on table public.legacy_vehicle_catalog is
      'Legacy vehicle catalog preserved during canonical Wasel contract cutover.';
  end if;
  if to_regclass('public.legacy_driver_profiles') is not null then
    comment on table public.legacy_driver_profiles is
      'Legacy driver profile table preserved during canonical Wasel contract cutover.';
  end if;
  if to_regclass('public.legacy_wallets') is not null then
    comment on table public.legacy_wallets is
      'Legacy wallet table preserved during canonical Wasel contract cutover.';
  end if;
  if to_regclass('public.legacy_transactions') is not null then
    comment on table public.legacy_transactions is
      'Legacy transaction table preserved during canonical Wasel contract cutover.';
  end if;
end $$;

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
    'legacy_transactions'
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
