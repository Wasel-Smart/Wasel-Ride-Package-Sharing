-- Migration: 20261201090000_schedule_outbox_worker.sql
-- Schedules the transactional-outbox drain.
--
-- Why: event_outbox rows are only delivered when outbox-worker is invoked, and
-- nothing in the repo invoked it (the only pg_cron job was the rate-limit
-- cleanup). Without a schedule, rides.requested / packages.created /
-- payments.* events sit in the outbox forever and downstream workers
-- (matching-worker, package-service, make-server) never run.
--
-- Secrets are NOT stored in this file. The job reads them from Supabase Vault
-- at call time, so rotating them needs no migration. Create them once per
-- project (SQL editor, as postgres):
--
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/outbox-worker', 'outbox_worker_url');
--   select vault.create_secret('<same value as the OUTBOX_WORKER_SECRET function secret>',      'outbox_worker_secret');
--   select vault.create_secret('<project anon key>',                                            'edge_gateway_jwt');
--
-- outbox-worker has verify_jwt = true (supabase/config.toml), so the request
-- needs a valid Supabase JWT (the anon key is enough) AND the
-- x-outbox-worker-secret header the handler checks in constant time.
--
-- Safe by design: if pg_cron, pg_net or any vault secret is missing, the
-- migration schedules nothing and says so, instead of failing the deploy.
-- Re-running is idempotent.

CREATE OR REPLACE FUNCTION public.invoke_outbox_worker()
RETURNS bigint
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, vault, net
AS $$
DECLARE
  v_url    text;
  v_secret text;
  v_jwt    text;
  v_req_id bigint;
BEGIN
  SELECT decrypted_secret INTO v_url    FROM vault.decrypted_secrets WHERE name = 'outbox_worker_url'    LIMIT 1;
  SELECT decrypted_secret INTO v_secret FROM vault.decrypted_secrets WHERE name = 'outbox_worker_secret' LIMIT 1;
  SELECT decrypted_secret INTO v_jwt    FROM vault.decrypted_secrets WHERE name = 'edge_gateway_jwt'     LIMIT 1;

  IF v_url IS NULL OR v_secret IS NULL OR v_jwt IS NULL THEN
    RAISE WARNING 'invoke_outbox_worker: vault secrets outbox_worker_url / outbox_worker_secret / edge_gateway_jwt are not all set; skipping';
    RETURN NULL;
  END IF;

  SELECT net.http_post(
    url                  := v_url,
    headers              := jsonb_build_object(
                              'Content-Type', 'application/json',
                              'Authorization', 'Bearer ' || v_jwt,
                              'x-outbox-worker-secret', v_secret
                            ),
    body                 := '{}'::jsonb,
    timeout_milliseconds := 20000
  ) INTO v_req_id;

  RETURN v_req_id;
END;
$$;

REVOKE ALL ON FUNCTION public.invoke_outbox_worker() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.invoke_outbox_worker() TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     OR NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    RAISE NOTICE 'pg_cron and/or pg_net not enabled; outbox-worker is NOT scheduled.';
    RAISE NOTICE 'Enable both under Database > Extensions, then re-run this migration''s cron.schedule call.';
    RETURN;
  END IF;

  BEGIN
    PERFORM cron.unschedule('drain-event-outbox');
  EXCEPTION WHEN OTHERS THEN
    NULL; -- job did not exist yet
  END;

  -- Every minute; the worker claims up to 50 rows per call with claim tokens, so
  -- overlapping invocations cannot double-process a row.
  PERFORM cron.schedule(
    'drain-event-outbox',
    '* * * * *',
    'SELECT public.invoke_outbox_worker()'
  );

  RAISE NOTICE 'pg_cron job "drain-event-outbox" scheduled (every minute).';
END;
$$;
