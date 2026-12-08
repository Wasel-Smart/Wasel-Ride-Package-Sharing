-- Package prices and commissions are denominated in JOD. Reject any wallet or
-- transaction currency drift before the enclosing wallet operation commits.
begin;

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
  v_currency text;
  v_before numeric;
begin
  if coalesce(new.metadata ->> 'reference_type', '') <> 'package_delivery'
     or new.type not in ('payment', 'refund', 'payout') then
    return new;
  end if;

  select w.balance, w.currency
    into v_balance, v_currency
    from public.wallets w
   where w.user_id = new.user_id
   for update;
  if not found then
    raise exception 'Package wallet ledger has no matching wallet' using errcode = 'P0002';
  end if;
  if lower(btrim(coalesce(v_currency, ''))) <> 'jod'
     or lower(btrim(coalesce(new.currency, ''))) <> 'jod' then
    raise exception 'Package wallet settlement requires a JOD wallet' using errcode = '22023';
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
    new.user_id, v_delta, v_before, v_balance, 'JOD', v_ledger_type,
    coalesce(new.description, 'Package wallet movement'), new.id::text
  );
  return new;
end
$function$;

revoke all on function public.record_package_wallet_ledger() from public, anon, authenticated;

commit;
