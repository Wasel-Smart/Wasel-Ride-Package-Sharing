BEGIN;

-- Remove permissive policies that are redundant or weaken the intended
-- row-level access model. Keep separate policies where predicates represent
-- genuinely different ownership paths.

-- Booking creation must remain pending and owned by the authenticated passenger.
DROP POLICY IF EXISTS "Users can create bookings" ON public.bookings;
DROP POLICY IF EXISTS "Passengers can view own bookings" ON public.bookings;

-- Retain the policy with an explicit WITH CHECK expression.
DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;

-- All ratings are already public through the retained read policy.
DROP POLICY IF EXISTS "Users can view ratings about them" ON public.ratings;

-- Keep only the explicit is_public / participant review visibility rule.
DROP POLICY IF EXISTS "Public can view reviews" ON public.reviews;

-- Remove trip policies whose permissions are already covered by the retained
-- public-published and driver-owner policies.
DROP POLICY IF EXISTS "Published trips are viewable by all" ON public.trips;
DROP POLICY IF EXISTS "Published trips are viewable by everyone" ON public.trips;
DROP POLICY IF EXISTS "Drivers can create trips" ON public.trips;
DROP POLICY IF EXISTS "Drivers can view own trips" ON public.trips;
DROP POLICY IF EXISTS "Drivers can update own trips" ON public.trips;
DROP POLICY IF EXISTS "Drivers can delete own trips" ON public.trips;
DROP POLICY IF EXISTS "Users can view their own trips" ON public.trips;

COMMIT;
