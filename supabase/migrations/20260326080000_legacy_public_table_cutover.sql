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
  ) and (
    not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'trips'
        and column_name = 'trip_id'
    )
    or not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'trips'
        and column_name = 'trip_status'
    )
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
  ) and (
    not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'bookings'
        and column_name = 'booking_id'
    )
    or not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'bookings'
        and column_name = 'booking_status'
    )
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
      and table_name = 'wallets'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'wallets'
      and column_name = 'wallet_id'
  ) then
    if exists (
      select 1
      from information_schema.tables
      where table_schema = 'public'
        and table_name = 'legacy_wallets'
    ) then
      raise exception 'public.legacy_wallets already exists; manual review required before cutover';
    end if;

    alter table public.wallets rename to legacy_wallets;
  end if;

  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name = 'transactions'
  ) and not exists (
    select 1
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'transactions'
      and column_name = 'transaction_id'
  ) then
    if exists (
      select 1
      from information_schema.tables
      where table_schema = 'public'
        and table_name = 'legacy_transactions'
    ) then
      raise exception 'public.legacy_transactions already exists; manual review required before cutover';
    end if;

    alter table public.transactions rename to legacy_transactions;
  end if;

  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name = 'drivers'
  ) and (
    not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'drivers'
        and column_name = 'driver_id'
    )
    or not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'drivers'
        and column_name = 'user_id'
    )
  ) then
    if exists (
      select 1
      from information_schema.tables
      where table_schema = 'public'
        and table_name = 'legacy_drivers'
    ) then
      raise exception 'public.legacy_drivers already exists; manual review required before cutover';
    end if;

    alter table public.drivers rename to legacy_drivers;
  end if;

  if exists (
    select 1
    from information_schema.tables
    where table_schema = 'public'
      and table_name = 'vehicles'
  ) and (
    not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'vehicles'
        and column_name = 'vehicle_id'
    )
    or not exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'vehicles'
        and column_name = 'driver_id'
    )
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
end $$;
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
      and table_name = 'legacy_wallets'
  ) then
    comment on table public.legacy_wallets is
      'Legacy wallet table preserved during canonical Wasel contract cutover.';
  end if;

  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public'
      and table_name = 'legacy_transactions'
  ) then
    comment on table public.legacy_transactions is
      'Legacy transaction table preserved during canonical Wasel contract cutover.';
  end if;

  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public'
      and table_name = 'legacy_drivers'
  ) then
    comment on table public.legacy_drivers is
      'Legacy driver table preserved during canonical Wasel contract cutover.';
  end if;

  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public'
      and table_name = 'legacy_vehicle_catalog'
  ) then
    comment on table public.legacy_vehicle_catalog is
      'Legacy vehicle catalog preserved during canonical Wasel contract cutover.';
  end if;
end $$;
