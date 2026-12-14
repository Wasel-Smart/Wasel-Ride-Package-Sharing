-- Create the canonical ratings contract on clean databases. If a legacy ratings
-- table already exists, preserve it unchanged rather than assuming it has the
-- canonical driver_id/rider_id columns. The production migration snapshot is
-- currently ahead of this historical local migration chain.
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
  affected_driver_ids uuid[];
  affected_driver_id uuid;
begin
  if tg_op = 'DELETE' then
    affected_driver_ids := array[old.driver_id];
  elsif tg_op = 'UPDATE' then
    affected_driver_ids := array[old.driver_id, new.driver_id];
  else
    affected_driver_ids := array[new.driver_id];
  end if;

  if to_regclass('public.profiles') is not null
    and exists (
      select 1
      from information_schema.columns
      where table_schema = 'public'
        and table_name = 'profiles'
        and column_name = 'id'
    )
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
    foreach affected_driver_id in array affected_driver_ids loop
      if affected_driver_id is null then
        continue;
      end if;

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
    end loop;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ratings' AND column_name = 'driver_id'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ratings' AND column_name = 'rider_id'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ratings' AND column_name = 'trip_id'
  ) THEN
    CREATE INDEX IF NOT EXISTS idx_ratings_driver_created
      ON public.ratings (driver_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_ratings_trip
      ON public.ratings (trip_id);
    CREATE INDEX IF NOT EXISTS idx_ratings_rider
      ON public.ratings (rider_id, created_at DESC);

    ALTER TABLE public.ratings ENABLE ROW LEVEL SECURITY;
    DROP POLICY IF EXISTS ratings_select_authenticated ON public.ratings;
    CREATE POLICY ratings_select_authenticated
      ON public.ratings FOR SELECT
      TO authenticated
      USING (true);
    DROP POLICY IF EXISTS ratings_insert_own_completed_booking ON public.ratings;
    CREATE POLICY ratings_insert_own_completed_booking
      ON public.ratings FOR INSERT
      TO authenticated
      WITH CHECK (rider_id = auth.uid());
    DROP POLICY IF EXISTS ratings_update_own_recent ON public.ratings;
    CREATE POLICY ratings_update_own_recent
      ON public.ratings FOR UPDATE
      TO authenticated
      USING (rider_id = auth.uid())
      WITH CHECK (rider_id = auth.uid());

    DROP TRIGGER IF EXISTS set_ratings_updated_at ON public.ratings;
    CREATE TRIGGER set_ratings_updated_at
      BEFORE UPDATE ON public.ratings
      FOR EACH ROW EXECUTE FUNCTION public.set_ratings_updated_at();
    DROP TRIGGER IF EXISTS update_driver_rating_summary ON public.ratings;
    CREATE TRIGGER update_driver_rating_summary
      AFTER INSERT OR UPDATE OR DELETE ON public.ratings
      FOR EACH ROW EXECUTE FUNCTION public.update_driver_rating_summary();

    REVOKE ALL ON TABLE public.ratings FROM public, anon;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ratings TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ratings TO service_role;
    GRANT EXECUTE ON FUNCTION public.set_ratings_updated_at() TO service_role;
    GRANT EXECUTE ON FUNCTION public.update_driver_rating_summary() TO service_role;
  ELSE
    RAISE NOTICE 'Legacy public.ratings schema detected; preserving its existing columns and policies';
  END IF;
END
$$;

NOTIFY pgrst, 'reload schema';
