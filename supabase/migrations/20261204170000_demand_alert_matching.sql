-- ============================================================================
-- Demand-alert matching: align the table and matcher with the canonical
-- public.trips contract (trip_id, origin_city, destination_city, trip_status).
--
-- The previous version referenced trips.id/from_location/from_lat and
-- demand_alerts.alert_id/seats_needed, none of which are canonical columns.
-- This migration is additive for installations that already have demand_alerts
-- and creates the table on clean databases where its earlier migration is
-- absent. Matching is city/date based because canonical trips do not require
-- coordinate columns.
-- ============================================================================

BEGIN;

-- ── 1. Demand alerts table and runtime columns ───────────────────────────────
CREATE TABLE IF NOT EXISTS public.demand_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  origin_city text NOT NULL,
  destination_city text NOT NULL,
  service_type text NOT NULL DEFAULT 'ride',
  requested_date date NOT NULL,
  seats_or_slots integer NOT NULL DEFAULT 1 CHECK (seats_or_slots > 0),
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.demand_alerts
  ADD COLUMN IF NOT EXISTS id uuid,
  ADD COLUMN IF NOT EXISTS user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS origin_city text,
  ADD COLUMN IF NOT EXISTS destination_city text,
  ADD COLUMN IF NOT EXISTS service_type text NOT NULL DEFAULT 'ride',
  ADD COLUMN IF NOT EXISTS requested_date date,
  ADD COLUMN IF NOT EXISTS seats_or_slots integer NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  ADD COLUMN IF NOT EXISTS origin_lat double precision,
  ADD COLUMN IF NOT EXISTS origin_lng double precision,
  ADD COLUMN IF NOT EXISTS destination_lat double precision,
  ADD COLUMN IF NOT EXISTS destination_lng double precision,
  ADD COLUMN IF NOT EXISTS matched_trip_id uuid,
  ADD COLUMN IF NOT EXISTS matched_at timestamptz;

ALTER TABLE public.demand_alerts
  ALTER COLUMN id SET DEFAULT gen_random_uuid();

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'demand_alerts'
       AND column_name = 'alert_id'
  ) THEN
    EXECUTE 'UPDATE public.demand_alerts SET id = alert_id WHERE id IS NULL';
  END IF;
END $$;

UPDATE public.demand_alerts SET id = gen_random_uuid() WHERE id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_demand_alerts_id_unique
  ON public.demand_alerts (id);

-- Keep matched_trip_id as a soft reference here: some production databases
-- receive trip_id in the later 20261214 canonical-column backfill migration.
CREATE INDEX IF NOT EXISTS idx_demand_alerts_active_date
  ON public.demand_alerts (requested_date, created_at)
  WHERE status = 'active';

CREATE INDEX IF NOT EXISTS idx_demand_alerts_user_created
  ON public.demand_alerts (user_id, created_at DESC);

ALTER TABLE public.demand_alerts ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'demand_alerts'
       AND policyname = 'demand_alerts_select_own'
  ) THEN
    CREATE POLICY demand_alerts_select_own ON public.demand_alerts
      FOR SELECT TO authenticated USING (user_id = auth.uid());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'demand_alerts'
       AND policyname = 'demand_alerts_insert_own'
  ) THEN
    CREATE POLICY demand_alerts_insert_own ON public.demand_alerts
      FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
     WHERE schemaname = 'public'
       AND tablename = 'demand_alerts'
       AND policyname = 'demand_alerts_update_own'
  ) THEN
    CREATE POLICY demand_alerts_update_own ON public.demand_alerts
      FOR UPDATE TO authenticated
      USING (user_id = auth.uid())
      WITH CHECK (user_id = auth.uid());
  END IF;
END $$;

GRANT SELECT, INSERT, UPDATE ON public.demand_alerts TO authenticated;
GRANT ALL ON public.demand_alerts TO service_role;

COMMENT ON COLUMN public.demand_alerts.matched_trip_id IS
  'Canonical public.trips.trip_id selected by match_alert_atomic.';

