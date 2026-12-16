-- Final-state guard: public.profiles contains legacy sensitive fields and is
-- not a client API surface. Access is mediated by the authenticated Edge API.
BEGIN;

DO $$
DECLARE
  profile_column record;
  public_policy record;
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
    REVOKE ALL PRIVILEGES ON TABLE public.profiles FROM PUBLIC, anon, authenticated;

    -- Remove column-level ACLs too; table-level REVOKE does not clear grants
    -- that were issued for individual columns in older migration histories.
    FOR profile_column IN
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'profiles'
    LOOP
      EXECUTE format(
        'REVOKE SELECT (%1$I), INSERT (%1$I), UPDATE (%1$I), REFERENCES (%1$I) ON TABLE public.profiles FROM PUBLIC, anon, authenticated',
        profile_column.column_name
      );
    END LOOP;

    -- A permissive public-read policy is unsafe for this legacy table even if
    -- a future grant is accidentally added. Preserve no direct profile policy.
    FOR public_policy IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = 'profiles'
        AND policyname IN (
          'Public profiles are viewable by everyone',
          'Anyone can view public profile data',
          'Public can view basic profiles',
          'Public profiles are viewable by all',
          'Profiles visible to authenticated users (non-deleted)'
        )
    LOOP
      EXECUTE format('DROP POLICY %I ON public.profiles', public_policy.policyname);
    END LOOP;

    GRANT ALL PRIVILEGES ON TABLE public.profiles TO service_role;

    IF has_table_privilege('anon', 'public.profiles', 'SELECT')
       OR has_table_privilege('anon', 'public.profiles', 'INSERT')
       OR has_table_privilege('anon', 'public.profiles', 'UPDATE')
       OR has_table_privilege('anon', 'public.profiles', 'DELETE')
       OR has_any_column_privilege('anon', 'public.profiles', 'SELECT')
       OR has_any_column_privilege('anon', 'public.profiles', 'INSERT')
       OR has_any_column_privilege('anon', 'public.profiles', 'UPDATE')
       OR has_any_column_privilege('anon', 'public.profiles', 'REFERENCES')
       OR has_table_privilege('authenticated', 'public.profiles', 'SELECT')
       OR has_table_privilege('authenticated', 'public.profiles', 'INSERT')
       OR has_table_privilege('authenticated', 'public.profiles', 'UPDATE')
       OR has_table_privilege('authenticated', 'public.profiles', 'DELETE')
       OR has_any_column_privilege('authenticated', 'public.profiles', 'SELECT')
       OR has_any_column_privilege('authenticated', 'public.profiles', 'INSERT')
       OR has_any_column_privilege('authenticated', 'public.profiles', 'UPDATE')
       OR has_any_column_privilege('authenticated', 'public.profiles', 'REFERENCES') THEN
      RAISE EXCEPTION 'public.profiles remains directly accessible to a client role';
    END IF;
  END IF;

  IF to_regclass('public.business_accounts') IS NOT NULL AND (
    has_table_privilege('anon', 'public.business_accounts', 'SELECT')
    OR has_table_privilege('anon', 'public.business_accounts', 'INSERT')
    OR has_table_privilege('anon', 'public.business_accounts', 'UPDATE')
    OR has_table_privilege('anon', 'public.business_accounts', 'DELETE')
    OR has_table_privilege('authenticated', 'public.business_accounts', 'SELECT')
    OR has_table_privilege('authenticated', 'public.business_accounts', 'INSERT')
    OR has_table_privilege('authenticated', 'public.business_accounts', 'UPDATE')
    OR has_table_privilege('authenticated', 'public.business_accounts', 'DELETE')
  ) THEN
    RAISE EXCEPTION 'public.business_accounts remains directly accessible to a client role';
  END IF;

  IF to_regclass('public.event_outbox') IS NOT NULL AND (
    has_table_privilege('anon', 'public.event_outbox', 'SELECT')
    OR has_table_privilege('anon', 'public.event_outbox', 'INSERT')
    OR has_table_privilege('anon', 'public.event_outbox', 'UPDATE')
    OR has_table_privilege('anon', 'public.event_outbox', 'DELETE')
    OR has_table_privilege('authenticated', 'public.event_outbox', 'SELECT')
    OR has_table_privilege('authenticated', 'public.event_outbox', 'INSERT')
    OR has_table_privilege('authenticated', 'public.event_outbox', 'UPDATE')
    OR has_table_privilege('authenticated', 'public.event_outbox', 'DELETE')
  ) THEN
    RAISE EXCEPTION 'public.event_outbox remains directly accessible to a client role';
  END IF;

  IF to_regprocedure('public.outbox_record_failure(uuid,integer,text,uuid)') IS NOT NULL AND (
    has_function_privilege('anon', 'public.outbox_record_failure(uuid,integer,text,uuid)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.outbox_record_failure(uuid,integer,text,uuid)', 'EXECUTE')
    OR NOT has_function_privilege('service_role', 'public.outbox_record_failure(uuid,integer,text,uuid)', 'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'outbox_record_failure is not restricted to service_role';
  END IF;
END
$$;

COMMIT;
