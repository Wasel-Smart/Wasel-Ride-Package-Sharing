-- =============================================================================
-- Migration: Harden packages RLS & protect lifecycle/financial columns
-- Date:      2026-12-06
-- Purpose:
--   Prevent end-users (senders, receivers, or drivers) from bypassing Edge
--   Function verification and escrow checks via direct PostgREST UPDATEs on
--   public.packages. Only service_role or admins may mutate lifecycle,
--   verification, assignment, or financial columns.
-- =============================================================================

begin;

create or replace function public.packages_protect_server_columns()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_role text := coalesce(auth.role(), '');
begin
  if v_role = 'service_role' or public.is_admin() then
    return new;
  end if;

  if new.status is distinct from old.status
     or new.package_status is distinct from old.package_status
     or new.pickup_verified is distinct from old.pickup_verified
     or new.delivery_verified is distinct from old.delivery_verified
     or new.pickup_verified_at is distinct from old.pickup_verified_at
     or new.delivery_verified_at is distinct from old.delivery_verified_at
     or new.escrow_status is distinct from old.escrow_status
     or new.fee_amount is distinct from old.fee_amount
     or new.delivery_fee is distinct from old.delivery_fee
     or new.platform_fee is distinct from old.platform_fee
     or new.driver_earning is distinct from old.driver_earning
     or new.pickup_verification_code is distinct from old.pickup_verification_code
     or new.delivery_verification_code is distinct from old.delivery_verification_code
     or new.carrier_id is distinct from old.carrier_id
     or new.trip_id is distinct from old.trip_id
  then
    raise exception 'Protected package fields may only be updated by server workflows'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_packages_protect_server_columns on public.packages;
create trigger trg_packages_protect_server_columns
  before update on public.packages
  for each row
  execute function public.packages_protect_server_columns();

-- Atomic, idempotent escrow refund RPC for cancelled packages.
create or replace function public.app_refund_package_escrow(
  p_package_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_package         record;
  v_sender_wallet   uuid;
  v_refund_amount   numeric(14,3);
  v_tx_id           uuid;
begin
  select * into v_package
    from public.packages
   where package_id = p_package_id
   for update;

  if not found then
    raise exception 'Package not found' using errcode = 'P0002';
  end if;

  if v_package.escrow_status <> 'escrowed' then
    return null;
  end if;

  v_refund_amount := coalesce(v_package.fee_amount, v_package.delivery_fee, 0)::numeric(14,3);
  if v_refund_amount <= 0 then
    return null;
  end if;

  select wallet_id into v_sender_wallet
    from public.wallets
   where user_id = v_package.sender_id;

  if v_sender_wallet is null then
    raise exception 'Sender wallet not found for package %', p_package_id using errcode = 'P0002';
  end if;

  v_tx_id := public.wallet_post_transaction(
    v_sender_wallet,
    v_refund_amount,
    'refund',
    'wallet_balance',
    'credit',
    'package',
    p_package_id,
    jsonb_build_object(
      'reason', 'package_cancelled',
      'tracking_number', v_package.tracking_number
    )
  );

  update public.packages
     set escrow_status = 'refunded',
         status = 'cancelled'
   where package_id = p_package_id;

  insert into public.package_events (package_id, event_type, event_status, notes, created_by)
  values (p_package_id, 'refund', 'cancelled', 'Escrow refunded on cancellation', v_package.sender_id);

  return v_tx_id;
end;
$$;

revoke all on function public.app_refund_package_escrow(uuid)
  from public, anon, authenticated;
grant execute on function public.app_refund_package_escrow(uuid)
  to service_role;

commit;
