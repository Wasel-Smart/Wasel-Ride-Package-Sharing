-- Align wallet top-ups and package ledger writes with the live Supabase schema.
-- Provider callbacks remain the only path that can complete a top-up.
begin;

do $$
begin
  if to_regclass('public.wallets') is null
     or to_regclass('public.wallet_transactions') is null
     or to_regclass('public.payments') is null then
    raise exception 'Expected live wallet/payment tables are missing';
  end if;
  if to_regprocedure('public.app_finalize_wallet_top_up(uuid,text,text,jsonb,numeric,text)') is not null then
    raise exception 'Top-up finalization function already exists; inspect it before replacing';
  end if;
end
$$;

alter table public.wallet_transactions
  drop constraint if exists wallet_transactions_type_check;
alter table public.wallet_transactions
  add constraint wallet_transactions_type_check check (
    type = any (array[
      'deposit', 'withdrawal', 'trip_payment', 'trip_earning', 'refund',
      'bonus', 'subscription_payment', 'platform_fee',
      'package_payment', 'package_earning'
    ]::text[])
  ) not valid;
alter table public.wallet_transactions
  validate constraint wallet_transactions_type_check;

create or replace function public.record_package_wallet_ledger()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_delta numeric;
  v_ledger_type text;
  v_balance numeric;
  v_before numeric;
begin
  if coalesce(new.metadata ->> 'reference_type', '') <> 'package_delivery'
     or new.type not in ('payment', 'refund', 'payout') then
    return new;
  end if;

  select w.balance into v_balance
    from public.wallets w
   where w.user_id = new.user_id
   for update;
  if not found then
    raise exception 'Package wallet ledger has no matching wallet' using errcode = 'P0002';
  end if;

  if new.type = 'payment' then
    v_delta := -abs(new.amount);
    v_ledger_type := 'package_payment';
  elsif new.type = 'refund' then
    v_delta := abs(new.amount);
    v_ledger_type := 'refund';
  else
    v_delta := abs(new.amount);
    v_ledger_type := 'package_earning';
  end if;
  v_before := v_balance - v_delta;
  if v_before < 0 then
    raise exception 'Package wallet ledger balance would be negative' using errcode = '22003';
  end if;

  insert into public.wallet_transactions (
    user_id, amount, balance_before, balance_after, currency, type,
    description, external_transaction_id
  ) values (
    new.user_id, v_delta, v_before, v_balance, new.currency, v_ledger_type,
    coalesce(new.description, 'Package wallet movement'), new.id::text
  );
  return new;
end
$function$;

revoke all on function public.record_package_wallet_ledger() from public, anon, authenticated;

create trigger record_package_wallet_ledger_after_transaction
  after insert on public.transactions
  for each row execute function public.record_package_wallet_ledger();

create function public.app_finalize_wallet_top_up(
  p_transaction_id uuid,
  p_external_reference text,
  p_provider text,
  p_provider_payload jsonb,
  p_expected_amount numeric,
  p_expected_currency text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_payment public.payments%rowtype;
  v_wallet public.wallets%rowtype;
  v_amount numeric;
  v_balance_after numeric;
begin
  if p_transaction_id is null
     or p_provider not in ('stripe', 'cliq')
     or nullif(btrim(coalesce(p_external_reference, '')), '') is null then
    raise exception 'Invalid top-up finalization request' using errcode = '22023';
  end if;

  select * into v_payment
    from public.payments
   where id = p_transaction_id
   for update;
  if not found then
    return jsonb_build_object('applied', false, 'reason', 'payment_not_found');
  end if;
  if v_payment.status = 'completed' then
    return jsonb_build_object('applied', true, 'replayed', true);
  end if;
  if v_payment.status not in ('pending', 'processing') then
    return jsonb_build_object('applied', false, 'reason', 'payment_not_pending');
  end if;
  if coalesce(v_payment.metadata ->> 'top_up_flow', '') <> 'hosted_checkout' then
    return jsonb_build_object('applied', false, 'reason', 'not_a_wallet_topup');
  end if;
  if (p_provider = 'stripe' and v_payment.method::text <> 'stripe')
     or (p_provider = 'cliq' and v_payment.method::text <> 'bank_transfer') then
    return jsonb_build_object('applied', false, 'reason', 'provider_mismatch');
  end if;
  if p_expected_amount is null or p_expected_currency is null then
    return jsonb_build_object('applied', false, 'reason', 'amount_unverified');
  end if;
  if p_expected_amount <= 0
     or round(p_expected_amount, 3) <> round(v_payment.amount, 3)
     or lower(btrim(p_expected_currency)) <> 'jod'
     or lower(btrim(coalesce(v_payment.currency, ''))) <> 'jod' then
    update public.payments
       set status = 'processing',
           metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
             'provider_verification', 'amount_or_currency_mismatch',
             'provider_reference', p_external_reference,
             'provider_payload', coalesce(p_provider_payload, '{}'::jsonb)
           )
     where id = p_transaction_id;
    return jsonb_build_object('applied', false, 'reason', 'amount_mismatch');
  end if;

  select * into v_wallet
    from public.wallets
   where user_id = v_payment.user_id
   for update;
  if not found or v_wallet.is_active is not true then
    return jsonb_build_object('applied', false, 'reason', 'wallet_unavailable');
  end if;
  if lower(btrim(coalesce(v_wallet.currency, ''))) <> 'jod' then
    return jsonb_build_object('applied', false, 'reason', 'wallet_currency_mismatch');
  end if;

  v_amount := round(v_payment.amount, 3);
  v_balance_after := coalesce(v_wallet.balance, 0) + v_amount;
  update public.wallets
     set balance = v_balance_after, updated_at = pg_catalog.now()
   where id = v_wallet.id;

  insert into public.wallet_transactions (
    user_id, amount, balance_before, balance_after, currency, type,
    description, external_transaction_id
  ) values (
    v_payment.user_id, v_amount, coalesce(v_wallet.balance, 0), v_balance_after,
    'JOD', 'deposit', 'Wallet top-up', p_transaction_id::text
  );

  update public.payments
     set status = 'completed',
         completed_at = pg_catalog.now(),
         metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
           'provider', p_provider,
           'provider_reference', p_external_reference,
           'provider_payload', coalesce(p_provider_payload, '{}'::jsonb),
           'provider_verification', 'verified'
         )
   where id = p_transaction_id;

  return jsonb_build_object('applied', true, 'replayed', false);
end
$function$;

revoke all on function public.app_finalize_wallet_top_up(uuid,text,text,jsonb,numeric,text)
  from public, anon, authenticated;
grant execute on function public.app_finalize_wallet_top_up(uuid,text,text,jsonb,numeric,text)
  to service_role;
comment on function public.app_finalize_wallet_top_up(uuid,text,text,jsonb,numeric,text)
  is 'Idempotently credits a hosted wallet top-up after the signed provider callback amount and currency are verified.';

commit;
