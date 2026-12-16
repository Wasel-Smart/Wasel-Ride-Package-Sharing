BEGIN;

DO $$
DECLARE
  v_key text := 'ci-rate-limit-' || gen_random_uuid()::text;
  v_first boolean;
  v_second boolean;
  v_args text;
  v_config text[];
BEGIN
  IF to_regprocedure('public.consume_rate_limit(text,integer,integer)') IS NULL THEN
    RAISE EXCEPTION 'public.consume_rate_limit(text,integer,integer) is missing';
  END IF;

  SELECT pg_get_function_arguments(
    'public.consume_rate_limit(text,integer,integer)'::regprocedure
  ) INTO v_args;
  IF v_args <> 'p_key text, p_limit integer, p_window_seconds integer' THEN
    RAISE EXCEPTION 'rate-limit RPC argument contract changed: %', v_args;
  END IF;

  IF NOT has_function_privilege(
    'service_role', 'public.consume_rate_limit(text,integer,integer)', 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'service_role cannot execute consume_rate_limit';
  END IF;
  IF has_function_privilege(
    'anon', 'public.consume_rate_limit(text,integer,integer)', 'EXECUTE'
  ) OR has_function_privilege(
    'authenticated', 'public.consume_rate_limit(text,integer,integer)', 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'client roles must not execute consume_rate_limit';
  END IF;

  SELECT proconfig INTO v_config
  FROM pg_proc
  WHERE oid = 'public.consume_rate_limit(text,integer,integer)'::regprocedure;
  IF NOT ('search_path=pg_catalog' = ANY(COALESCE(v_config, ARRAY[]::text[]))) THEN
    RAISE EXCEPTION 'consume_rate_limit search_path is not pinned to pg_catalog';
  END IF;

  SELECT proconfig INTO v_config
  FROM pg_proc
  WHERE oid = 'public.reset_rate_limit(text)'::regprocedure;
  IF NOT ('search_path=pg_catalog' = ANY(COALESCE(v_config, ARRAY[]::text[]))) THEN
    RAISE EXCEPTION 'reset_rate_limit search_path is not pinned to pg_catalog';
  END IF;

  SELECT allowed INTO v_first
  FROM public.consume_rate_limit(v_key, 1, 60);
  SELECT allowed INTO v_second
  FROM public.consume_rate_limit(v_key, 1, 60);

  IF v_first IS DISTINCT FROM true OR v_second IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'consume_rate_limit did not enforce the configured limit';
  END IF;
END
$$;

ROLLBACK;
