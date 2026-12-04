BEGIN;

-- Remove duplicate, non-constraint indexes. Each retained index has an
-- identical definition and can serve the same query and FK workload.

DROP INDEX IF EXISTS public.idx_bookings_passenger;
DROP INDEX IF EXISTS public.idx_bookings_trip;
DROP INDEX IF EXISTS public.idx_messages_sender;
DROP INDEX IF EXISTS public.idx_notifications_expires;

COMMIT;
