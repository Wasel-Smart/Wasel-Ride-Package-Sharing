-- Rollback: 20261216100000_security_advisor_hardening
-- WARNING: This rollback re-exposes security-sensitive grants removed by the migration.
-- Only apply in a controlled environment with DBA oversight.
BEGIN;

-- 1. Restore anon SELECT on trip_search_cache
GRANT SELECT ON public.trip_search_cache TO anon;

-- 2. Restore EXECUTE grants to anon (were revoked as part of hardening)
DO $$
BEGIN
  IF to_regprocedure('public.is_admin()') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.is_admin() TO anon;
  END IF;
  IF to_regprocedure('public.current_user_role()') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.current_user_role() TO anon;
  END IF;
  IF to_regprocedure('public.current_user_id()') IS NOT NULL THEN
    GRANT EXECUTE ON FUNCTION public.current_user_id() TO anon;
  END IF;
END $$;

-- 3. Remove push_tokens policies added by this migration (if they exist)
DROP POLICY IF EXISTS "push_tokens_owner_select" ON public.push_tokens;
DROP POLICY IF EXISTS "push_tokens_owner_delete" ON public.push_tokens;

-- 4. Remove issue_reports policies added by this migration (if they exist)
DROP POLICY IF EXISTS "issue_reports_owner_select" ON public.issue_reports;
DROP POLICY IF EXISTS "issue_reports_owner_insert" ON public.issue_reports;

-- Note: wallet_post_transaction ownership guard and duplicate policy cleanup
-- are not reversible without a full function restore from prior migration.

COMMIT;
