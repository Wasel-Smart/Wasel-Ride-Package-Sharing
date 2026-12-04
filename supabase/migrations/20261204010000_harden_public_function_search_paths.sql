-- Harden public-schema functions with an explicit, deterministic search_path.
-- This migration intentionally excludes extension-owned functions and functions
-- that already declare their own search_path. It does not change function bodies,
-- grants, RLS policies, or application data.

DO $migration$
DECLARE
  target record;
BEGIN
  FOR target IN
    SELECT p.oid::regprocedure AS function_signature
    FROM pg_proc AS p
    JOIN pg_namespace AS n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prokind = 'f'
      AND NOT EXISTS (
        SELECT 1
        FROM pg_depend AS d
        WHERE d.classid = 'pg_proc'::regclass
          AND d.objid = p.oid
          AND d.deptype = 'e'
      )
      AND NOT EXISTS (
        SELECT 1
        FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) AS cfg(setting)
        WHERE cfg.setting LIKE 'search_path=%'
      )
  LOOP
    EXECUTE format(
      'ALTER FUNCTION %s SET search_path TO pg_catalog, public, pg_temp',
      target.function_signature
    );
  END LOOP;
END;
$migration$;

-- Fail the migration if any eligible public function remains unpinned.
DO $verification$
DECLARE
  remaining_count integer;
BEGIN
  SELECT count(*)
  INTO remaining_count
  FROM pg_proc AS p
  JOIN pg_namespace AS n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prokind = 'f'
    AND NOT EXISTS (
      SELECT 1
      FROM pg_depend AS d
      WHERE d.classid = 'pg_proc'::regclass
        AND d.objid = p.oid
        AND d.deptype = 'e'
    )
    AND NOT EXISTS (
      SELECT 1
      FROM unnest(coalesce(p.proconfig, ARRAY[]::text[])) AS cfg(setting)
      WHERE cfg.setting LIKE 'search_path=%'
    );

  IF remaining_count > 0 THEN
    RAISE EXCEPTION
      'Search-path hardening incomplete: % public functions remain unpinned',
      remaining_count;
  END IF;
END;
$verification$;
