create table if not exists public.ratings (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null,
  trip_id uuid not null,
  rider_id uuid not null,
  driver_id uuid not null,
  rating integer not null check (rating between 1 and 5),
  review text,
  tags text[] not null default '{}',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  unique (booking_id, rider_id)
);

-- The legacy baseline created ratings with rater_id/rated_id and omitted the
-- canonical rider_id/driver_id columns. CREATE TABLE IF NOT EXISTS does not
-- reconcile an existing table, so normalize it before building indexes/policies.
alter table public.ratings
  add column if not exists rider_id uuid,
  add column if not exists driver_id uuid,
  add column if not exists trip_id uuid,
  add column if not exists review text,
  add column if not exists updated_at timestamptz not null default timezone('utc', now());

-- The legacy ratings.booking_id FK follows the old bookings table when
-- that table is preserved as legacy_catalog_bookings. Repoint new reviews to
-- the canonical booking/trip/user/driver contract. NOT VALID preserves any
-- historical legacy rows while enforcing all new writes.
alter table public.ratings
  drop constraint if exists ratings_booking_id_fkey,
  drop constraint if exists ratings_trip_id_fkey,
  drop constraint if exists ratings_rider_id_fkey,
  drop constraint if exists ratings_driver_id_fkey;

alter table public.ratings
  add constraint ratings_booking_id_fkey
    foreign key (booking_id) references public.bookings(booking_id) on delete cascade not valid,
  add constraint ratings_trip_id_fkey
    foreign key (trip_id) references public.trips(trip_id) on delete cascade not valid,
  add constraint ratings_rider_id_fkey
    foreign key (rider_id) references public.users(id) on delete cascade not valid,
  add constraint ratings_driver_id_fkey
    foreign key (driver_id) references public.drivers(driver_id) on delete set null not valid;

create unique index if not exists idx_ratings_booking_rider
  on public.ratings (booking_id, rider_id)
  where rider_id is not null;

create index if not exists idx_ratings_driver_created
  on public.ratings (driver_id, created_at desc);
create index if not exists idx_ratings_trip
  on public.ratings (trip_id);
create index if not exists idx_ratings_rider
  on public.ratings (rider_id, created_at desc);
alter table public.ratings enable row level security;
drop policy if exists "Users can view ratings about them" on public.ratings;
drop policy if exists "Users can create ratings for completed bookings" on public.ratings;
drop policy if exists ratings_select_authenticated on public.ratings;
drop policy if exists ratings_insert_own_completed_booking on public.ratings;
drop policy if exists ratings_update_own_recent on public.ratings;

-- Ratings are read-only to clients. The trusted review Edge Function uses the
-- service role after validating the booking, trip, and driver relationship.
create policy ratings_select_authenticated
  on public.ratings for select
  to authenticated
  using (true);
create or replace function public.set_ratings_updated_at()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;
drop trigger if exists set_ratings_updated_at on public.ratings;
create trigger set_ratings_updated_at
  before update on public.ratings
  for each row execute function public.set_ratings_updated_at();
create or replace function public.update_driver_rating_summary()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  affected_driver_id uuid := coalesce(new.driver_id, old.driver_id);
begin
  if affected_driver_id is null then
    return coalesce(new, old);
  end if;

  if to_regclass('public.profiles') is not null
    and exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'profiles'
        and column_name = 'average_rating'
    )
    and exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'profiles'
        and column_name = 'total_ratings'
    )
  then
    execute
      'update public.profiles
         set average_rating = summary.average_rating,
             total_ratings = summary.total_ratings
        from (
          select coalesce(round(avg(rating)::numeric, 2), 0) as average_rating,
                 count(*)::integer as total_ratings
            from public.ratings
           where driver_id = $1
        ) summary
       where profiles.id = $1'
    using affected_driver_id;
  end if;

  return coalesce(new, old);
end;
$$;
drop trigger if exists update_driver_rating_summary on public.ratings;
create trigger update_driver_rating_summary
  after insert or update or delete on public.ratings
  for each row execute function public.update_driver_rating_summary();
revoke all privileges on table public.ratings from public, anon, authenticated;
grant select on table public.ratings to authenticated;
grant select, insert, update, delete on table public.ratings to service_role;
grant execute on function public.set_ratings_updated_at() to service_role;
grant execute on function public.update_driver_rating_summary() to service_role;
notify pgrst, 'reload schema';
