-- Remove anonymous access to authenticated/admin-only application tables.
REVOKE ALL PRIVILEGES ON TABLE
  public.country_configs,
  public.service_zones,
  public.subscriptions,
  public.transactions,
  public.user_regional_preferences,
  public.wallet_transactions
FROM PUBLIC, anon;

-- The dashboard view contains per-user wallet and notification information.
-- Make it respect underlying RLS and scope rows to the caller.
ALTER VIEW public.user_dashboard_stats SET (security_invoker = true);
CREATE OR REPLACE VIEW public.user_dashboard_stats AS
SELECT
  p.id AS user_id,
  p.total_trips,
  p.wallet_balance,
  p.rating_as_driver,
  p.rating_as_passenger,
  count(DISTINCT t.id) FILTER (WHERE t.status = 'active'::text) AS active_trips,
  count(DISTINCT b.id) FILTER (WHERE b.status = 'pending'::text) AS pending_bookings,
  count(DISTINCT n.id) FILTER (WHERE n.is_read = false) AS unread_notifications
FROM public.profiles p
LEFT JOIN public.trips t ON t.user_id = p.id
LEFT JOIN public.bookings b ON b.passenger_id = p.id OR b.driver_id = p.id
LEFT JOIN public.notifications n ON n.user_id = p.id
WHERE p.id = auth.uid()
GROUP BY p.id;

REVOKE ALL PRIVILEGES ON TABLE public.user_dashboard_stats FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.user_dashboard_stats TO authenticated;

-- These legacy/general views are not safe API surfaces: they expose driver
-- phone numbers, all-user statistics, or trips without a published-status filter.
REVOKE ALL PRIVILEGES ON TABLE
  public.active_trips_with_driver,
  public.user_statistics,
  public.v_trips_with_driver
FROM PUBLIC, anon, authenticated;
