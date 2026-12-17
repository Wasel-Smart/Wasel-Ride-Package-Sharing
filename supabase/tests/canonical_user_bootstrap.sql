BEGIN;

DO $$
DECLARE
  v_auth_id uuid := gen_random_uuid();
  v_email text := 'migration-regression-' || gen_random_uuid()::text || '@example.invalid';
  v_user public.users%ROWTYPE;
  v_result jsonb;
  v_args text;
BEGIN
  IF to_regprocedure('app_private.ensure_canonical_user(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'app_private.ensure_canonical_user(uuid,text) is missing';
  END IF;
  IF to_regprocedure('public.app_ensure_canonical_user(text)') IS NULL THEN
    RAISE EXCEPTION 'public.app_ensure_canonical_user(text) is missing';
  END IF;

  SELECT pg_get_function_arguments(
    'app_private.ensure_canonical_user(uuid,text)'::regprocedure
  ) INTO v_args;
  IF v_args <> 'p_auth_user_id uuid, p_full_name text' THEN
    RAISE EXCEPTION 'unexpected private canonical-user signature: %', v_args;
  END IF;

  SELECT pg_get_function_arguments(
    'public.app_ensure_canonical_user(text)'::regprocedure
  ) INTO v_args;
  IF v_args <> 'p_full_name text' THEN
    RAISE EXCEPTION 'unexpected public canonical-user signature: %', v_args;
  END IF;

  IF NOT has_function_privilege(
    'authenticated', 'public.app_ensure_canonical_user(text)', 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'authenticated role cannot execute the public canonical-user wrapper';
  END IF;
  IF has_function_privilege(
    'anon', 'public.app_ensure_canonical_user(text)', 'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'anon role must not execute the canonical-user wrapper';
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users'
      AND column_name = 'id' AND is_nullable = 'YES'
  ) THEN
    RAISE EXCEPTION 'public.users.id must be NOT NULL';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'drivers'
      AND column_name = 'driver_id'
  ) THEN
    RAISE EXCEPTION 'public.drivers.driver_id is missing';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'ratings'
      AND column_name = 'driver_id'
  ) THEN
    RAISE EXCEPTION 'public.ratings.driver_id is missing';
  END IF;

  -- Exercise the actual auth.users trigger path. The helper must assign users.id
  -- from the verified auth UUID and remain idempotent when the public wrapper
  -- is called again for the same authenticated user.
  INSERT INTO auth.users (
    id, instance_id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at
  ) VALUES (
    v_auth_id,
    '00000000-0000-0000-0000-000000000000',
    'authenticated',
    'authenticated',
    v_email,
    '',
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('full_name', 'Migration Regression User'),
    now(),
    now()
  );

  SELECT * INTO v_user
  FROM public.users
  WHERE auth_user_id = v_auth_id;

  IF NOT FOUND OR v_user.id IS NULL OR v_user.id <> v_auth_id THEN
    RAISE EXCEPTION 'auth trigger did not create a canonical user with id=auth.users.id';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', v_auth_id::text, true);
  PERFORM set_config(
    'request.jwt.claims',
    jsonb_build_object('sub', v_auth_id, 'role', 'authenticated', 'email', v_email)::text,
    true
  );

  v_result := public.app_ensure_canonical_user('Migration Regression User');
  IF v_result->>'id' IS DISTINCT FROM v_user.id::text THEN
    RAISE EXCEPTION 'public wrapper returned a mismatched canonical user id';
  END IF;

  IF (SELECT count(*) FROM public.users WHERE auth_user_id = v_auth_id) <> 1 THEN
    RAISE EXCEPTION 'canonical bootstrap created duplicate public.users rows';
  END IF;
END
$$;

ROLLBACK;
