-- Avoid per-row re-evaluation of auth.uid()/auth.jwt() in RLS policies.
-- Supabase recommends scalar subqueries so auth context is initialized once
-- per statement rather than re-evaluated for every candidate row.

DO $migration$
DECLARE
  policy_row record;
  using_expr text;
  check_expr text;
  alter_sql text;
BEGIN
  FOR policy_row IN
    SELECT
      n.nspname AS schema_name,
      c.relname AS table_name,
      p.polname AS policy_name,
      pg_get_expr(p.polqual, p.polrelid) AS using_expression,
      pg_get_expr(p.polwithcheck, p.polrelid) AS check_expression
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND (
        coalesce(pg_get_expr(p.polqual, p.polrelid), '') ~* 'auth\.(uid|jwt)\s*\('
        OR coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') ~* 'auth\.(uid|jwt)\s*\('
      )
  LOOP
    using_expr := policy_row.using_expression;
    check_expr := policy_row.check_expression;

    IF using_expr IS NOT NULL THEN
      using_expr := replace(replace(using_expr, 'auth.uid()', '(select auth.uid())'), 'auth.jwt()', '(select auth.jwt())');
    END IF;

    IF check_expr IS NOT NULL THEN
      check_expr := replace(replace(check_expr, 'auth.uid()', '(select auth.uid())'), 'auth.jwt()', '(select auth.jwt())');
    END IF;

    alter_sql := format('ALTER POLICY %I ON %I.%I', policy_row.policy_name, policy_row.schema_name, policy_row.table_name);

    IF using_expr IS NOT NULL THEN
      alter_sql := alter_sql || format(' USING (%s)', using_expr);
    END IF;

    IF check_expr IS NOT NULL THEN
      alter_sql := alter_sql || format(' WITH CHECK (%s)', check_expr);
    END IF;

    EXECUTE alter_sql;
  END LOOP;
END
$migration$;
