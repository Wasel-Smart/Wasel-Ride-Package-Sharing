begin;

-- These tables had no anon/authenticated table grants. Enabling RLS makes that
-- deny-by-default posture resilient to future grants without adding policies.
alter table public.users enable row level security;
alter table public.wallets enable row level security;
alter table public.vehicles enable row level security;
alter table public.wallet_transactions enable row level security;

alter table public.mobility_bookings enable row level security;

drop policy if exists mobility_bookings_owner_select on public.mobility_bookings;
create policy mobility_bookings_owner_select
  on public.mobility_bookings
  for select
  to authenticated
  using (
    user_id in (
      select id
      from public.users
      where auth_user_id::text = (select auth.uid())::text
    )
  );

alter table public.event_outbox enable row level security;
drop policy if exists event_outbox_authenticated_select on public.event_outbox;
revoke all on table public.event_outbox from public, anon, authenticated;
grant select, insert, update, delete on table public.event_outbox to service_role;

commit;
