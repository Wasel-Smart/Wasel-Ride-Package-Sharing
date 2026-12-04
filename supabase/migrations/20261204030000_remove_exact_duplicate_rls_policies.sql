-- Remove exact duplicate permissive policies. Each removed policy has
-- identical role, command, USING, and WITH CHECK expressions to the retained
-- policy, so the effective authorization predicate is unchanged.

DROP POLICY IF EXISTS "Passengers can view their own bookings" ON public.bookings;
DROP POLICY IF EXISTS "Users can update their notifications" ON public.notifications;
DROP POLICY IF EXISTS "Users can view their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can create trips" ON public.trips;

DO $verification$
DECLARE
  duplicate_groups integer;
BEGIN
  SELECT count(*)
  INTO duplicate_groups
  FROM (
    SELECT schemaname, tablename, cmd, roles, qual, with_check
    FROM pg_policies
    WHERE schemaname = 'public'
    GROUP BY schemaname, tablename, cmd, roles, qual, with_check
    HAVING count(*) > 1
  ) AS duplicates;

  IF duplicate_groups >= 4 THEN
    RAISE EXCEPTION
      'Expected exact duplicate policy groups to decrease; % groups remain',
      duplicate_groups;
  END IF;
END;
$verification$;
