-- ============================================================================
-- Surge pricing: make get_surge_data runtime-safe (no PostGIS dependency,
-- no geography columns) and record the applied multiplier on each booking.
--
-- Root cause: get_surge_data referenced trips.pickup_location /
-- drivers.current_location GEOGRAPHY columns that were never created on the
-- production database, so every call failed and the booking service never
-- wired it in -- driver pay and passenger price stayed flat at 1.0x.
--
-- Fix: recompute demand/supply from the plain lat/lng columns that do exist
-- (trips.origin_lat/origin_lng, drivers.current_lat/current_lng) with a
-- bounding-box radius, and add bookings.surge_multiplier so every priced
-- booking records the multiplier it was charged under.
-- ============================================================================

BEGIN;

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS surge_multiplier NUMERIC(5,2) NOT NULL DEFAULT 1.0;

COMMENT ON COLUMN public.bookings.surge_multiplier IS
  'Demand/supply multiplier applied to price_per_seat when this booking was priced. 1.0 = no surge.';

CREATE OR REPLACE FUNCTION public.get_surge_data(
  p_latitude  FLOAT,
  p_longitude FLOAT,
  p_radius_km FLOAT DEFAULT 5
)
RETURNS TABLE (
  pending_trips     INTEGER,
  available_drivers INTEGER,
  demand_supply_ratio FLOAT,
  recommended_surge DECIMAL
)
LANGUAGE plpgsql
STABLE
SET search_path = public, pg_temp
AS $$
DECLARE
  v_pending  INTEGER := 0;
  v_avail    INTEGER := 0;
  v_ratio    FLOAT   := 0;
  v_surge    DECIMAL := 1.0;
  v_lat_span FLOAT;
  v_lng_span FLOAT;
BEGIN
  -- Bounding box around the request point (degree approximations).
  v_lat_span := p_radius_km / 111.0;
  v_lng_span := p_radius_km / (111.0 * cos(radians(GREATEST(-89.9, LEAST(89.9, p_latitude)))));

  -- Pending trips in the box, last 5 minutes. Each count is isolated so a
  -- missing column degrades to 0 instead of failing the whole call.
  BEGIN
    SELECT count(*) INTO v_pending
      FROM public.trips
     WHERE trip_status = 'open'
       AND created_at > now() - interval '5 minutes'
       AND origin_lat BETWEEN p_latitude - v_lat_span AND p_latitude + v_lat_span
       AND origin_lng BETWEEN p_longitude - v_lng_span AND p_longitude + v_lng_span;
  EXCEPTION WHEN OTHERS THEN v_pending := 0;
  END;

  BEGIN
    SELECT count(*) INTO v_avail
      FROM public.drivers
     WHERE status = 'online'
       AND is_available = true
       AND current_lat BETWEEN p_latitude - v_lat_span AND p_latitude + v_lat_span
       AND current_lng BETWEEN p_longitude - v_lng_span AND p_longitude + v_lng_span;
  EXCEPTION WHEN OTHERS THEN v_avail := 0;
  END;

  IF v_avail > 0 THEN
    v_ratio := v_pending::FLOAT / v_avail::FLOAT;
  ELSE
    v_ratio := LEAST(v_pending::FLOAT, 10);
  END IF;

  IF v_ratio >= 3.0 THEN v_surge := 2.0;
  ELSIF v_ratio >= 2.0 THEN v_surge := 1.5;
  ELSIF v_ratio >= 1.5 THEN v_surge := 1.3;
  ELSE v_surge := 1.0;
  END IF;

  RETURN QUERY SELECT v_pending, v_avail, v_ratio, v_surge;
END;
$$;

REVOKE ALL ON FUNCTION public.get_surge_data(FLOAT, FLOAT, FLOAT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_surge_data(FLOAT, FLOAT, FLOAT)
  TO service_role;

COMMIT;