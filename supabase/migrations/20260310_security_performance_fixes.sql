-- Compatibility marker for the March 10, 2026 security/performance migration.
--
-- The complete implementation of this migration was consolidated into
-- 20260210000000_baseline_schema.sql. The consolidated baseline wraps the
-- optional legacy kv_store_0b1f4071 changes in an information_schema guard.
--
-- Re-running the original standalone script after the canonical schema
-- cutover is unsafe: it unconditionally alters kv_store_0b1f4071 and applies
-- policies/indexes against retired trips.id, profiles, and other legacy
-- columns. The baseline already applies the intended legacy-schema changes
-- during a clean install, and later canonical migrations replace those
-- policies for the current schema.
--
-- Keep this migration version in the history for existing deployments.
DO $migration$
BEGIN
  RAISE NOTICE '20260310 security/performance changes are included in the consolidated baseline; no legacy DDL is replayed here.';
END
$migration$;
