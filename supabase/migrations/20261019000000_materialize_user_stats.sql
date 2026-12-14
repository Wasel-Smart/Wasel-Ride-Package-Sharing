-- ============================================================================
-- Secure, indexed user statistics view
--
-- Keep this as a regular security-invoker view. A materialized view cannot
-- enforce row-level security and would expose profile email/wallet/earnings
-- across users if granted to authenticated clients.
--
-- Canonical relationships:
--   bookings.passenger_id -> users.id -> users.auth_user_id -> profiles.id
--   trips.driver_id -> drivers.driver_id -> drivers.user_id -> users.auth_user_id
--   messages.recipient_id and notifications.user_id -> profiles.id
-- ============================================================================

-- Remove either prior object type safely; PostgreSQL does not allow DROP VIEW
-- to remove a materialized view (or vice versa).
DO $$
DECLARE
  existing_kind "char";
BEGIN
  SELECT c.relkind
    INTO existing_kind
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public'
     AND c.relname = 'v_user_stats';

  IF existing_kind = 'm' THEN
    EXECUTE 'DROP MATERIALIZED VIEW public.v_user_stats';
  ELSIF existing_kind = 'v' THEN
    EXECUTE 'DROP VIEW public.v_user_stats';
  END IF;
END $$;

-- Index the underlying tables so aggregate lookups remain efficient without
-- caching private user data in a materialized view.
CREATE INDEX IF NOT EXISTS idx_bookings_pending_passenger
  ON public.bookings (passenger_id)
  WHERE booking_status = 'pending';

CREATE INDEX IF NOT EXISTS idx_trips_active_driver
  ON public.trips (driver_id)
  WHERE trip_status IN ('published', 'active');

CREATE INDEX IF NOT EXISTS idx_messages_unread_recipient
  ON public.messages (recipient_id)
  WHERE read_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_notifications_unread_user
  ON public.notifications (user_id)
  WHERE is_read = false;

CREATE VIEW public.v_user_stats
WITH (security_invoker = true)
AS
SELECT
  p.id,
  p.full_name,
  p.email,
  p.total_trips,
  p.trips_as_driver,
  p.trips_as_passenger,
  p.rating_as_driver,
  p.rating_as_passenger,
  p.wallet_balance,
  p.total_earned,
  p.total_spent,
  COALESCE(pending_bookings.count, 0) AS pending_bookings,
  COALESCE(active_trips.count, 0) AS active_trips,
  COALESCE(unread_messages.count, 0) AS unread_messages,
  COALESCE(unread_notifications.count, 0) AS unread_notifications
FROM public.profiles p
LEFT JOIN (
  SELECT
    u.auth_user_id AS profile_id,
    COUNT(*) AS count
  FROM public.bookings b
  JOIN public.users u ON u.id = b.passenger_id
  WHERE b.booking_status = 'pending'
    AND u.auth_user_id IS NOT NULL
  GROUP BY u.auth_user_id
) pending_bookings ON p.id = pending_bookings.profile_id
LEFT JOIN (
  SELECT
    u.auth_user_id AS profile_id,
    COUNT(*) AS count
  FROM public.trips t
  JOIN public.drivers d ON d.driver_id = t.driver_id
  JOIN public.users u ON u.id = d.user_id
  WHERE t.trip_status IN ('published', 'active')
    AND u.auth_user_id IS NOT NULL
  GROUP BY u.auth_user_id
) active_trips ON p.id = active_trips.profile_id
LEFT JOIN (
  SELECT
    recipient_id AS profile_id,
    COUNT(*) AS count
  FROM public.messages
  WHERE read_at IS NULL
  GROUP BY recipient_id
) unread_messages ON p.id = unread_messages.profile_id
LEFT JOIN (
  SELECT
    user_id AS profile_id,
    COUNT(*) AS count
  FROM public.notifications
  WHERE is_read = false
  GROUP BY user_id
) unread_notifications ON p.id = unread_notifications.profile_id
WHERE p.id = auth.uid()
   OR COALESCE(auth.role(), '') = 'service_role';

-- The view is user-scoped and must never be exposed to anonymous clients.
REVOKE ALL ON TABLE public.v_user_stats FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.v_user_stats TO authenticated, service_role;

COMMENT ON VIEW public.v_user_stats IS
  'User-scoped statistics; security-invoker view with canonical joins. Not materialized to preserve RLS and prevent cross-user profile/financial data exposure.';
