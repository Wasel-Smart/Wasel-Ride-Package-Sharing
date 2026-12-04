BEGIN;

-- Restrict user-scoped RLS policies from PUBLIC to authenticated users.
-- Policies with explicit public-read semantics remain public. The mixed public
-- reviews policy is preserved because it intentionally exposes is_public rows.

DO $migration$
DECLARE
  policy_row record;
BEGIN
  FOR policy_row IN
    SELECT
      n.nspname AS schema_name,
      c.relname AS table_name,
      p.polname AS policy_name
    FROM pg_policy p
    JOIN pg_class c ON c.oid = p.polrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND p.polroles = ARRAY[0::oid]
      AND (
        coalesce(pg_get_expr(p.polqual, p.polrelid), '') ~* 'auth\.(uid|jwt)\s*\('
        OR coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') ~* 'auth\.(uid|jwt)\s*\('
      )
      AND NOT (
        c.relname = 'reviews'
        AND p.polname = 'Public reviews are viewable by everyone'
      )
  LOOP
    EXECUTE format(
      'ALTER POLICY %I ON %I.%I TO authenticated',
      policy_row.policy_name,
      policy_row.schema_name,
      policy_row.table_name
    );
  END LOOP;
END
$migration$;

-- Remove redundant policies with identical predicates. Each retained policy
-- grants the same operation to the same authenticated role with the same
-- USING / WITH CHECK conditions.
DROP POLICY IF EXISTS "Passengers can view their own bookings" ON public.bookings;
DROP POLICY IF EXISTS "Users can update their notifications" ON public.notifications;
DROP POLICY IF EXISTS "Users can view their notifications" ON public.notifications;
DROP POLICY IF EXISTS "Users can view their messages" ON public.messages;
DROP POLICY IF EXISTS "Users can view their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can create trips" ON public.trips;

COMMIT;
