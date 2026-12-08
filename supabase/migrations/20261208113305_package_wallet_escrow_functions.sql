-- Package-only wallet movement against the live legacy wallet/transaction schema.
-- Every transfer and package-state transition is performed in one DB transaction.
begin;

do $$
begin
  if to_regclass('public.platform_fee_ledger') is not null then
    raise exception 'public.platform_fee_ledger already exists; inspect its schema before applying this migration';
  end if;
  if to_regprocedure('public.app_pay_with_wallet(uuid,numeric,text,text,text,uuid,jsonb)') is not null
     or to_regprocedure('public.app_refund_package_escrow(uuid)') is not null
     or to_regprocedure('public.app_confirm_package_delivery(uuid,uuid)') is not null then
    raise exception 'A package wallet function already exists; inspect its signature and body before applying this migration';
  end if;
end
$$;

create table public.platform_fee_ledger (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.packages(package_id) on delete restrict,
  amount numeric(12,3) not null check (amount > 0),
  commission_pct numeric(6,2) check (commission_pct >= 0 and commission_pct <= 100),
  reference_type text not null check (reference_type = 'package'),
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (package_id, reference_type)
);

alter table public.platform_fee_ledger enable row level security;
revoke all on table public.platform_fee_ledger from public, anon, authenticated, service_role;
grant select on table public.platform_fee_ledger to service_role;
comment on table public.platform_fee_ledger is
  'Package platform commissions recorded atomically with carrier wallet payout.';

