-- Ensure the ratings contract is additive over the original legacy ratings table.
-- The 202602 baseline creates ratings with from_user_id/to_user_id first; later
-- CREATE TABLE IF NOT EXISTS statements do not replace that legacy shape.

create table if not exists public.ratings (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null,
  trip_id uuid,
  rider_id uuid,
  driver_id uuid,
  rating integer not null check (rating between 1 and 5),
  review text,
  tags text[] not null default '{}',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

-- Reconcile old columns without deleting or replacing historical ratings.
alter table public.ratings
  add column if not exists trip_id uuid,
  add column if not exists rider_id uuid,
  add column if not exists driver_id uuid,
  add column if not exists review text,
  add column if not exists tags text[] default '{}',
  add column if not exists updated_at timestamptz default timezone('utc', now());

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ratings' and column_name = 'from_user_id'
  ) then
    alter table public.ratings alter column from_user_id drop not null;
    execute 'update public.ratings set rider_id = from_user_id where rider_id is null';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ratings' and column_name = 'rater_id'
  ) then
    execute 'update public.ratings set rider_id = rater_id where rider_id is null';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ratings' and column_name = 'to_user_id'
  ) then
    alter table public.ratings alter column to_user_id drop not null;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ratings' and column_name = 'rated_id'
  ) then
    execute 'update public.ratings r
               set driver_id = d.driver_id
              from public.drivers d
             where r.driver_id is null
               and d.user_id = r.rated_id';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ratings' and column_name = 'to_user_id'
  ) then
    execute 'update public.ratings r
               set driver_id = d.driver_id
              from public.drivers d
             where r.driver_id is null
               and d.user_id = r.to_user_id';
  end if;

  if to_regclass('public.bookings') is not null
     and exists (
       select 1 from information_schema.columns
       where table_schema = 'public' and table_name = 'bookings' and column_name = 'booking_id'
     ) then
    update public.ratings r
       set trip_id = b.trip_id
      from public.bookings b
     where r.trip_id is null
       and b.booking_id = r.booking_id;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ratings' and column_name = 'feedback'
  ) then
    execute 'update public.ratings set review = feedback where review is null and feedback is not null';
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'ratings' and column_name = 'comment'
  ) then
    execute 'update public.ratings set review = comment where review is null and comment is not null';
  end if;
end;
$$;

update public.ratings
   set tags = '{}'::text[]
 where tags is null;
update public.ratings
   set updated_at = coalesce(created_at, timezone('utc', now()))
 where updated_at is null;

alter table public.ratings
  alter column tags set default '{}',
  alter column tags set not null,
  alter column updated_at set default timezone('utc', now()),
  alter column updated_at set not null;

-- Remove legacy FKs on the canonical contract columns (they may still point to
-- renamed legacy tables), then add NOT VALID FKs. NOT VALID preserves old rows
-- while enforcing referential integrity for all new/updated records.
do $$
declare
  fk record;
begin
  for fk in
    select c.conname
      from pg_constraint c
      join pg_attribute a
        on a.attrelid = c.conrelid
       and a.attnum = any(c.conkey)
     where c.conrelid = 'public.ratings'::regclass
       and c.contype = 'f'
       and a.attname in ('booking_id', 'trip_id', 'rider_id', 'driver_id')
  loop
    execute format('alter table public.ratings drop constraint %I', fk.conname);
  end loop;

  if to_regclass('public.bookings') is not null
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='bookings' and column_name='booking_id') then
    alter table public.ratings
      add constraint ratings_booking_id_runtime_fkey
      foreign key (booking_id) references public.bookings(booking_id) on delete cascade not valid;
  end if;

  if to_regclass('public.trips') is not null
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='trips' and column_name='trip_id') then
    alter table public.ratings
      add constraint ratings_trip_id_runtime_fkey
      foreign key (trip_id) references public.trips(trip_id) on delete cascade not valid;
  end if;

  if to_regclass('public.users') is not null
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='users' and column_name='id') then
    alter table public.ratings
      add constraint ratings_rider_id_runtime_fkey
      foreign key (rider_id) references public.users(id) on delete cascade not valid;
  end if;

  if to_regclass('public.drivers') is not null
     and exists (select 1 from information_schema.columns where table_schema='public' and table_name='drivers' and column_name='driver_id') then
    alter table public.ratings
      add constraint ratings_driver_id_runtime_fkey
      foreign key (driver_id) references public.drivers(driver_id) on delete cascade not valid;
  end if;
end;
$$;

create index if not exists idx_ratings_driver_created
  on public.ratings (driver_id, created_at desc)
  where driver_id is not null;
create index if not exists idx_ratings_trip
  on public.ratings (trip_id)
  where trip_id is not null;
create index if not exists idx_ratings_rider
  on public.ratings (rider_id, created_at desc)
  where rider_id is not null;
create unique index if not exists idx_ratings_booking_rider
  on public.ratings (booking_id, rider_id)
  where rider_id is not null;

alter table public.ratings enable row level security;
drop policy if exists ratings_select_authenticated on public.ratings;
create policy ratings_select_authenticated
  on public.ratings for select
  to authenticated
  using (true);
drop policy if exists ratings_insert_own_completed_booking on public.ratings;
create policy ratings_insert_own_completed_booking
  on public.ratings for insert
  to authenticated
  with check (rider_id = auth.uid());
drop policy if exists ratings_update_own_recent on public.ratings;
create policy ratings_update_own_recent
  on public.ratings for update
  to authenticated
  using (rider_id = auth.uid())
  with check (rider_id = auth.uid());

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
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'profiles' and column_name = 'average_rating'
    )
    and exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'profiles' and column_name = 'total_ratings'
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
       where profiles.id = (
         select user_id from public.drivers where driver_id = $1
       )'
    using affected_driver_id;
  end if;

  return coalesce(new, old);
end;
$$;

drop trigger if exists set_ratings_updated_at on public.ratings;
create trigger set_ratings_updated_at
  before update on public.ratings
  for each row execute function public.set_ratings_updated_at();
drop trigger if exists update_driver_rating_summary on public.ratings;
create trigger update_driver_rating_summary
  after insert or update or delete on public.ratings
  for each row execute function public.update_driver_rating_summary();

revoke all on table public.ratings from public, anon;
grant select, insert, update on table public.ratings to authenticated;
grant select, insert, update, delete on table public.ratings to service_role;
revoke all on function public.set_ratings_updated_at() from public, anon, authenticated;
revoke all on function public.update_driver_rating_summary() from public, anon, authenticated;
grant execute on function public.set_ratings_updated_at() to service_role;
grant execute on function public.update_driver_rating_summary() to service_role;

notify pgrst, 'reload schema';
