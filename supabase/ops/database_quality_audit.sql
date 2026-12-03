-- ============================================================================
-- Wasel database quality audit (READ-ONLY)
--
-- Run in Supabase SQL Editor or psql against staging/production.
-- Every statement is SELECT-only and reads PostgreSQL catalogs/statistics.
-- No schema, data, permissions, or statistics are changed.
--
-- Interpret findings:
--   HIGH: resolve before release.
--   MEDIUM: review and document an explicit exception.
--   INFO: use workload evidence before changing anything.
--
-- This audit complements:
--   supabase/ops/production-readiness-audit.sql
--   supabase/ops/audit_client_privileges.sql
-- ============================================================================

-- 1. RLS disabled on ordinary or partitioned public tables. Expected: zero rows.
SELECT
  'HIGH' AS severity,
  'rls_disabled' AS check_name,
  format('%I.%I', n.nspname, c.relname) AS object_name,
  'Enable RLS and define policies or a documented deny-all exception.' AS detail
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
  AND NOT c.relrowsecurity
  AND NOT EXISTS (
    SELECT 1
    FROM pg_depend d
    WHERE d.classid = 'pg_class'::regclass
      AND d.objid = c.oid
      AND d.deptype = 'e'
  )
ORDER BY object_name;

-- 2. RLS-enabled tables with no policies. INFO only: this can be intentional
--    for service-role-only tables, but every result must have an owner/reason.
SELECT
  'INFO' AS severity,
  'rls_deny_all' AS check_name,
  format('%I.%I', n.nspname, c.relname) AS object_name,
  'RLS is enabled but no policies exist; verify this is intentionally server-only.' AS detail
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
  AND c.relrowsecurity
  AND NOT EXISTS (
    SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid
  )
ORDER BY object_name;

-- 3. Foreign keys without a valid, non-partial index whose leading key columns
--    cover the FK columns in order. Expected: zero rows for large/hot tables.
--    PostgreSQL does not automatically index the referencing side of an FK.
SELECT
  'MEDIUM' AS severity,
  'unindexed_foreign_key' AS check_name,
  format('%I.%I', child_ns.nspname, child.relname) AS object_name,
  format(
    'Constraint %I references %s; add a B-tree index beginning with (%s) after checking workload.',
    fk.conname,
    fk.confrelid::regclass,
    (
      SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY k.ord)
      FROM unnest(fk.conkey) WITH ORDINALITY AS k(attnum, ord)
      JOIN pg_attribute a
        ON a.attrelid = fk.conrelid
       AND a.attnum = k.attnum
    )
  ) AS detail
FROM pg_constraint fk
JOIN pg_class child ON child.oid = fk.conrelid
JOIN pg_namespace child_ns ON child_ns.oid = child.relnamespace
WHERE fk.contype = 'f'
  AND child_ns.nspname = 'public'
  AND NOT EXISTS (
    SELECT 1
    FROM pg_index i
    WHERE i.indrelid = fk.conrelid
      AND i.indisvalid
      AND i.indisready
      AND i.indpred IS NULL
      AND i.indnkeyatts >= cardinality(fk.conkey)
      AND (
        SELECT array_agg(i.indkey[subscripts.position]::smallint ORDER BY subscripts.position)
        FROM generate_subscripts(i.indkey, 1) AS subscripts(position)
        WHERE subscripts.position < cardinality(fk.conkey)
      ) = fk.conkey
  )
ORDER BY object_name, fk.conname;

-- 4. Invalid or not-ready indexes. Expected: zero rows; failed concurrent index
--    builds can leave unusable index definitions behind.
SELECT
  'HIGH' AS severity,
  'invalid_index' AS check_name,
  format('%I.%I', n.nspname, t.relname) AS object_name,
  format('Index %I: indisvalid=%s, indisready=%s', idx.relname, i.indisvalid, i.indisready) AS detail
FROM pg_index i
JOIN pg_class idx ON idx.oid = i.indexrelid
JOIN pg_class t ON t.oid = i.indrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
  AND (NOT i.indisvalid OR NOT i.indisready)
ORDER BY object_name, idx.relname;