-- ── 2. Atomic city/date matching RPC ────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.match_alert_atomic(
  p_alert_id        uuid,
  p_origin_lat      double precision DEFAULT NULL,
  p_origin_lng      double precision DEFAULT NULL,
  p_destination_lat double precision DEFAULT NULL,
  p_destination_lng double precision DEFAULT NULL,
  p_requested_date  date DEFAULT NULL,
  p_seats_needed    integer DEFAULT 1,
  p_radius_meters   double precision DEFAULT 5000
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_alert public.demand_alerts%ROWTYPE;
  v_trip public.trips%ROWTYPE;
  v_requested_date date;
  v_seats integer;
BEGIN
  -- Transaction-scoped advisory lock prevents duplicate matching attempts.
  IF NOT pg_try_advisory_xact_lock(hashtext('match_alert_atomic:' || p_alert_id::text)) THEN
    RETURN jsonb_build_object('matched', false, 'reason', 'lock_not_acquired');
  END IF;

  SELECT *
    INTO v_alert
    FROM public.demand_alerts
   WHERE id = p_alert_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('matched', false, 'reason', 'no_alert_found');
  END IF;

  IF v_alert.status NOT IN ('active', 'pending') THEN
    RETURN jsonb_build_object('matched', false, 'reason', 'already_processed');
  END IF;

  v_requested_date := COALESCE(p_requested_date, v_alert.requested_date, CURRENT_DATE);
  v_seats := GREATEST(COALESCE(p_seats_needed, v_alert.seats_or_slots, 1), 1);

  IF NULLIF(trim(v_alert.origin_city), '') IS NULL
     OR NULLIF(trim(v_alert.destination_city), '') IS NULL THEN
    RETURN jsonb_build_object('matched', false, 'reason', 'missing_route');
  END IF;

  -- Canonical trips are city-based; do not query legacy coordinate aliases.
  SELECT t.*
    INTO v_trip
    FROM public.trips t
   WHERE t.trip_status IN ('open', 'booked', 'in_progress')
     AND (t.departure_time AT TIME ZONE 'Asia/Amman')::date = v_requested_date
     AND t.available_seats >= v_seats
     AND lower(trim(t.origin_city)) = lower(trim(v_alert.origin_city))
     AND lower(trim(t.destination_city)) = lower(trim(v_alert.destination_city))
   ORDER BY t.available_seats DESC, t.created_at DESC
   LIMIT 1
   FOR UPDATE SKIP LOCKED;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('matched', false, 'reason', 'no_trip_found');
  END IF;

  -- Notification and alert transition are in the same transaction.
  INSERT INTO public.notifications (user_id, type, title, message, data)
  VALUES (
    v_alert.user_id,
    'system_announcement',
    'A trip matching your alert is available',
    'A trip from ' || v_trip.origin_city || ' to ' || v_trip.destination_city ||
      ' on ' || v_requested_date || ' has open seats.',
    jsonb_build_object(
      'kind', 'demand_alert_match',
      'alert_id', p_alert_id,
      'trip_id', v_trip.trip_id,
      'requested_date', to_char(v_requested_date, 'YYYY-MM-DD'),
      'seats_needed', v_seats
    )
  );

  UPDATE public.demand_alerts
     SET status = 'matched',
         matched_trip_id = v_trip.trip_id,
         matched_at = now()
   WHERE id = p_alert_id;

  RETURN jsonb_build_object(
    'matched', true,
    'trip_id', v_trip.trip_id,
    'reason', 'matched'
  );
END;
$$;

REVOKE ALL ON FUNCTION public.match_alert_atomic(uuid, double precision, double precision, double precision, double precision, date, integer, double precision)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_alert_atomic(uuid, double precision, double precision, double precision, double precision, date, integer, double precision)
  TO service_role;

DO $$
BEGIN
  RAISE NOTICE '20261204170000: demand alerts aligned with canonical trip and alert keys';
END $$;

COMMIT;
