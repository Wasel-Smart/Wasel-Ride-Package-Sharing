-- Idempotent follow-up for installations that already recorded the original
-- 20261102000000 migration before its view cleanup was made materialized-view
-- aware. The unused legacy views have no application references and are removed.

BEGIN;

DROP TRIGGER IF EXISTS a_bookings_pricing_guard ON public.bookings;
DROP FUNCTION IF EXISTS public.guard_booking_pricing();

DROP VIEW IF EXISTS public.v_user_bookings;

DO $block$
DECLARE
  existing_kind "char";
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    EXECUTE 'SELECT cron.unschedule($1)' USING 'refresh-v-user-stats';
  END IF;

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
END;
$block$;

COMMIT;
