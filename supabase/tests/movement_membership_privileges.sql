-- Run after all migrations with `supabase test db`.
-- Clients may update route/streak preferences, but rewards and paid entitlements
-- must only change through trusted server-side workflows.

do $$
declare
  table_name constant text := 'public.movement_membership';
begin
  if not has_table_privilege('authenticated', table_name, 'SELECT') then
    raise exception 'authenticated must be able to read its own movement membership';
  end if;

  if has_table_privilege('authenticated', table_name, 'UPDATE') then
    raise exception 'authenticated must not have table-wide UPDATE on movement_membership';
  end if;

  if has_table_privilege('authenticated', table_name, 'INSERT') then
    raise exception 'authenticated must not have table-wide INSERT on movement_membership';
  end if;

  if has_column_privilege('authenticated', table_name, 'movement_credits', 'UPDATE')
    or has_column_privilege('authenticated', table_name, 'movement_credits', 'INSERT') then
    raise exception 'authenticated must not change movement credits';
  end if;

  if has_column_privilege('authenticated', table_name, 'plus_active', 'UPDATE')
    or has_column_privilege('authenticated', table_name, 'plus_active', 'INSERT') then
    raise exception 'authenticated must not change paid Plus status';
  end if;

  if has_column_privilege('authenticated', table_name, 'loyalty_tier', 'UPDATE')
    or has_column_privilege('authenticated', table_name, 'loyalty_tier', 'INSERT') then
    raise exception 'authenticated must not change the server-derived loyalty tier';
  end if;

  if not has_column_privilege('authenticated', table_name, 'daily_route_id', 'UPDATE')
    or not has_column_privilege('authenticated', table_name, 'last_activity_date', 'UPDATE') then
    raise exception 'authenticated route and activity preferences should remain writable';
  end if;

  if has_table_privilege('anon', table_name, 'SELECT')
    or has_table_privilege('anon', table_name, 'INSERT')
    or has_table_privilege('anon', table_name, 'UPDATE') then
    raise exception 'anon must not access movement_membership';
  end if;
end;
$$;
