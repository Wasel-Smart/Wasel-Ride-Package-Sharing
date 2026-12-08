-- Movement Membership / Wasel Plus table
-- Stores Wasel Plus subscription, commuter passes, movement credits, streak, loyalty tier

create table if not exists public.movement_membership (
    user_id uuid not null references public.users(id) on delete cascade primary key,
    plus_active boolean not null default false,
    plus_activated_at timestamptz,
    plus_cancelled_at timestamptz,
    commuter_pass_route_id text,
    movement_credits integer not null default 0,
    streak_days integer not null default 0,
    daily_route_id text,
    loyalty_tier text not null default 'starter' check (loyalty_tier in ('starter', 'dense', 'network', 'infrastructure')),
    last_activity_date date,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

-- Enable RLS
alter table public.movement_membership
    add column if not exists plus_activated_at timestamptz,
    add column if not exists plus_cancelled_at timestamptz;

alter table public.movement_membership enable row level security;

drop policy if exists "movement_membership_owner" on public.movement_membership;
drop policy if exists "Users can read own movement membership" on public.movement_membership;
drop policy if exists "Users can update own movement membership" on public.movement_membership;
drop policy if exists "Users can insert own movement membership" on public.movement_membership;
drop policy if exists "movement_membership_select_owner" on public.movement_membership;

-- Clients may read their own row. All writes must pass through trusted server code.
create policy "movement_membership_select_owner"
    on public.movement_membership
    for select
    to authenticated
    using (
      exists (
        select 1 from public.users u
        where u.id = movement_membership.user_id
          and u.auth_user_id = auth.uid()
      )
    );

-- Index for loyalty tier queries
create index if not exists idx_movement_membership_loyalty_tier
    on public.movement_membership (loyalty_tier);

-- Trigger to auto-update updated_at
create or replace function public.handle_movement_membership_updated_at()
returns trigger language plpgsql as $$
begin
    new.updated_at = now();
    return new;
end $$;

drop trigger if exists movement_membership_updated_at on public.movement_membership;
create trigger movement_membership_updated_at
    before update on public.movement_membership
    for each row
    execute function public.handle_movement_membership_updated_at();