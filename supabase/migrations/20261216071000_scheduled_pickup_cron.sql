-- Migration: scheduled_pickup_cron
-- Creates a pg_cron job that fires the scheduled-pickup dispatcher endpoint
-- every minute so users get a push notification when their ride time arrives.
--
-- Prerequisites:
--   • pg_cron extension must be enabled in the Supabase project
--     (Database → Extensions → pg_cron)
--   • COMMUNICATION_WORKER_SECRET edge secret must be set
--   • SUPABASE_URL and SUPABASE_ANON_KEY must be available to pg_cron
--     (they are set automatically in Supabase-hosted projects)
--
-- The endpoint POST /scheduled-pickups/dispatch:
--   1. Fetches pickups where status = 'scheduled' AND scheduled_at <= NOW()
--   2. Updates each to status = 'active'
--   3. Dispatches a push notification to the user via Expo Push API

BEGIN;

-- Enable pg_cron if not already enabled (safe to run multiple times)
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;
GRANT USAGE ON SCHEMA cron TO postgres;

-- Remove any previous version of this job to allow idempotent re-runs
SELECT cron.unschedule('dispatch-scheduled-pickups')
  WHERE EXISTS (
    SELECT 1 FROM cron.job WHERE jobname = 'dispatch-scheduled-pickups'
  );

-- Schedule: every minute
-- Uses pg_net (available in Supabase) to call our edge function endpoint.
-- The worker secret is read from a Supabase vault secret or env variable.
SELECT cron.schedule(
  'dispatch-scheduled-pickups',
  '* * * * *',
  $$
    SELECT net.http_post(
      url := current_setting('app.settings.supabase_functions_url', true)
              || '/make-server-0b1f4071/scheduled-pickups/dispatch',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-communication-worker-secret',
          current_setting('app.settings.communication_worker_secret', true)
      ),
      body := '{}'::jsonb
    );
  $$
);

COMMENT ON EXTENSION pg_cron IS
  'Scheduled pickup dispatcher: fires POST /scheduled-pickups/dispatch every minute';

COMMIT;
