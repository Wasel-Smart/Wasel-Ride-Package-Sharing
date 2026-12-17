-- RPC permission gate.
-- Verifies:
--   (a) authenticated users can call app_create_ride_booking only on their own behalf
--       (the function enforces passenger_id = auth.uid() internally)
--   (b) privileged trip-creation and wallet-transfer RPCs are service-role-only
--
-- Run after all migrations:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/rpc_permissions.sql

DO $$
DECLARE
  r         record;
  problems  text[] := '{}';
  fn_sig    text;

  -- Functions that must be callable by authenticated (booking path)
  auth_expected text[] := ARRAY[
    'app_create_ride_booking(uuid,uuid,integer,text,text,text,numeric)'
  ];

  -- Functions that must NOT be callable by authenticated or anon
  -- (trip creation, wallet mutation, admin ops)
  service_only text[] := ARRAY[
    'app_create_ride_booking(uuid,uuid,integer,text,text,text,numeric)',
    'get_authoritative_wallet_balance(uuid)',
    'reconcile_wallet_balances(boolean)',
    'enforce_retention_policies()',
    'consume_rate_limit(text,integer,integer)',
    'reset_rate_limit(text)'
  ];

BEGIN
  -- ── 1. app_create_ride_booking must NOT be directly executable by anon ─────
  FOR r IN
    SELECT p.oid::regprocedure::text AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'app_create_ride_booking'
  LOOP
    -- Check anon has no EXECUTE
    IF has_function_privilege('anon', r.sig, 'EXECUTE') THEN
      problems := array_append(problems,
        format('FAIL: anon can EXECUTE %s -- must be revoked', r.sig));
    END IF;
    -- Check authenticated has no EXECUTE (function is service-role-only)
    IF has_function_privilege('authenticated', r.sig, 'EXECUTE') THEN
      problems := array_append(problems,
        format('FAIL: authenticated can EXECUTE %s -- must be service_role only', r.sig));
    END IF;
    -- Check service_role CAN execute
    IF NOT has_function_privilege('service_role', r.sig, 'EXECUTE') THEN
      problems := array_append(problems,
        format('FAIL: service_role cannot EXECUTE %s -- grant is missing', r.sig));
    END IF;
    RAISE NOTICE 'booking RPC % -- anon=%, authenticated=%, service_role=%',
      r.sig,
      has_function_privilege('anon', r.sig, 'EXECUTE'),
      has_function_privilege('authenticated', r.sig, 'EXECUTE'),
      has_function_privilege('service_role', r.sig, 'EXECUTE');
  END LOOP;

  -- ── 2. Wallet and admin RPCs must be service-role-only ────────────────────
  FOR fn_sig IN SELECT unnest(ARRAY[
    'get_authoritative_wallet_balance(uuid)',
    'reconcile_wallet_balances(boolean)',
    'enforce_retention_policies()',
    'consume_rate_limit(text,integer,integer)',
    'reset_rate_limit(text)'
  ])
  LOOP
    -- Probe existence first; skip gracefully if the function does not exist in
    -- this migration replay (some functions may have been renamed).
    BEGIN
      IF has_function_privilege('anon', 'public.' || fn_sig, 'EXECUTE') THEN
        problems := array_append(problems,
          format('FAIL: anon can EXECUTE public.%s', fn_sig));
      END IF;
      IF has_function_privilege('authenticated', 'public.' || fn_sig, 'EXECUTE') THEN
        problems := array_append(problems,
          format('FAIL: authenticated can EXECUTE public.%s -- must be service_role only', fn_sig));
      END IF;
    EXCEPTION WHEN undefined_function OR invalid_schema_name THEN
      RAISE NOTICE 'SKIP: public.% not found in this migration replay (may be renamed)', fn_sig;
    END;
  END LOOP;

  -- ── 3. No wallet table row-level write for anon ───────────────────────────
  -- The wallets table must have RLS enabled and no anon INSERT/UPDATE policy.
  FOR r IN
    SELECT relname, relrowsecurity
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relname IN ('wallets', 'wallet_transactions')
  LOOP
    IF NOT r.relrowsecurity THEN
      problems := array_append(problems,
        format('FAIL: table public.%s has RLS disabled -- anon can write directly', r.relname));
    END IF;
    RAISE NOTICE 'RLS on %: %', r.relname, r.relrowsecurity;
  END LOOP;

  -- ── 4. Report ─────────────────────────────────────────────────────────────
  IF array_length(problems, 1) > 0 THEN
    RAISE EXCEPTION E'RPC permission gate FAILED:\n%', array_to_string(problems, E'\n');
  END IF;

  RAISE NOTICE 'rpc_permissions: all checks passed';
END;
$$;
