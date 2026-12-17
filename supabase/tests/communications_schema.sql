DO $$
DECLARE
  v_preferences_rls boolean;
  v_deliveries_rls boolean;
  v_full_unique boolean;
BEGIN
  IF to_regclass('public.communication_preferences') IS NULL THEN
    RAISE EXCEPTION 'communication_preferences table is missing';
  END IF;
  IF to_regclass('public.communication_deliveries') IS NULL THEN
    RAISE EXCEPTION 'communication_deliveries table is missing';
  END IF;

  SELECT relrowsecurity INTO v_preferences_rls
  FROM pg_class WHERE oid = 'public.communication_preferences'::regclass;
  SELECT relrowsecurity INTO v_deliveries_rls
  FROM pg_class WHERE oid = 'public.communication_deliveries'::regclass;

  IF NOT COALESCE(v_preferences_rls, false) OR NOT COALESCE(v_deliveries_rls, false) THEN
    RAISE EXCEPTION 'communication tables must have RLS enabled';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'communication_preferences'
      AND policyname = 'communication_preferences_select_own'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'communication_preferences'
      AND policyname = 'communication_preferences_insert_own'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'communication_preferences'
      AND policyname = 'communication_preferences_update_own'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'communication_deliveries'
      AND policyname = 'communication_deliveries_select_own'
  ) THEN
    RAISE EXCEPTION 'communication ownership policies are incomplete';
  END IF;

  IF has_table_privilege('anon', 'public.communication_preferences', 'SELECT')
     OR has_table_privilege('authenticated', 'public.communication_preferences', 'SELECT')
     OR has_table_privilege('anon', 'public.communication_deliveries', 'SELECT')
     OR has_table_privilege('authenticated', 'public.communication_deliveries', 'SELECT')
     OR has_table_privilege('authenticated', 'public.communication_deliveries', 'INSERT') THEN
    RAISE EXCEPTION 'communication tables must not be directly accessible to client roles';
  END IF;

  IF NOT has_table_privilege('service_role', 'public.communication_preferences', 'SELECT')
     OR NOT has_table_privilege('service_role', 'public.communication_preferences', 'INSERT')
     OR NOT has_table_privilege('service_role', 'public.communication_preferences', 'UPDATE')
     OR NOT has_table_privilege('service_role', 'public.communication_deliveries', 'SELECT')
     OR NOT has_table_privilege('service_role', 'public.communication_deliveries', 'INSERT')
     OR NOT has_table_privilege('service_role', 'public.communication_deliveries', 'UPDATE') THEN
    RAISE EXCEPTION 'service_role lacks a required communication operation';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'communication_deliveries'
      AND column_name = 'idempotency_key'
  ) THEN
    RAISE EXCEPTION 'communication_deliveries.idempotency_key is missing';
  END IF;

  SELECT i.indisunique AND i.indpred IS NULL INTO v_full_unique
  FROM pg_index AS i
  JOIN pg_class AS idx ON idx.oid = i.indexrelid
  WHERE idx.relname = 'communication_deliveries_idempotency_key_full_idx';

  IF NOT COALESCE(v_full_unique, false) THEN
    RAISE EXCEPTION 'full non-partial idempotency unique index is missing';
  END IF;
END
$$;
