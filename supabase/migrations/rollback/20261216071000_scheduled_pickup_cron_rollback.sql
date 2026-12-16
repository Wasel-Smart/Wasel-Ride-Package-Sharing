-- Rollback: scheduled_pickup_cron
-- Removes the pg_cron dispatch job. Does NOT drop the pg_cron extension
-- as other jobs may depend on it.

SELECT cron.unschedule('dispatch-scheduled-pickups')
  WHERE EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'dispatch-scheduled-pickups'
  );
