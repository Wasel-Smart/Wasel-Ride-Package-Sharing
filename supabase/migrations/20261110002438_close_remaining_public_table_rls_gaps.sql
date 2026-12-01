-- Historical compatibility marker.
-- This version originally asserted complete RLS coverage before the later
-- 20261126010000 migration enabled RLS on the remaining legacy public tables.
-- That ordering made clean database replays fail before the remediation could
-- run. Final coverage is now asserted by 20261201170000_enforce_public_table_rls.
DO $migration$
BEGIN
  RAISE NOTICE 'Final public-table RLS verification is deferred until all table migrations have completed.';
END
$migration$;
