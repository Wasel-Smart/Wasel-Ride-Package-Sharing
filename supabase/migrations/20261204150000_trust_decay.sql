-- ============================================================================
-- Trust score decay: scores must age when a user goes inactive.
--
-- Root cause: trust_score was write-only -- earned up by completed trips and
-- ratings, never decayed -- so a user who built 4.8 and vanished keeps it
-- forever. Trust decisions (rides, packages, escalation) read a stale number.
--
-- Fix: app_decay_trust_scores() decays every inactive user's trust_score
-- toward the 3.0 baseline, 0.05 per full 30-day period of inactivity
-- (measured from users.updated_at, which every profile/trust write bumps).
-- Idempotent per day: an internal kv marker makes repeated calls free.
-- pg_cron, when installed, runs it nightly; otherwise the trust-service
-- fires it opportunistically on status reads.
-- ============================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.system_kv (
  key        text PRIMARY KEY,
  value      jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);
ALTER TABLE public.system_kv ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.system_kv FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.app_decay_trust_scores()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_rows      integer := 0;
  v_last_run  timestamptz;
  v_baseline  numeric  := 3.0;
  v_step      numeric  := 0.05;
BEGIN
  -- At most one decay pass per day no matter how often this is called.
  SELECT (value->>'at')::timestamptz INTO v_last_run
    FROM public.system_kv WHERE key = 'trust_decay';
  IF v_last_run IS NOT NULL AND v_last_run > now() - interval '24 hours' THEN
    RETURN 0;
  END IF;

  -- One UPDATE for all decayable users: distance above baseline, scaled by
  -- the number of complete 30-day inactive periods, floored at baseline.
  WITH decayed AS (
    SELECT id,
           GREATEST(
             v_baseline,
             trust_score - v_step * FLOOR(EXTRACT(EPOCH FROM (now() - updated_at)) / 2592000)
           ) AS new_score
      FROM public.users
     WHERE trust_score > v_baseline
       AND updated_at < now() - interval '30 days'
  )
  UPDATE public.users u
     SET trust_score = d.new_score
    FROM decayed d
   WHERE u.id = d.id
     AND u.trust_score <> d.new_score;

  GET DIAGNOSTICS v_rows = ROW_COUNT;

  INSERT INTO public.system_kv (key, value, updated_at)
  VALUES ('trust_decay', jsonb_build_object('at', now(), 'rows', v_rows), now())
  ON CONFLICT (key) DO UPDATE
    SET value = jsonb_build_object('at', now(), 'rows', v_rows), updated_at = now();

  RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.app_decay_trust_scores() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_decay_trust_scores() TO service_role;

-- Nightly schedule when pg_cron is available; harmless no-op otherwise.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'wasel-trust-decay-nightly',
      '17 3 * * *',
      $job$SELECT public.app_decay_trust_scores();$job$
    );
  END IF;
EXCEPTION WHEN OTHERS THEN NULL;
END $$;

COMMIT;