-- Schedule the trip search cache only after the materialized view exists.
-- This is intentionally separate from the earlier normalization migration:
-- the view is created by 20261216100000_security_advisor_hardening.sql.

DO $trip_cache_schedule$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     AND to_regclass('public.trip_search_cache') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM cron.job
      WHERE jobname = 'refresh-trip-search-cache'
    ) THEN
      PERFORM cron.unschedule('refresh-trip-search-cache');
    END IF;

    PERFORM cron.schedule(
      'refresh-trip-search-cache',
      '*/5 * * * *',
      'REFRESH MATERIALIZED VIEW CONCURRENTLY public.trip_search_cache'
    );
  END IF;
END
$trip_cache_schedule$;
