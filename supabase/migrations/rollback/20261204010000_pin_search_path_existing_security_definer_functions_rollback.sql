-- Rollback for 20261204010000_pin_search_path_existing_security_definer_functions.
-- WARNING: resetting search_path reintroduces the object-shadowing risk for
-- SECURITY DEFINER functions. Use only if the forward migration causes a
-- verified production regression and after security review.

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
    EXECUTE format('ALTER FUNCTION %s RESET search_path', fn);
  END LOOP;
END
$$;

COMMIT;
