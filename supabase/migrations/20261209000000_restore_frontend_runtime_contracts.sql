-- Restore runtime contracts consumed by the web client and profile services.
-- This is additive and uses the canonical UUID users table in production.

begin;

alter table public.users
  add column if not exists referral_code text;

update public.users
set referral_code = 'WSL-' || upper(substr(replace(id::text, '-', ''), 1, 8))
where referral_code is null;

create unique index if not exists users_referral_code_key
  on public.users (referral_code)
  where referral_code is not null;

create table if not exists public.corridor_metrics (
  route_id text primary key,
  stage text not null default 'narrow' check (stage in ('narrow', 'prove', 'expand')),
  weekly_rides integer not null default 0 check (weekly_rides >= 0),
  weekly_ride_goal integer not null default 0 check (weekly_ride_goal >= 0),
  repeat_ride_rate numeric(5,4) not null default 0 check (repeat_ride_rate between 0 and 1),
  repeat_ride_goal numeric(5,4) not null default 0 check (repeat_ride_goal between 0 and 1),
  supply_reliability numeric(5,4) not null default 0 check (supply_reliability between 0 and 1),
  savings_percent integer not null default 0 check (savings_percent between 0 and 100),
  updated_at timestamptz not null default now()
);

alter table public.corridor_metrics enable row level security;
revoke all on public.corridor_metrics from anon, authenticated;
grant select on public.corridor_metrics to authenticated;
grant all on public.corridor_metrics to service_role;

drop policy if exists corridor_metrics_authenticated_read on public.corridor_metrics;
create policy corridor_metrics_authenticated_read
  on public.corridor_metrics for select to authenticated
  using (true);

create or replace function public.auth_owns_canonical_user(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select exists (
    select 1 from public.users u
    where u.id = p_user_id
      and (u.id = auth.uid() or u.auth_user_id = auth.uid())
  );
$$;
revoke all on function public.auth_owns_canonical_user(uuid) from public, anon;
grant execute on function public.auth_owns_canonical_user(uuid) to authenticated, service_role;

create table if not exists public.movement_membership (
  user_id uuid primary key references public.users(id) on delete cascade,
  plus_active boolean not null default false,
  plus_activated_at timestamptz,
  plus_cancelled_at timestamptz,
  commuter_pass_route_id text,
  movement_credits integer not null default 0 check (movement_credits >= 0),
  streak_days integer not null default 0 check (streak_days >= 0),
  daily_route_id text,
  loyalty_tier text not null default 'starter'
    check (loyalty_tier in ('starter', 'dense', 'network', 'infrastructure')),
  last_activity_date date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.movement_membership enable row level security;
revoke all on public.movement_membership from anon, authenticated;
grant select on public.movement_membership to authenticated;
grant insert (user_id, commuter_pass_route_id, streak_days, daily_route_id, last_activity_date)
  on public.movement_membership to authenticated;
grant update (commuter_pass_route_id, streak_days, daily_route_id, last_activity_date)
  on public.movement_membership to authenticated;
grant all on public.movement_membership to service_role;

drop policy if exists movement_membership_select_own on public.movement_membership;
create policy movement_membership_select_own
  on public.movement_membership for select to authenticated
  using (user_id = (select auth.uid()) or (select public.auth_owns_canonical_user(user_id)));

drop policy if exists movement_membership_insert_own on public.movement_membership;
create policy movement_membership_insert_own
  on public.movement_membership for insert to authenticated
  with check (user_id = (select auth.uid()) or (select public.auth_owns_canonical_user(user_id)));

drop policy if exists movement_membership_update_own on public.movement_membership;
create policy movement_membership_update_own
  on public.movement_membership for update to authenticated
  using (user_id = (select auth.uid()) or (select public.auth_owns_canonical_user(user_id)))
  with check (user_id = (select auth.uid()) or (select public.auth_owns_canonical_user(user_id)));

create index if not exists movement_membership_loyalty_tier_idx
  on public.movement_membership (loyalty_tier);

create or replace function public.handle_movement_membership_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists movement_membership_updated_at on public.movement_membership;
create trigger movement_membership_updated_at
  before update on public.movement_membership
  for each row execute function public.handle_movement_membership_updated_at();

create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.users(id) on delete cascade,
  referee_id uuid not null unique references public.users(id) on delete cascade,
  referral_code text not null,
  credits_awarded integer not null default 30 check (credits_awarded >= 0),
  referrer_reward_jod numeric(10,2) default 2.00,
  referee_reward_jod numeric(10,2) default 0.00,
  referrer_rewarded boolean not null default false,
  referee_completed_first_trip boolean not null default false,
  redeemed_at timestamptz not null default now(),
  completed_at timestamptz,
  rewarded_at timestamptz,
  created_at timestamptz not null default now(),
  constraint referrals_no_self_referral check (referrer_id <> referee_id)
);

alter table public.referrals enable row level security;
revoke all on public.referrals from anon, authenticated;
grant select on public.referrals to authenticated;
grant all on public.referrals to service_role;

drop policy if exists referrals_select_participant on public.referrals;
create policy referrals_select_participant
  on public.referrals for select to authenticated
  using (
    referrer_id = (select auth.uid())
    or referee_id = (select auth.uid())
    or (select public.auth_owns_canonical_user(referrer_id))
    or (select public.auth_owns_canonical_user(referee_id))
  );

create or replace function public.redeem_referral_code(
  p_user_id uuid,
  p_referral_code text
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  v_referee_id uuid;
  v_referrer_id uuid;
  v_code text := upper(trim(p_referral_code));
  v_credits constant integer := 30;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.' using errcode = '28000';
  end if;

  select u.id into v_referee_id
  from public.users u
  where u.id = auth.uid() or u.auth_user_id = auth.uid()
  order by (u.id = auth.uid()) desc
  limit 1;

  if v_referee_id is null or p_user_id is distinct from v_referee_id then
    raise exception 'Referral can only be redeemed by the signed-in account.' using errcode = '42501';
  end if;

  if v_code !~ '^WSL-[A-F0-9]{8}$' then
    raise exception 'Invalid referral code format.' using errcode = '22023';
  end if;

  select u.id into v_referrer_id
  from public.users u
  where u.referral_code = v_code;

  if v_referrer_id is null then
    raise exception 'Referral code was not found.' using errcode = '22023';
  end if;
  if v_referrer_id = v_referee_id then
    raise exception 'You cannot redeem your own referral code.' using errcode = '22023';
  end if;
  if exists (select 1 from public.referrals r where r.referee_id = v_referee_id) then
    raise exception 'A referral code has already been redeemed for this account.' using errcode = '23505';
  end if;

  insert into public.referrals (referrer_id, referee_id, referral_code, credits_awarded)
  values (v_referrer_id, v_referee_id, v_code, v_credits);

  insert into public.movement_membership (user_id, movement_credits)
  values (v_referrer_id, v_credits)
  on conflict (user_id) do update
    set movement_credits = public.movement_membership.movement_credits + v_credits;

  insert into public.movement_membership (user_id, movement_credits)
  values (v_referee_id, v_credits)
  on conflict (user_id) do update
    set movement_credits = public.movement_membership.movement_credits + v_credits;

  update public.movement_membership
  set loyalty_tier = case
    when movement_credits >= 900 then 'infrastructure'
    when movement_credits >= 600 then 'network'
    when movement_credits >= 300 then 'dense'
    else 'starter'
  end
  where user_id in (v_referrer_id, v_referee_id);

  return v_credits;
end;
$$;

revoke all on function public.redeem_referral_code(uuid, text) from public, anon;
grant execute on function public.redeem_referral_code(uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';

commit;