create function public.app_pay_with_wallet(
  p_user_id uuid,
  p_amount numeric,
  p_transaction_type text,
  p_payment_method text,
  p_reference_type text,
  p_reference_id uuid,
  p_metadata jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_package public.packages%rowtype;
  v_profile_id uuid;
  v_balance numeric;
  v_currency text;
  v_active boolean;
  v_transaction_id uuid;
  v_idempotency_key text;
begin
  if p_user_id is null or p_reference_id is null
     or p_reference_type <> 'package_delivery'
     or p_transaction_type <> 'package_payment'
     or p_payment_method <> 'wallet_balance'
     or p_amount is null or p_amount <= 0 then
    raise exception 'Invalid package wallet payment request' using errcode = '22023';
  end if;

  select * into v_package
    from public.packages
   where package_id = p_reference_id
     and sender_id = p_user_id
   for update;
  if not found then
    raise exception 'Package not found for this sender' using errcode = 'P0002';
  end if;
  if v_package.status in ('cancelled', 'delivered', 'returned', 'disputed') then
    raise exception 'Package cannot be paid in its current state' using errcode = '55000';
  end if;
  if round(v_package.fee_amount, 3) <> round(p_amount, 3) then
    raise exception 'Payment amount does not match the package fee' using errcode = '22023';
  end if;

  v_idempotency_key := 'package-payment:' || p_reference_id::text;
  select t.id into v_transaction_id
    from public.transactions t
   where t.user_id = (select p.id from public.users u join public.profiles p on p.id = u.auth_user_id where u.id = p_user_id)
     and t.type = 'payment'
     and t.status = 'completed'
     and t.metadata ->> 'idempotency_key' = v_idempotency_key
   limit 1;
  if v_transaction_id is not null then
    update public.packages
       set escrow_status = 'escrowed', updated_at = pg_catalog.now()
     where package_id = p_reference_id;
    return v_transaction_id;
  end if;
  if v_package.escrow_status <> 'pending' then
    raise exception 'Package escrow is not payable in its current state' using errcode = '55000';
  end if;

  select p.id into v_profile_id
    from public.users u
    join public.profiles p on p.id = u.auth_user_id
   where u.id = p_user_id;
  if v_profile_id is null then
    raise exception 'Sender profile is unavailable for wallet payment' using errcode = 'P0002';
  end if;

  select w.balance, w.currency, w.is_active
    into v_balance, v_currency, v_active
    from public.wallets w
   where w.user_id = v_profile_id
   for update;
  if not found or v_active is not true then
    raise exception 'Active sender wallet not found' using errcode = 'P0002';
  end if;
  if coalesce(v_balance, 0) < p_amount then
    raise exception 'Insufficient wallet balance' using errcode = '22003';
  end if;

  update public.wallets
     set balance = coalesce(balance, 0) - p_amount,
         updated_at = pg_catalog.now()
   where user_id = v_profile_id;

  insert into public.transactions (
    user_id, type, amount, currency, payment_method, status,
    description, metadata, completed_at
  ) values (
    v_profile_id, 'payment', p_amount, coalesce(v_currency, 'JOD'), 'wallet_balance', 'completed',
    'Package delivery escrow payment',
    coalesce(p_metadata, '{}'::jsonb) || pg_catalog.jsonb_build_object(
      'idempotency_key', v_idempotency_key,
      'reference_type', 'package_delivery',
      'reference_id', p_reference_id,
      'package_id', p_reference_id
    ),
    pg_catalog.now()
  ) returning id into v_transaction_id;

  update public.packages
     set escrow_status = 'escrowed', updated_at = pg_catalog.now()
   where package_id = p_reference_id;

  return v_transaction_id;
end
$function$;

create function public.app_refund_package_escrow(p_package_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_package public.packages%rowtype;
  v_profile_id uuid;
  v_balance numeric;
  v_currency text;
  v_active boolean;
  v_transaction_id uuid;
  v_idempotency_key text := 'package-refund:' || p_package_id::text;
begin
  if p_package_id is null then
    raise exception 'Package id is required' using errcode = '22023';
  end if;
  select * into v_package from public.packages where package_id = p_package_id for update;
  if not found then
    raise exception 'Package not found' using errcode = 'P0002';
  end if;

  select t.id into v_transaction_id
    from public.transactions t
   where t.type = 'refund'
     and t.status = 'completed'
     and t.metadata ->> 'idempotency_key' = v_idempotency_key
   limit 1;
  if v_transaction_id is not null then
    update public.packages
       set status = 'cancelled', escrow_status = 'refunded', updated_at = pg_catalog.now()
     where package_id = p_package_id;
    return v_transaction_id;
  end if;
  if v_package.escrow_status <> 'escrowed' then
    return null;
  end if;

  select p.id into v_profile_id
    from public.users u
    join public.profiles p on p.id = u.auth_user_id
   where u.id = v_package.sender_id;
  if v_profile_id is null then
    raise exception 'Sender profile is unavailable for escrow refund' using errcode = 'P0002';
  end if;
  select w.balance, w.currency, w.is_active
    into v_balance, v_currency, v_active
    from public.wallets w
   where w.user_id = v_profile_id
   for update;
  if not found or v_active is not true then
    raise exception 'Active sender wallet not found for escrow refund' using errcode = 'P0002';
  end if;
  if v_package.fee_amount <= 0 then
    raise exception 'Package escrow amount is invalid' using errcode = '22023';
  end if;

  update public.wallets
     set balance = coalesce(balance, 0) + v_package.fee_amount,
         updated_at = pg_catalog.now()
   where user_id = v_profile_id;
  insert into public.transactions (
    user_id, type, amount, currency, payment_method, status,
    description, metadata, completed_at
  ) values (
    v_profile_id, 'refund', v_package.fee_amount, coalesce(v_currency, 'JOD'), 'wallet_balance', 'completed',
    'Package escrow refund',
    pg_catalog.jsonb_build_object(
      'idempotency_key', v_idempotency_key,
      'reference_type', 'package_delivery',
      'reference_id', p_package_id,
      'package_id', p_package_id
    ),
    pg_catalog.now()
  ) returning id into v_transaction_id;

  update public.packages
     set status = 'cancelled', escrow_status = 'refunded', updated_at = pg_catalog.now()
   where package_id = p_package_id;
  return v_transaction_id;
end
$function$;

create function public.app_confirm_package_delivery(p_package_id uuid, p_driver_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_package public.packages%rowtype;
  v_balance numeric;
  v_currency text;
  v_active boolean;
  v_payout numeric(12,3);
  v_platform_fee numeric(12,3);
  v_transaction_id uuid;
  v_idempotency_key text := 'package-payout:' || p_package_id::text;
begin
  if p_package_id is null or p_driver_id is null then
    raise exception 'Package and carrier ids are required' using errcode = '22023';
  end if;
  select * into v_package from public.packages where package_id = p_package_id for update;
  if not found then
    raise exception 'Package not found' using errcode = 'P0002';
  end if;
  if v_package.carrier_id is distinct from p_driver_id
     or not exists (select 1 from public.drivers d where d.id = p_driver_id) then
    raise exception 'Carrier is not assigned to this package' using errcode = '42501';
  end if;

  select t.id into v_transaction_id
    from public.transactions t
   where t.type = 'payout'
     and t.status = 'completed'
     and t.metadata ->> 'idempotency_key' = v_idempotency_key
   limit 1;
  if v_transaction_id is not null then
    update public.packages
       set status = 'delivered', delivery_verified = true,
           delivery_verified_at = coalesce(delivery_verified_at, pg_catalog.now()),
           delivered_at = coalesce(delivered_at, pg_catalog.now()),
           escrow_status = 'released', updated_at = pg_catalog.now()
     where package_id = p_package_id;
    return v_transaction_id;
  end if;

  if v_package.escrow_status <> 'escrowed'
     or not v_package.pickup_verified
     or v_package.status in ('cancelled', 'disputed', 'returned', 'delivered') then
    raise exception 'Package is not ready for escrow settlement' using errcode = '55000';
  end if;
  v_payout := coalesce(v_package.driver_earning, 0)::numeric(12,3);
  v_platform_fee := coalesce(v_package.platform_fee, 0)::numeric(12,3);
  if v_payout <= 0 or v_platform_fee < 0
     or round(v_payout + v_platform_fee, 3) <> round(v_package.fee_amount, 3) then
    raise exception 'Package commission split is invalid' using errcode = '22023';
  end if;

  select w.balance, w.currency, w.is_active
    into v_balance, v_currency, v_active
    from public.wallets w
   where w.user_id = p_driver_id
   for update;
  if not found or v_active is not true then
    raise exception 'Active carrier wallet not found for payout' using errcode = 'P0002';
  end if;
  update public.wallets
     set balance = coalesce(balance, 0) + v_payout,
         updated_at = pg_catalog.now()
   where user_id = p_driver_id;

  insert into public.transactions (
    user_id, type, amount, currency, payment_method, status,
    description, metadata, completed_at
  ) values (
    p_driver_id, 'payout', v_payout, coalesce(v_currency, 'JOD'), 'wallet_balance', 'completed',
    'Package delivery payout',
    pg_catalog.jsonb_build_object(
      'idempotency_key', v_idempotency_key,
      'reference_type', 'package_delivery',
      'reference_id', p_package_id,
      'package_id', p_package_id,
      'platform_fee', v_platform_fee,
      'full_fee', v_package.fee_amount
    ),
    pg_catalog.now()
  ) returning id into v_transaction_id;

  if v_platform_fee > 0 then
    insert into public.platform_fee_ledger (
      package_id, amount, commission_pct, reference_type, metadata
    ) values (
      p_package_id,
      v_platform_fee,
      round(v_platform_fee / v_package.fee_amount * 100, 2),
      'package',
      pg_catalog.jsonb_build_object('carrier_id', p_driver_id, 'full_fee', v_package.fee_amount, 'payout', v_payout)
    );
  end if;

  update public.packages
     set status = 'delivered', delivery_verified = true,
         delivery_verified_at = coalesce(delivery_verified_at, pg_catalog.now()),
         delivered_at = coalesce(delivered_at, pg_catalog.now()),
         escrow_status = 'released', updated_at = pg_catalog.now()
   where package_id = p_package_id;
  return v_transaction_id;
end
$function$;

revoke all on function public.app_pay_with_wallet(uuid,numeric,text,text,text,uuid,jsonb)
  from public, anon, authenticated;
revoke all on function public.app_refund_package_escrow(uuid)
  from public, anon, authenticated;
revoke all on function public.app_confirm_package_delivery(uuid,uuid)
  from public, anon, authenticated;
grant execute on function public.app_pay_with_wallet(uuid,numeric,text,text,text,uuid,jsonb) to service_role;
grant execute on function public.app_refund_package_escrow(uuid) to service_role;
grant execute on function public.app_confirm_package_delivery(uuid,uuid) to service_role;

comment on function public.app_pay_with_wallet(uuid,numeric,text,text,text,uuid,jsonb)
  is 'Idempotently debit a package sender wallet and escrow the exact server-computed package fee.';
comment on function public.app_refund_package_escrow(uuid)
  is 'Idempotently refund package escrow and cancel the package in one transaction.';
comment on function public.app_confirm_package_delivery(uuid,uuid)
  is 'Idempotently credit the carrier share, record the platform fee, and release package escrow.';

commit;
