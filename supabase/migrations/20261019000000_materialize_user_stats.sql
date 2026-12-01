-- Compatibility marker only.
-- The old materialized view aggregates legacy columns (bookings.status,
-- trips.status, notifications.read_at) and contains cross-user profile and
-- wallet data. It is not used by the current application and is replaced by
-- explicit user-scoped queries. 20261102000000 removes the legacy views.
DO $migration$
BEGIN
  RAISE NOTICE 'Legacy v_user_stats materialization is retired; no cross-user stats view is created.';
END
$migration$;
