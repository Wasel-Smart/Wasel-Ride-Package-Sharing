-- Remove exact duplicate permissive policies. Each removed policy has
-- identical role, command, USING, and WITH CHECK expressions to the retained
-- policy, so the effective authorization predicate is unchanged.

DROP POLICY IF EXISTS "Passengers can view their own bookings" ON public.bookings;
DROP POLICY IF EXISTS "Users can update their notifications" ON public.notifications;
DROP POLICY IF EXISTS "Users can view their own profile" ON public.profiles;
DROP POLICY IF EXISTS "Users can create trips" ON public.trips;

DO $verification$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_policies
    WHERE schemaname = 'public'
      AND policyname IN (
        'Passengers can view their own bookings',
        'Users can update their notifications',
        'Users can view their own profile',
        'Users can create trips'
      )
  ) THEN
    RAISE EXCEPTION 'One or more exact duplicate RLS policies remain';
  END IF;
END;
$verification$;
