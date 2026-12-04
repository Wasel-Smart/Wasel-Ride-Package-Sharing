BEGIN;

-- Consolidate booking read paths without changing the union of permitted rows.
DROP POLICY IF EXISTS "Drivers can view bookings for their trips" ON public.bookings;
DROP POLICY IF EXISTS "Drivers can view trip bookings" ON public.bookings;
DROP POLICY IF EXISTS "Users can view own bookings" ON public.bookings;
DROP POLICY IF EXISTS "Users can view their bookings" ON public.bookings;
CREATE POLICY "Bookings visible to passengers and trip drivers"
ON public.bookings FOR SELECT TO authenticated
USING (
  passenger_id = (SELECT auth.uid())
  OR driver_id = (SELECT auth.uid())
  OR EXISTS (
    SELECT 1 FROM public.trips t
    WHERE t.id = bookings.trip_id
      AND (t.user_id = (SELECT auth.uid()) OR t.driver_id = (SELECT auth.uid()))
  )
);

-- Keep passenger cancellation and trip-owner status changes in one policy.
DROP POLICY IF EXISTS "Passengers can cancel their bookings" ON public.bookings;
DROP POLICY IF EXISTS "Trip owners can update booking status" ON public.bookings;
CREATE POLICY "Passengers or trip owners can update bookings"
ON public.bookings FOR UPDATE TO authenticated
USING (
  (passenger_id = (SELECT auth.uid()) AND status = 'pending')
  OR EXISTS (
    SELECT 1 FROM public.trips t
    WHERE t.id = bookings.trip_id AND t.user_id = (SELECT auth.uid())
  )
)
WITH CHECK (
  (passenger_id = (SELECT auth.uid()) AND status = 'cancelled')
  OR (
    EXISTS (
      SELECT 1 FROM public.trips t
      WHERE t.id = bookings.trip_id AND t.user_id = (SELECT auth.uid())
    )
    AND status = ANY (ARRAY['accepted','rejected','completed','cancelled']::text[])
  )
);

-- Separate location writes from reads; one SELECT policy covers both the
-- driver's own location and participants of the associated trip.
DROP POLICY IF EXISTS "Drivers can update own location" ON public.driver_locations;
DROP POLICY IF EXISTS "Users can view driver location for their trips" ON public.driver_locations;
CREATE POLICY "Drivers and trip participants can view locations"
ON public.driver_locations FOR SELECT TO authenticated
USING (
  driver_id = (SELECT auth.uid())
  OR EXISTS (
    SELECT 1 FROM public.trips t
    WHERE t.id = driver_locations.trip_id
      AND (t.rider_id = (SELECT auth.uid()) OR t.driver_id = (SELECT auth.uid()))
  )
);
CREATE POLICY "Drivers can insert own locations"
ON public.driver_locations FOR INSERT TO authenticated
WITH CHECK (driver_id = (SELECT auth.uid()));
CREATE POLICY "Drivers can update own locations"
ON public.driver_locations FOR UPDATE TO authenticated
USING (driver_id = (SELECT auth.uid()))
WITH CHECK (driver_id = (SELECT auth.uid()));
CREATE POLICY "Drivers can delete own locations"
ON public.driver_locations FOR DELETE TO authenticated
USING (driver_id = (SELECT auth.uid()));

-- Replace overlapping trip policies with one policy per operation. The SELECT
-- predicate preserves public published/active rows and each prior owner path.
DROP POLICY IF EXISTS "Drivers can manage own trips" ON public.trips;
DROP POLICY IF EXISTS "Public can view published trips" ON public.trips;
DROP POLICY IF EXISTS "Users can view all published trips" ON public.trips;
DROP POLICY IF EXISTS "Users can view own trips" ON public.trips;
DROP POLICY IF EXISTS "Users can create their own trips" ON public.trips;
DROP POLICY IF EXISTS "Users can update their own trips" ON public.trips;
DROP POLICY IF EXISTS "Users can delete their own trips" ON public.trips;

CREATE POLICY "Trips visible to public and owners"
ON public.trips FOR SELECT TO public
USING (
  (status = ANY (ARRAY['published','active']::text[]) AND deleted_at IS NULL)
  OR user_id = (SELECT auth.uid())
  OR rider_id = (SELECT auth.uid())
  OR driver_id = (SELECT auth.uid())
);
CREATE POLICY "Trip owners can create trips"
ON public.trips FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid()) OR driver_id = (SELECT auth.uid())
);
CREATE POLICY "Trip owners can update trips"
ON public.trips FOR UPDATE TO authenticated
USING (
  user_id = (SELECT auth.uid()) OR driver_id = (SELECT auth.uid())
)
WITH CHECK (
  user_id = (SELECT auth.uid()) OR driver_id = (SELECT auth.uid())
);
CREATE POLICY "Trip owners can delete trips"
ON public.trips FOR DELETE TO authenticated
USING (
  user_id = (SELECT auth.uid()) OR driver_id = (SELECT auth.uid())
);

COMMIT;
