-- The app needs wallet balance and ledger reads for the signed-in wallet UI.
-- Keep all client access read-only and row scoped to the matching auth profile.
begin;

do $$
begin
  if not exists (
    select 1 from pg_class
     where oid = 'public.wallets'::regclass
       and relrowsecurity
  ) then
    raise exception 'public.wallets must have RLS enabled before adding client read access';
  end if;
  if exists (
    select 1 from pg_policies
     where schemaname = 'public'
       and tablename = 'wallets'
       and policyname = 'wallets_owner_read'
  ) then
    raise exception 'wallets_owner_read already exists; inspect it before applying this migration';
  end if;
end
$$;

create policy wallets_owner_read
  on public.wallets
  for select
  to authenticated
  using (user_id = (select auth.uid()));

grant select (id, user_id, balance, currency, is_active, created_at, updated_at)
  on table public.wallets to authenticated;
grant select on table public.wallet_transactions to authenticated;

commit;
