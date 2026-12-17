-- Compatibility marker only.
--
-- The original materialized-view implementation was incompatible with the
-- canonical operating model introduced by 20260327090000:
--   * bookings exposes booking_status, not the legacy status column;
--   * trips exposes trip_status, not the legacy status column;
--   * bookings.passenger_id and trips.driver_id reference canonical users and
--     drivers, not the legacy profiles table.
--
-- More importantly, a materialized view does not enforce the underlying
-- tables' RLS policies. 20261102000000_schema_hygiene_completeness.sql
-- deliberately restores v_user_stats as a SECURITY INVOKER view.
--
-- Keep this timestamp in the migration sequence for compatibility with
-- environments that have already recorded the version. Do not mutate the
-- legacy view here; the later security migration owns its replacement.
DO $$
BEGIN
  RAISE NOTICE
    '20261019000000: skipped obsolete v_user_stats materialization; '
    'the canonical SECURITY INVOKER view is installed by 20261102000000.';
END
$$;
