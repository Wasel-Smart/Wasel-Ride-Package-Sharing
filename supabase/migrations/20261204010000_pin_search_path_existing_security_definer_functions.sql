-- Pin search_path for application SECURITY DEFINER functions already present
-- in the baseline project. Unpinned SECURITY DEFINER functions inherit a
-- caller-controlled search_path, which can permit object-shadowing attacks.
-- This migration changes function configuration only; it does not alter data.

BEGIN;

DO $$
DECLARE
  fn regprocedure;
  target_names text[] := ARRAY[
    'convert_currency',
    'get_active_countries',
    'get_country_config',
    'cleanup_old_profile_changes',
    'handle_new_user',
    'log_profile_change'
  ];
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND p.proname = ANY(target_names)
  LOOP
    EXECUTE format('ALTER FUNCTION %s SET search_path = public, pg_temp', fn);
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND p.proname = ANY(target_names)
      AND NOT COALESCE(
        array_to_string(p.proconfig, ',') LIKE '%search_path=public, pg_temp%',
        false
      )
  ) THEN
    RAISE EXCEPTION 'A targeted SECURITY DEFINER function still has an unpinned search_path';
  END IF;
END
$$;

COMMIT;
