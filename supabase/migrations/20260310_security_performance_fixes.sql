-- Historical migration retained as a no-op.
--
-- The contents of the original 20260310 security/performance migration were
-- consolidated into 20260210000000_baseline_schema.sql. The old standalone
-- script targets a retired schema (including public.kv_store_0b1f4071,
-- legacy profiles/trips columns, and views that no longer match the current
-- schema). Replaying it after the consolidated baseline fails on clean
-- databases and could recreate obsolete policies, triggers, indexes, and views.
--
-- Do not restore the legacy SQL here. Any future security/performance changes
-- must be authored as new, narrowly scoped migrations against the current
-- production schema and validated independently.
DO $$
BEGIN
  RAISE NOTICE '20260310 security/performance changes are superseded by the consolidated baseline; no action required';
END $$;