-- 5. NOT VALID constraints. Expected: zero rows after backfill/validation.
SELECT
  'MEDIUM' AS severity,
  'unvalidated_constraint' AS check_name,
  format('%I.%I', n.nspname, t.relname) AS object_name,
  format('Constraint %I is not validated.', c.conname) AS detail
FROM pg_constraint c
JOIN pg_class t ON t.oid = c.conrelid
JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public'
  AND NOT c.convalidated
ORDER BY object_name, c.conname;

-- 6. Public views not configured as SECURITY INVOKER. Expected: zero rows for
--    views that expose user or tenant data. Owner-rights views need explicit review.
SELECT
  'HIGH' AS severity,
  'view_bypasses_rls' AS check_name,
  format('%I.%I', n.nspname, c.relname) AS object_name,
  'View is not security_invoker=true; underlying table RLS may be bypassed.' AS detail
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'v'
  AND NOT (
    coalesce(c.reloptions, '{}'::text[]) @> ARRAY['security_invoker=true']
    OR coalesce(c.reloptions, '{}'::text[]) @> ARRAY['security_invoker=on']
  )
ORDER BY object_name;

-- 7. SECURITY DEFINER functions without a fixed search_path. Expected: zero rows.
SELECT
  'HIGH' AS severity,
  'security_definer_unpinned_path' AS check_name,
  p.oid::regprocedure::text AS object_name,
  'Set a safe, explicit function search_path and schema-qualify referenced objects.' AS detail
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosecdef
  AND NOT EXISTS (
    SELECT 1
    FROM unnest(coalesce(p.proconfig, '{}'::text[])) cfg
    WHERE cfg LIKE 'search_path=%'
  )
ORDER BY object_name;

-- 8. SECURITY DEFINER functions callable by anon. Expected: zero unless a
--    consciously public, independently authorized RPC is documented.
SELECT
  'HIGH' AS severity,
  'security_definer_anon_execute' AS check_name,
  p.oid::regprocedure::text AS object_name,
  'anon inherits EXECUTE; revoke PUBLIC/anon or prove the function is safe for anonymous callers.' AS detail
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.prosecdef
  AND has_function_privilege('anon', p.oid, 'EXECUTE')
ORDER BY object_name;

-- 9. Client roles able to create objects in public. Expected: zero rows.
SELECT
  'HIGH' AS severity,
  'public_schema_create' AS check_name,
  role_name AS object_name,
  'Client role can CREATE objects in public; revoke unless explicitly required.' AS detail
FROM (VALUES ('anon'), ('authenticated')) AS roles(role_name)
WHERE has_schema_privilege(role_name::name, 'public', 'CREATE')
ORDER BY object_name;

-- 10. Table access patterns with high sequential-scan volume. INFO only:
--     inspect EXPLAIN (ANALYZE, BUFFERS) for real endpoints before adding indexes.
SELECT
  'INFO' AS severity,
  'sequential_scan_hotspot' AS check_name,
  format('%I.%I', schemaname, relname) AS object_name,
  format(
    'seq_scan=%s, idx_scan=%s, live_rows≈%s',
    seq_scan, idx_scan, n_live_tup
  ) AS detail
FROM pg_stat_user_tables
WHERE schemaname = 'public'
  AND n_live_tup >= 1000
  AND seq_scan >= 100
  AND seq_scan > GREATEST(idx_scan, 1) * 5
ORDER BY seq_scan DESC
LIMIT 50;

-- 11. Large tables with indexes that have never been used since statistics reset.
--     INFO only: do not drop indexes from this result without checking constraints,
--     uniqueness, workload seasonality, and pg_stat_database.stats_reset.
SELECT
  'INFO' AS severity,
  'possibly_unused_index' AS check_name,
  format('%I.%I', schemaname, indexrelname) AS object_name,
  format('idx_scan=%s, table_rows≈%s', idx_scan, n_live_tup) AS detail
FROM pg_stat_user_indexes si
JOIN pg_stat_user_tables st USING (relid)
WHERE si.schemaname = 'public'
  AND st.n_live_tup >= 1000
  AND si.idx_scan = 0
  AND NOT EXISTS (
    SELECT 1 FROM pg_constraint c WHERE c.conindid = si.indexrelid
  )
ORDER BY st.n_live_tup DESC, object_name;
