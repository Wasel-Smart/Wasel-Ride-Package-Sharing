-- movement_membership table
-- Persists Wasel Plus membership state (credits, tier, streak, pass) per user.
-- Previously this lived in localStorage only and was lost on device change/clear.

begin;

create table if not exists public.movement_membership (
  user_id               text primary key references public.users(id) on delete cascade,
  plus_active           boolean not null default false,
  commuter_pass_route_id text,
  movement_credits      integer not null default 0,
  streak_days           integer not null default 0,
  daily_route_id        text,
  loyalty_tier          text not null default 'starter',
  last_activity_date    date,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);

-- RLS: users own their own row
alter table public.movement_membership enable row level security;

drop policy if exists "movement_membership_owner" on public.movement_membership;
create policy "movement_membership_owner"
  on public.movement_membership
  using (auth.uid()::text = user_id or exists (
    select 1 from public.users u
    where u.id = user_id and u.auth_user_id = auth.uid()
  ))
  with check (auth.uid()::text = user_id or exists (
    select 1 from public.users u
    where u.id = user_id and u.auth_user_id = auth.uid()
  ));

-- Auto-update timestamp
create or replace function public.set_movement_membership_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_movement_membership_updated_at on public.movement_membership;
create trigger trg_movement_membership_updated_at
  before update on public.movement_membership
  for each row execute function public.set_movement_membership_updated_at();

commit;