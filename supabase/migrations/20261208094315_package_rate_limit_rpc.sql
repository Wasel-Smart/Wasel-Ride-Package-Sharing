-- Persistent, atomic rate limits for trusted Edge Function workflows.
-- The counter table is intentionally outside exposed schemas and has no API grants.
begin;

do $$
begin
  if to_regnamespace('wasel_rate_limit_private') is not null then
    raise exception 'wasel_rate_limit_private already exists; inspect it before applying this migration';
  end if;
  if to_regprocedure('public.check_rate_limit(uuid,text,integer,integer)') is not null then
    raise exception 'public.check_rate_limit(uuid,text,integer,integer) already exists; inspect it before applying this migration';
  end if;
end
$$;

create schema wasel_rate_limit_private;
revoke all on schema wasel_rate_limit_private from public, anon, authenticated, service_role;

create table wasel_rate_limit_private.rate_limit_counters (
  user_id uuid not null,
  operation text not null,
  window_started_at timestamptz not null,
  attempts integer not null check (attempts > 0),
  primary key (user_id, operation)
);

alter table wasel_rate_limit_private.rate_limit_counters enable row level security;
revoke all on table wasel_rate_limit_private.rate_limit_counters
  from public, anon, authenticated, service_role;

create function public.check_rate_limit(
  p_user_id uuid,
  p_operation text,
  p_max_attempts integer,
  p_window_minutes integer
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, wasel_rate_limit_private
as $function$
declare
  v_attempts integer;
  v_window_started_at timestamptz := pg_catalog.clock_timestamp();
begin
  if p_user_id is null
     or p_operation is null
     or pg_catalog.length(pg_catalog.btrim(p_operation)) < 1
     or pg_catalog.length(p_operation) > 160
     or p_max_attempts is null or p_max_attempts < 1 or p_max_attempts > 1000
     or p_window_minutes is null or p_window_minutes < 1 or p_window_minutes > 1440 then
    return false;
  end if;

  insert into wasel_rate_limit_private.rate_limit_counters as counters
    (user_id, operation, window_started_at, attempts)
  values (p_user_id, pg_catalog.btrim(p_operation), v_window_started_at, 1)
  on conflict (user_id, operation) do update
    set window_started_at = case
          when counters.window_started_at <= v_window_started_at - pg_catalog.make_interval(mins => p_window_minutes)
            then v_window_started_at
          else counters.window_started_at
        end,
        attempts = case
          when counters.window_started_at <= v_window_started_at - pg_catalog.make_interval(mins => p_window_minutes)
            then 1
          when counters.attempts < p_max_attempts then counters.attempts + 1
          else p_max_attempts + 1
        end
  returning attempts into v_attempts;

  return v_attempts <= p_max_attempts;
end
$function$;

revoke all on function public.check_rate_limit(uuid, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.check_rate_limit(uuid, text, integer, integer) to service_role;

comment on function public.check_rate_limit(uuid, text, integer, integer)
  is 'Atomic database-backed rate limit for trusted service_role Edge Functions.';
comment on table wasel_rate_limit_private.rate_limit_counters
  is 'Private counters used only by public.check_rate_limit.';

commit;
