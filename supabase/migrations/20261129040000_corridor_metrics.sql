-- corridor_metrics table
-- Stores corridor beta plan snapshots so ops can review progress
-- without reading client-side computed data.

begin;

create table if not exists public.corridor_metrics (
  route_id           text primary key,
  stage              text not null default 'narrow',
  weekly_rides       integer not null default 0,
  weekly_ride_goal   integer not null default 0,
  repeat_ride_rate   numeric(5,4) not null default 0,
  repeat_ride_goal   numeric(5,4) not null default 0,
  supply_reliability numeric(5,4) not null default 0,
  savings_percent    integer not null default 0,
  updated_at         timestamptz not null default now()
);

alter table public.corridor_metrics enable row level security;

drop policy if exists "corridor_metrics_read" on public.corridor_metrics;
create policy "corridor_metrics_read"
  on public.corridor_metrics for select
  using (true);

drop policy if exists "corridor_metrics_service_write" on public.corridor_metrics;
create policy "corridor_metrics_service_write"
  on public.corridor_metrics for all
  using (auth.role() = 'service_role')
  with check (auth.role() = 'service_role');

commit;