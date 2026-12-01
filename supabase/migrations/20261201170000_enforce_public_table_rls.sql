-- Final RLS hardening after all legacy and canonical table migrations.
-- Earlier migration 20261110002438 now acts as a compatibility marker because
-- several public tables are created later in the migration chain.

BEGIN;

DO $service_only$
DECLARE
  table_name TEXT;
  existing_policy RECORD;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'analytics_events',
    'api_logs',
    'audit_logs',
    'backup_logs',
    'business_accounts',
    'campaigns',
    'chat_media',
    'disputes',
    'error_logs',
    'health_checks',
    'processed_stripe_events',
    'promo_codes',
    'student_verifications',
    'system_alerts',
    'trip_analytics'
  ]
  LOOP
    IF to_regclass(format('public.%I', table_name)) IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);

      FOR existing_policy IN
        SELECT policyname
        FROM pg_policies
        WHERE schemaname = 'public' AND tablename = table_name
      LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', existing_policy.policyname, table_name);
      END LOOP;

      EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated', table_name);
      EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', table_name);
      EXECUTE format(
        'CREATE POLICY %I ON public.%I FOR ALL TO service_role USING (true) WITH CHECK (true)',
        table_name || '_service_role_only',
        table_name
      );
    END IF;
  END LOOP;
END
$service_only$;

-- Public directory data is intentionally read-only. Only active universities
-- are visible; administration remains server-mediated.
ALTER TABLE public.universities ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS universities_select_public ON public.universities;
CREATE POLICY universities_select_public
  ON public.universities
  FOR SELECT TO anon, authenticated
  USING (is_active = true);
REVOKE ALL ON TABLE public.universities FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.universities TO anon, authenticated;
GRANT ALL ON TABLE public.universities TO service_role;

-- PostGIS reference metadata is non-sensitive and required by spatial clients.
-- Permit reads only; never allow client writes.
ALTER TABLE public.spatial_ref_sys ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS spatial_ref_sys_select_public ON public.spatial_ref_sys;
CREATE POLICY spatial_ref_sys_select_public
  ON public.spatial_ref_sys
  FOR SELECT TO anon, authenticated
  USING (true);
REVOKE ALL ON TABLE public.spatial_ref_sys FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.spatial_ref_sys TO anon, authenticated;
GRANT ALL ON TABLE public.spatial_ref_sys TO service_role;

-- Fail closed only after every table-producing migration has completed.
DO $rls_final_guard$
DECLARE
  unprotected_tables TEXT;
BEGIN
  SELECT string_agg(format('%I.%I', n.nspname, c.relname), ', ' ORDER BY c.relname)
    INTO unprotected_tables
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relkind IN ('r', 'p')
     AND c.relrowsecurity = false;

  IF unprotected_tables IS NOT NULL THEN
    RAISE EXCEPTION 'Public base tables without RLS after final hardening: %', unprotected_tables;
  END IF;
END
$rls_final_guard$;

COMMIT;
