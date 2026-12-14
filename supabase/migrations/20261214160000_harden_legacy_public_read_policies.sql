BEGIN;

-- The legacy policy reads the old trips.status column and can keep a trip
-- publicly visible after the canonical trip_status has been cancelled.
-- The canonical trips_public_open_select policy is the only public read path.
DROP POLICY IF EXISTS "Trips visible to public and owners" ON public.trips;

-- event_outbox is service-role-only at the table ACL level. Remove the
-- redundant authenticated USING (true) policy to keep the policy surface
-- consistent with the intended server-only access model.
DROP POLICY IF EXISTS event_outbox_authenticated_select ON public.event_outbox;

COMMIT;
