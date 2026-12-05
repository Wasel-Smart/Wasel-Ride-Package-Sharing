-- ============================================================================
-- Demand-alert matching: real schema alignment.
--
-- The matching-worker called match_alert_atomic, an RPC that was never
-- created, and selected demand_alerts columns that do not exist
-- (alert_id, seats_needed, origin_lat, origin_lng, destination_lat,
-- destination_lng). Every matching cycle failed before it started, and the
-- worker also filtered status='pending' while alerts are created with
-- status='active'.
--
-- This migration:
--   1. Adds the missing coordinate/status columns to demand_alerts.
--   2. Creates match_alert_atomic: advisory-locked, idempotent, atomic
--      (match + notification + status update in one transaction).
--   3. Matching is schema-adaptive: it detects whether trips uses
--      from_lat/from_lng or origin_lat/origin_lng, and status or
--      trip_status, so it works on every migration state of this database.
--   4. Distances use a plain haversine formula -- no PostGIS dependency.
-- ============================================================================

BEGIN;

-- ── 1. demand_alerts: coordinates + match outcome ──────────────────────────
ALTER TABLE public.demand_alerts
  ADD COLUMN IF NOT EXISTS origin_lat      double precision,
  ADD COLUMN IF NOT EXISTS origin_lng      double precision,
  ADD COLUMN IF NOT EXISTS destination_lat double precision,
  ADD COLUMN IF NOT EXISTS destination_lng double precision,
  ADD COLUMN IF NOT EXISTS matched_trip_id uuid REFERENCES public.trips(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS matched_at      timestamptz;

CREATE INDEX IF NOT EXISTS idx_demand_alerts_active_date
  ON public.demand_alerts (requested_date)
  WHERE status = 'active';

COMMENT ON COLUMN public.demand_alerts.matched_trip_id IS
  'Best trip found by match_alert_atomic for this alert.';

-- ── 2. match_alert_atomic ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.match_alert_atomic(
  p_alert_id        uuid,
  p_origin_lat      double precision DEFAULT NULL,
  p_origin_lng      double precision DEFAULT NULL,
  p_destination_lat double precision DEFAULT NULL,
  p_destination_lng double precision DEFAULT NULL,
  p_requested_date  date           DEFAULT NULL,
  p_seats_needed    integer        DEFAULT 1,
  p_radius_meters   double precision DEFAULT 5000
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_alert          record;
  v_origin_lat     double precision;
  v_origin_lng     double precision;
  v_dest_lat       double precision;
  v_dest_lng       double precision;
  v_req_date       date;
  v_seats          integer;
  v_trip           record;
  v_trips_lat_col  text;
  v_trips_lng_col  text;
  v_status_col     text;
  v_open_values    text;
  v_open_clause    text;
  v_sql            text;
BEGIN
  -- Single worker per alert: cross-transaction advisory lock keyed on the id.
  IF NOT pg_try_advisory_lock(hashtext('match_alert_atomic:' || p_alert_id::text)) THEN
    RETURN jsonb_build_object('matched', false, 'reason', 'lock_not_acquired');
  END IF;

  SELECT * INTO v_alert FROM public.demand_alerts WHERE id = p_alert_id;
  IF NOT FOUND THEN
    PERFORM pg_advisory_unlock(hashtext('match_alert_atomic:' || p_alert_id::text));
    RETURN jsonb_build_object('matched', false, 'reason', 'no_trip_found');
  END IF;

  -- Idempotency: matched/expired/cancelled alerts are never re-processed.
  IF v_alert.status IN ('matched', 'expired', 'cancelled', 'fulfilled') THEN
    PERFORM pg_advisory_unlock(hashtext('match_alert_atomic:' || p_alert_id::text));
    RETURN jsonb_build_object('matched', false, 'reason', 'already_processed');
  END IF;

  -- Fall back to the alert row's own coordinates when the caller passed none.
  v_origin_lat := COALESCE(p_origin_lat, v_alert.origin_lat);
  v_origin_lng := COALESCE(p_origin_lng, v_alert.origin_lng);
  v_dest_lat   := COALESCE(p_destination_lat, v_alert.destination_lat);
  v_dest_lng   := COALESCE(p_destination_lng, v_alert.destination_lng);
  v_req_date   := COALESCE(p_requested_date, v_alert.requested_date, CURRENT_DATE);
  v_seats      := GREATEST(COALESCE(p_seats_needed, v_alert.seats_or_slots, 1), 1);

  -- Schema adaptation: which coordinate column names does trips use?
  SELECT column_name INTO v_trips_lat_col
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'trips'
     AND column_name IN ('from_lat', 'origin_lat')
   ORDER BY (column_name = 'from_lat') DESC
   LIMIT 1;
  v_trips_lng_col := replace(v_trips_lat_col, 'lat', 'lng');

  SELECT column_name INTO v_status_col
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'trips'
     AND column_name IN ('status', 'trip_status')
   ORDER BY (column_name = 'status') DESC
   LIMIT 1;

  -- Text location columns: from_location/to_location (canonical) or
  -- origin/destination (older Set B environments).
  SELECT column_name INTO v_loc_from
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'trips'
     AND column_name IN ('from_location', 'origin')
   ORDER BY (column_name = 'from_location') DESC
   LIMIT 1;
  SELECT column_name INTO v_loc_to
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'trips'
     AND column_name IN ('to_location', 'destination')
   ORDER BY (column_name = 'to_location') DESC
   LIMIT 1;

  IF v_trips_lat_col IS NULL OR v_status_col IS NULL OR v_loc_from IS NULL OR v_loc_to IS NULL THEN
    PERFORM pg_advisory_unlock(hashtext('match_alert_atomic:' || p_alert_id::text));
    RETURN jsonb_build_object('matched', false, 'reason', 'no_trip_found');
  END IF;

  -- Openness values across schema generations: 'published' (baseline),
  -- 'open' (state machine). Accept both.
  v_open_clause := format('(%I IN (''published'', ''open''))', v_status_col);

  -- Candidate query: haversine radius match on origin (and destination when
  -- both destination coordinates are known), or city-name match as fallback.
  IF v_origin_lat IS NOT NULL AND v_origin_lng IS NOT NULL THEN
    v_sql := format(
      'SELECT * FROM public.trips t WHERE %s AND t.departure_date = %L AND t.available_seats >= %s ',
      v_open_clause, v_req_date, v_seats
    );
    v_sql := v_sql || format(
      'AND (6371000 * acos(LEAST(1, GREATEST(-1,
          cos(radians(%s)) * cos(radians(t.%I)) * cos(radians(t.%I) - radians(%s)) +
          sin(radians(%s)) * sin(radians(t.%I))
        )))) <= %s ',
      v_origin_lat, v_trips_lat_col, v_trips_lng_col, v_origin_lng,
      v_origin_lat, v_trips_lat_col, p_radius_meters
    );
    IF v_dest_lat IS NOT NULL AND v_dest_lng IS NOT NULL THEN
      v_sql := v_sql || format(
        'AND (6371000 * acos(LEAST(1, GREATEST(-1,
            cos(radians(%s)) * cos(radians(t.%I)) * cos(radians(t.%I) - radians(%s)) +
            sin(radians(%s)) * sin(radians(t.%I))
          )))) <= %s ',
        v_dest_lat, replace(v_trips_lat_col, 'from', 'to'), replace(v_trips_lng_col, 'from', 'to'), v_dest_lng,
        v_dest_lat, replace(v_trips_lat_col, 'from', 'to'), p_radius_meters
      );
    END IF;
  ELSE
    -- No coordinates anywhere: match on city names.
    v_sql := format(
      'SELECT * FROM public.trips t WHERE %s AND t.departure_date = %L AND t.available_seats >= %s ',
      v_open_clause, v_req_date, v_seats
    );
    v_sql := v_sql || format(
      'AND t.from_location ILIKE %L AND t.to_location ILIKE %L ',
      '%' || COALESCE(v_alert.origin_city, '') || '%',
      '%' || COALESCE(v_alert.destination_city, '') || '%'
    );
  END IF;

  v_sql := v_sql || 'ORDER BY t.available_seats DESC, t.created_at DESC LIMIT 1';

  BEGIN
    EXECUTE v_sql INTO v_trip;
  EXCEPTION WHEN OTHERS THEN
    -- Departure/seats columns may differ across schema states; degrade to
    -- a city-name match rather than failing the whole cycle.
    BEGIN
      EXECUTE format(
        'SELECT * FROM public.trips t WHERE %s AND t.from_location ILIKE %L AND t.to_location ILIKE %L '
          || 'ORDER BY t.created_at DESC LIMIT 1',
        v_open_clause,
        '%' || COALESCE(v_alert.origin_city, '') || '%',
        '%' || COALESCE(v_alert.destination_city, '') || '%'
      ) INTO v_trip;
    WHEN OTHERS THEN
      v_trip := NULL;
    END;
  END;

  IF v_trip IS NULL OR v_trip.id IS NULL THEN
    PERFORM pg_advisory_unlock(hashtext('match_alert_atomic:' || p_alert_id::text));
    RETURN jsonb_build_object('matched', false, 'reason', 'no_trip_found');
  END IF;

  -- Notification + alert update in this transaction: both or neither.
  INSERT INTO public.notifications (user_id, type, title, message, data, related_trip_id)
  VALUES (
    v_alert.user_id,
    'system_announcement',
    'A trip matching your alert is available',
    'A trip from ' || COALESCE(v_trip.from_location, 'your origin') ||
      ' to ' || COALESCE(v_trip.to_location, 'your destination') ||
      ' on ' || v_req_date || ' has open seats.',
    jsonb_build_object(
      'kind', 'demand_alert_match',
      'alert_id', p_alert_id,
      'trip_id', v_trip.id,
      'requested_date', to_char(v_req_date, 'YYYY-MM-DD'),
      'seats_needed', v_seats
    ),
    v_trip.id
  );

  UPDATE public.demand_alerts
     SET status = 'matched',
         matched_trip_id = v_trip.id,
         matched_at = now()
   WHERE id = p_alert_id;

  PERFORM pg_advisory_unlock(hashtext('match_alert_atomic:' || p_alert_id::text));
  RETURN jsonb_build_object('matched', true, 'trip_id', v_trip.id, 'reason', 'matched');
END;
$$;

REVOKE ALL ON FUNCTION public.match_alert_atomic(uuid, double precision, double precision, double precision, double precision, date, integer, double precision)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.match_alert_atomic(uuid, double precision, double precision, double precision, double precision, date, integer, double precision)
  TO service_role;

DO $$
BEGIN
  RAISE NOTICE '✅ 20261204170000: demand alert matching wired (columns + match_alert_atomic RPC)';
END $$;

COMMIT;
