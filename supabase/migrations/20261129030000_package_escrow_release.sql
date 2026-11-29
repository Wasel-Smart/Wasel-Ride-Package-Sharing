-- Adds escrow_released tracking columns to the packages table so the
-- package-service edge function can record when a delivery payout was sent
-- to the carrier's wallet, and can skip duplicate releases (idempotency).

begin;

alter table public.packages
  add column if not exists escrow_released     boolean not null default false,
  add column if not exists escrow_released_at  timestamptz;

-- Index so the payout monitor can quickly find packages pending release
create index if not exists idx_packages_escrow_pending
  on public.packages (carrier_id, escrow_released)
  where delivery_verified = true and escrow_released = false;

commit;