-- Reconcile notifications foreign keys for installations that applied the
-- original runtime-contract migration before the legacy profile cutover.

BEGIN;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS related_booking_id uuid,
  ADD COLUMN IF NOT EXISTS related_trip_id uuid;

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_user_id_fkey,
  DROP CONSTRAINT IF EXISTS notifications_related_booking_id_fkey,
  DROP CONSTRAINT IF EXISTS notifications_related_trip_id_fkey;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE NOT VALID,
  ADD CONSTRAINT notifications_related_booking_id_fkey
    FOREIGN KEY (related_booking_id) REFERENCES public.bookings(booking_id) ON DELETE SET NULL NOT VALID,
  ADD CONSTRAINT notifications_related_trip_id_fkey
    FOREIGN KEY (related_trip_id) REFERENCES public.trips(trip_id) ON DELETE SET NULL NOT VALID;

CREATE INDEX IF NOT EXISTS idx_notifications_user_created_at
  ON public.notifications (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_read
  ON public.notifications (coalesce(is_read, read));
CREATE INDEX IF NOT EXISTS idx_notifications_type
  ON public.notifications (type);

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

COMMIT;
