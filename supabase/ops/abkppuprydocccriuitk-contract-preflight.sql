-- Read-only live contract preflight for Supabase project abkppuprydocccriuitk.
-- This file contains SELECT statements only. Do not add DDL/DML here.
-- Run before and after a reviewed migration to compare catalog state.

-- 1. Migration history.
select version, name
from supabase_migrations.schema_migrations
order by version;

-- 2. Expected canonical tables and their presence.
with expected(table_name) as (
  values
    ('bookings'), ('communication_deliveries'), ('communication_preferences'),
    ('data_deletion_requests'), ('data_export_requests'), ('dead_letter_messages'),
    ('demand_alerts'), ('drivers'), ('event_outbox'), ('growth_events'),
    ('messages'), ('notifications'), ('ops_aggregates'), ('otp_sessions'),
    ('package_events'), ('packages'), ('payment_methods'), ('payments'),
    ('profile_change_history'), ('profiles'), ('ratings'), ('referrals'),
    ('ride_bookings'), ('scheduled_pickups'), ('support_ticket_events'),
    ('support_tickets'), ('transactions'), ('trip_presence'), ('trips'),
    ('user_consents'), ('user_settings'), ('users'), ('vehicles'),
    ('verification_records'), ('wallet_transactions'), ('wallets'),
    ('commission_config')
)
select e.table_name,
       to_regclass(format('public.%I', e.table_name)) is not null as exists
from expected e
order by e.table_name;

-- 3. Required runtime columns.
with expected(table_name, column_name) as (
  values
    ('users','id'), ('users','auth_user_id'), ('users','phone_number'),
    ('drivers','driver_id'), ('drivers','user_id'), ('drivers','driver_status'),
    ('trips','trip_id'), ('trips','origin_city'), ('trips','destination_city'),
    ('trips','departure_time'), ('trips','trip_status'),
    ('bookings','booking_id'), ('bookings','booking_status'),
    ('bookings','amount'), ('bookings','seat_number'),
    ('wallets','wallet_id'), ('wallets','pending_balance'),
    ('wallets','wallet_status'), ('wallets','currency_code')
)
select e.table_name, e.column_name,
       exists (
         select 1
         from information_schema.columns c
         where c.table_schema = 'public'
           and c.table_name = e.table_name
           and c.column_name = e.column_name
       ) as exists
from expected e
order by e.table_name, e.column_name;

-- 4. Public table RLS and policy coverage.
select t.tablename,
       c.relrowsecurity as rls_enabled,
       count(p.policyname)::integer as policy_count
from pg_tables t
join pg_class c on c.relname = t.tablename
join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'public'
left join pg_policies p
  on p.schemaname = t.schemaname and p.tablename = t.tablename
where t.schemaname = 'public'
group by t.tablename, c.relrowsecurity
order by t.tablename;

-- 5. Core table constraints and foreign-key dependencies.
select tc.table_name, tc.constraint_name, tc.constraint_type,
       pg_get_constraintdef(pc.oid) as definition
from information_schema.table_constraints tc
join pg_constraint pc on pc.conname = tc.constraint_name
join pg_namespace pn on pn.oid = pc.connamespace and pn.nspname = 'public'
where tc.table_schema = 'public'
  and tc.table_name in ('profiles','users','drivers','vehicles','trips','bookings','wallets')
order by tc.table_name, tc.constraint_type, tc.constraint_name;

-- 6. Application RPC presence and execution grants.
select p.proname,
       pg_get_function_identity_arguments(p.oid) as arguments,
       p.prosecdef as security_definer,
       p.proconfig as function_settings,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_can_execute,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_can_execute,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_can_execute
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'app_create_ride_booking','app_cancel_trip_booking',
    'app_create_trip','consume_rate_limit','get_country_config',
    'get_active_countries','convert_currency'
  )
order by p.proname, arguments;

-- 7. Data-volume precondition checks. Re-run immediately before any migration.
select 'auth.users' as table_name, count(*)::bigint as row_count from auth.users
union all select 'profiles', count(*) from public.profiles
union all select 'drivers', count(*) from public.drivers
union all select 'vehicles', count(*) from public.vehicles
union all select 'trips', count(*) from public.trips
union all select 'bookings', count(*) from public.bookings
union all select 'wallets', count(*) from public.wallets
union all select 'payments', count(*) from public.payments
order by table_name;
