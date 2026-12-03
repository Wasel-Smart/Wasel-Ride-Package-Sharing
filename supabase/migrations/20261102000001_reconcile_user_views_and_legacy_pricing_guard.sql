-- Idempotent follow-up for installations that already recorded the original
-- 20261102000000 migration before its view replacement was made type-aware.

BEGIN;

DROP TRIGGER IF EXISTS a_bookings_pricing_guard ON public.bookings;
DROP FUNCTION IF EXISTS public.guard_booking_pricing();

DROP VIEW IF EXISTS public.v_user_bookings;
CREATE VIEW public.v_user_bookings
  WITH (security_invoker = true)
AS
  SELECT b.*
  FROM public.bookings b
  WHERE b.passenger_id = auth.uid();

DO $$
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
$$;

CREATE VIEW public.v_user_stats
  WITH (security_invoker = true)
AS
  SELECT p.*
  FROM public.profiles p
  WHERE p.id = auth.uid();

REVOKE ALL ON public.v_user_bookings FROM PUBLIC, anon;
REVOKE ALL ON public.v_user_stats FROM PUBLIC, anon;
GRANT SELECT ON public.v_user_bookings TO authenticated;
GRANT SELECT ON public.v_user_stats TO authenticated;

COMMIT;
