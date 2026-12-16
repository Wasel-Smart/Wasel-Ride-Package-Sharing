-- ============================================================================
-- TRIPS COLUMN NORMALIZATION & SCHEMA HYGIENE
-- Migration: 20261101000000_trips_column_normalization.sql
--
-- Problems addressed:
--   1. trips table has three overlapping coordinate column sets accumulated
--      across migration passes:
--        Set A (baseline):  from_lat/from_lng, to_lat/to_lng
--        Set B (production_schema): origin_lat/origin_lng, destination_lat/destination_lng
--        Set C (wasel_complete_schema): pickup_location GEOGRAPHY, dropoff_location GEOGRAPHY
--      The canonical runtime uses Set A + the GEOGRAPHY columns derived from
--      them via trigger. Sets B are aliases that duplicate Set A with different
--      names; they are populated by the same trigger and never read by any
--      handler. Removing them shrinks the row width, eliminates confusion, and
--      prevents future code from accidentally writing to the wrong column.
--
--   2. trip_search_cache MATERIALIZED VIEW refresh was commented out in the
--      baseline migration, leaving the cache permanently stale.
--
--   3. The broad GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA
--      public TO authenticated issued in 20260223000000 (embedded in baseline)
--      is still in effect. Later migrations revoke specific tables but the
--      catch-all remains for any table created before those revocations. This
--      migration replaces it with explicit per-table grants so new tables are
--      denied by default (fail-closed).
--
--   4. High-volume append-only tables (notifications, analytics_events,
--      api_logs, error_logs) have no created_at range index suitable for
--      future time-based partitioning or efficient retention deletes.
--
-- Rollback: supabase/migrations/rollback/20261101000000_trips_column_normalization_rollback.sql
-- ============================================================================

BEGIN;

-- ── 1. Ensure canonical coordinate columns exist before normalizing ──────────
-- The 20260327090000 operating-model migration can create trips with
-- trip_id/driver_id/origin_city/destination_city but without the legacy
-- coordinate pair. Later runtime code and the geography trigger still depend
-- on the canonical from/to coordinate pair. Add these columns as nullable:
-- this is metadata-only, preserves existing rows, and does not invent locations.
ALTER TABLE public.trips
  ADD COLUMN IF NOT EXISTS from_location text,
  ADD COLUMN IF NOT EXISTS to_location text,
  ADD COLUMN IF NOT EXISTS from_lat numeric(10,8),
  ADD COLUMN IF NOT EXISTS from_lng numeric(11,8),
  ADD COLUMN IF NOT EXISTS to_lat numeric(10,8),
  ADD COLUMN IF NOT EXISTS to_lng numeric(11,8),
  ADD COLUMN IF NOT EXISTS from_location_geom geography(Point, 4326),
  ADD COLUMN IF NOT EXISTS to_location_geom geography(Point, 4326);

-- Preserve coordinates when upgrading a database that already stores pickup
-- and dropoff as PostGIS geography values. Only fill missing coordinate values.
DO $coordinate_backfill$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'trips'
      AND column_name = 'pickup_location' AND udt_name = 'geography'
  ) THEN
    EXECUTE $backfill$
      UPDATE public.trips
      SET from_lat = COALESCE(from_lat, ST_Y(pickup_location::geometry)),
          from_lng = COALESCE(from_lng, ST_X(pickup_location::geometry))
      WHERE pickup_location IS NOT NULL
        AND (from_lat IS NULL OR from_lng IS NULL)
    $backfill$;
  END IF;

  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'trips'
      AND column_name = 'dropoff_location' AND udt_name = 'geography'
  ) THEN
    EXECUTE $backfill$
      UPDATE public.trips
      SET to_lat = COALESCE(to_lat, ST_Y(dropoff_location::geometry)),
          to_lng = COALESCE(to_lng, ST_X(dropoff_location::geometry))
      WHERE dropoff_location IS NOT NULL
        AND (to_lat IS NULL OR to_lng IS NULL)
    $backfill$;
  END IF;
END
$coordinate_backfill$;

-- Backfill only the new geography columns; never overwrite existing locations.
UPDATE public.trips
SET from_location_geom =
      ST_SetSRID(ST_MakePoint(from_lng, from_lat), 4326)::geography
WHERE from_location_geom IS NULL
  AND from_lat IS NOT NULL AND from_lng IS NOT NULL;

UPDATE public.trips
SET to_location_geom =
      ST_SetSRID(ST_MakePoint(to_lng, to_lat), 4326)::geography
WHERE to_location_geom IS NULL
  AND to_lat IS NOT NULL AND to_lng IS NOT NULL;

-- The newer operating-model table uses origin_city/destination_city,
-- while older installations use from_location/to_location. Normalize both
-- shapes into the canonical route labels before dropping any legacy aliases.
DO $trip_route_backfill$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='trips' AND column_name='origin_city') THEN
    EXECUTE 'UPDATE public.trips SET from_location = COALESCE(NULLIF(BTRIM(from_location), ''''), NULLIF(BTRIM(origin_city), '''')) WHERE origin_city IS NOT NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='trips' AND column_name='destination_city') THEN
    EXECUTE 'UPDATE public.trips SET to_location = COALESCE(NULLIF(BTRIM(to_location), ''''), NULLIF(BTRIM(destination_city), '''')) WHERE destination_city IS NOT NULL';
  END IF;
END $trip_route_backfill$;

-- Backfill legacy aliases before dropping them. Never overwrite canonical
-- values: old installations may have populated only the origin/destination
-- columns, and dropping those columns without this step would lose route data.
DO $trip_alias_backfill$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='trips' AND column_name='origin_lat') THEN
    EXECUTE 'UPDATE public.trips SET from_lat = COALESCE(from_lat, origin_lat) WHERE origin_lat IS NOT NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='trips' AND column_name='origin_lng') THEN
    EXECUTE 'UPDATE public.trips SET from_lng = COALESCE(from_lng, origin_lng) WHERE origin_lng IS NOT NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='trips' AND column_name='destination_lat') THEN
    EXECUTE 'UPDATE public.trips SET to_lat = COALESCE(to_lat, destination_lat) WHERE destination_lat IS NOT NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='trips' AND column_name='destination_lng') THEN
    EXECUTE 'UPDATE public.trips SET to_lng = COALESCE(to_lng, destination_lng) WHERE destination_lng IS NOT NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='trips' AND column_name='origin') THEN
    EXECUTE 'UPDATE public.trips SET from_location = COALESCE(NULLIF(BTRIM(from_location), ''''), NULLIF(BTRIM(origin), '''')) WHERE origin IS NOT NULL';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='trips' AND column_name='destination') THEN
    EXECUTE 'UPDATE public.trips SET to_location = COALESCE(NULLIF(BTRIM(to_location), ''''), NULLIF(BTRIM(destination), '''')) WHERE destination IS NOT NULL';
  END IF;
END $trip_alias_backfill$;

-- Do not silently publish trips without route labels after normalization.
DO $trip_route_validate$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.trips
    WHERE NULLIF(BTRIM(from_location), '') IS NULL
       OR NULLIF(BTRIM(to_location), '') IS NULL
  ) THEN
    RAISE EXCEPTION 'Trip route normalization found rows without canonical from_location/to_location values';
  END IF;
END $trip_route_validate$;

ALTER TABLE public.trips
  ALTER COLUMN from_location SET NOT NULL,
  ALTER COLUMN to_location SET NOT NULL;

-- Replace the legacy full-text index before dropping its source columns.
-- The old index depends on origin/destination and would otherwise block ALTER TABLE.
DROP INDEX IF EXISTS public.idx_trips_search_text;

-- ── 2. Drop redundant alias coordinate columns from trips ────────────────────
-- These columns duplicate from_lat/from_lng and to_lat/to_lng. The GEOGRAPHY
-- columns (from_location_geom / to_location_geom) are the canonical spatial
-- representation and are kept. The trigger update_trip_geography() already
-- derives them from from_lat/from_lng on every INSERT/UPDATE.

ALTER TABLE public.trips
  DROP COLUMN IF EXISTS origin_lat,
  DROP COLUMN IF EXISTS origin_lng,
  DROP COLUMN IF EXISTS destination_lat,
  DROP COLUMN IF EXISTS destination_lng;

-- Also drop the duplicate text aliases that shadow from_location/to_location.
-- origin/destination were added in 20260224000000 as aliases; the canonical
-- columns are from_location/to_location used by all handlers.
ALTER TABLE public.trips
  DROP COLUMN IF EXISTS origin,
  DROP COLUMN IF EXISTS destination;

-- Preserve full-text route search on the canonical route columns.
CREATE INDEX IF NOT EXISTS idx_trips_search_text
  ON public.trips USING gin (
    to_tsvector('english'::regconfig,
      COALESCE(from_location, ''::text) || ' '::text || COALESCE(to_location, ''::text))
  );

-- ── 3. Keep the GEOGRAPHY columns in sync ────────────────────────────────────
-- The trigger update_trip_geography() was defined in schema.sql but may not
-- exist on all environments. Re-create it idempotently so the GEOGRAPHY
-- columns are always derived from the canonical lat/lng pair.

CREATE OR REPLACE FUNCTION public.sync_trip_geography()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW.from_lat IS NOT NULL AND NEW.from_lng IS NOT NULL THEN
    NEW.from_location_geom :=
      ST_SetSRID(ST_MakePoint(NEW.from_lng, NEW.from_lat), 4326)::geography;
  END IF;
  IF NEW.to_lat IS NOT NULL AND NEW.to_lng IS NOT NULL THEN
    NEW.to_location_geom :=
      ST_SetSRID(ST_MakePoint(NEW.to_lng, NEW.to_lat), 4326)::geography;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_sync_trip_geography ON public.trips;
CREATE TRIGGER trg_sync_trip_geography
  BEFORE INSERT OR UPDATE OF from_lat, from_lng, to_lat, to_lng
  ON public.trips
  FOR EACH ROW EXECUTE FUNCTION public.sync_trip_geography();

-- ── 4. Schedule trip_search_cache refresh ────────────────────────────────────
-- The baseline migration left the pg_cron schedule commented out. Wire it up
-- now. The CONCURRENTLY flag means reads are never blocked during refresh.

DO $trip_cache_schedule$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    -- Remove any stale schedule first (idempotent).
    PERFORM cron.unschedule('refresh-trip-search-cache')
      WHERE EXISTS (
        SELECT 1 FROM cron.job WHERE jobname = 'refresh-trip-search-cache'
      );

    PERFORM cron.schedule(
      'refresh-trip-search-cache',
      '*/5 * * * *',
      $refresh$REFRESH MATERIALIZED VIEW CONCURRENTLY public.trip_search_cache$refresh$
    );
  END IF;
END $trip_cache_schedule$;

-- ── 5. Replace broad authenticated grant with explicit per-table grants ───────
-- The GRANT ... ON ALL TABLES IN SCHEMA public TO authenticated issued in the
-- baseline gives authenticated users full DML on every table, including tables
-- that should be service-role-only (audit_logs, backup_logs, config_audit_log,
-- etc.). Revoke the broad grant and replace with explicit column-safe grants.

-- Revoke the catch-all first.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;

-- Core user-facing tables: authenticated users need SELECT + limited DML.
GRANT SELECT, INSERT, UPDATE ON public.profiles         TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.trips            TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.bookings         TO authenticated;
GRANT SELECT, INSERT         ON public.reviews          TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.messages         TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.notifications    TO authenticated;
GRANT SELECT                 ON public.trip_search_cache TO authenticated;
GRANT SELECT                 ON public.trip_search_cache TO anon;

-- Wallet: column-level grant already applied by 20261028000000; keep it.
-- (No table-level grant here — the column grant from that migration stands.)

-- Financial tables: read-only for authenticated; writes go through service_role.
GRANT SELECT ON public.wallet_transactions  TO authenticated;
GRANT SELECT ON public.transactions         TO authenticated;
GRANT SELECT ON public.subscriptions        TO authenticated;
GRANT SELECT ON public.payments             TO authenticated;

-- Reference / lookup tables: read-only.
GRANT SELECT ON public.countries            TO authenticated;
GRANT SELECT ON public.currencies           TO authenticated;
GRANT SELECT ON public.exchange_rates       TO authenticated;
GRANT SELECT ON public.service_zones        TO authenticated;
GRANT SELECT ON public.country_services     TO authenticated;
GRANT SELECT ON public.country_feature_flags TO authenticated;
GRANT SELECT ON public.universities         TO authenticated;

-- User-owned tables: full DML scoped by RLS.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.favorites          TO authenticated;
DO $saved_searches_grant$
BEGIN
  -- saved_searches is present in the schema snapshot but is not part of every
  -- deployed/replayable migration lineage. Grant only when the table exists.
  IF to_regclass('public.saved_searches') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.saved_searches TO authenticated';
  END IF;
END;
$saved_searches_grant$;
DO $emergency_contacts_grant$
BEGIN
  -- This table is created by a later remediation migration in fresh replays.
  IF to_regclass('public.emergency_contacts') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.emergency_contacts TO authenticated';
  END IF;
END;
$emergency_contacts_grant$;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fcm_tokens         TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_tokens        TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.devices            TO authenticated;
GRANT SELECT, INSERT                 ON public.ratings            TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_regional_preferences TO authenticated;

-- Reporting / moderation: insert-only for authenticated; reads via service_role.
GRANT INSERT ON public.reported_content   TO authenticated;
GRANT INSERT ON public.safety_incidents   TO authenticated;
GRANT SELECT ON public.reported_content   TO authenticated;
GRANT SELECT ON public.safety_incidents   TO authenticated;

-- Analytics: insert-only (no read-back needed from client).
GRANT INSERT ON public.analytics_events   TO authenticated;

-- Audit / ops tables: service_role only — no authenticated grant.
-- (audit_logs, backup_logs, config_audit_log, api_logs, error_logs)

-- Sequences: authenticated needs USAGE for INSERT on tables with serial PKs.
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- Service role retains full access (bypasses RLS anyway).
GRANT ALL ON ALL TABLES    IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- ── 6. Partition-ready range indexes on high-volume append-only tables ────────
-- These tables will be candidates for time-based range partitioning at the
-- 10k→100k MAU scaling tier. The BRIN indexes are cheap to maintain and
-- dramatically speed up retention deletes and time-range scans on large tables.

CREATE INDEX IF NOT EXISTS idx_notifications_created_brin
  ON public.notifications USING brin (created_at)
  WITH (pages_per_range = 128);

CREATE INDEX IF NOT EXISTS idx_analytics_events_created_brin
  ON public.analytics_events USING brin (created_at)
  WITH (pages_per_range = 128);

CREATE INDEX IF NOT EXISTS idx_api_logs_created_brin
  ON public.api_logs USING brin (created_at)
  WITH (pages_per_range = 128);

CREATE INDEX IF NOT EXISTS idx_error_logs_created_brin
  ON public.error_logs USING brin (created_at)
  WITH (pages_per_range = 128);

-- Composite covering index for the most common notification query pattern:
-- "unread notifications for user X, newest first"
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread_covering
  ON public.notifications (user_id, created_at DESC)
  INCLUDE (type, title, read)
  WHERE read = FALSE;

DO $$
BEGIN
  RAISE NOTICE '✅ 20261101000000: trips column normalization complete';
  RAISE NOTICE '   - Dropped redundant origin_lat/lng, destination_lat/lng, origin, destination columns';
  RAISE NOTICE '   - Wired trip_search_cache pg_cron refresh (every 5 min)';
  RAISE NOTICE '   - Replaced broad authenticated grant with explicit per-table grants';
  RAISE NOTICE '   - Added BRIN indexes on high-volume append-only tables';
END $$;

    );
  END IF;
END $$;

-- ── 5. Replace broad authenticated grant with explicit per-table grants ───────
-- The GRANT ... ON ALL TABLES IN SCHEMA public TO authenticated issued in the
-- baseline gives authenticated users full DML on every table, including tables
-- that should be service-role-only (audit_logs, backup_logs, config_audit_log,
-- etc.). Revoke the broad grant and replace with explicit column-safe grants.

-- Revoke the catch-all first.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;

-- Core user-facing tables: authenticated users need SELECT + limited DML.
GRANT SELECT, INSERT, UPDATE ON public.profiles         TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.trips            TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.bookings         TO authenticated;
GRANT SELECT, INSERT         ON public.reviews          TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.messages         TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.notifications    TO authenticated;
GRANT SELECT                 ON public.trip_search_cache TO authenticated;
GRANT SELECT                 ON public.trip_search_cache TO anon;

-- Wallet: column-level grant already applied by 20261028000000; keep it.
-- (No table-level grant here — the column grant from that migration stands.)

-- Financial tables: read-only for authenticated; writes go through service_role.
GRANT SELECT ON public.wallet_transactions  TO authenticated;
GRANT SELECT ON public.transactions         TO authenticated;
GRANT SELECT ON public.subscriptions        TO authenticated;
GRANT SELECT ON public.payments             TO authenticated;

-- Reference / lookup tables: read-only.
GRANT SELECT ON public.countries            TO authenticated;
GRANT SELECT ON public.currencies           TO authenticated;
GRANT SELECT ON public.exchange_rates       TO authenticated;
GRANT SELECT ON public.service_zones        TO authenticated;
GRANT SELECT ON public.country_services     TO authenticated;
GRANT SELECT ON public.country_feature_flags TO authenticated;
GRANT SELECT ON public.universities         TO authenticated;

-- User-owned tables: full DML scoped by RLS.
GRANT SELECT, INSERT, UPDATE, DELETE ON public.favorites          TO authenticated;
DO $saved_searches_grant$
BEGIN
  -- saved_searches is present in the schema snapshot but is not part of every
  -- deployed/replayable migration lineage. Grant only when the table exists.
  IF to_regclass('public.saved_searches') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.saved_searches TO authenticated';
  END IF;
END;
$saved_searches_grant$;
DO $emergency_contacts_grant$
BEGIN
  -- This table is created by a later remediation migration in fresh replays.
  IF to_regclass('public.emergency_contacts') IS NOT NULL THEN
    EXECUTE 'GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.emergency_contacts TO authenticated';
  END IF;
END;
$emergency_contacts_grant$;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fcm_tokens         TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_tokens        TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.devices            TO authenticated;
GRANT SELECT, INSERT                 ON public.ratings            TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_regional_preferences TO authenticated;

-- Reporting / moderation: insert-only for authenticated; reads via service_role.
GRANT INSERT ON public.reported_content   TO authenticated;
GRANT INSERT ON public.safety_incidents   TO authenticated;
GRANT SELECT ON public.reported_content   TO authenticated;
GRANT SELECT ON public.safety_incidents   TO authenticated;

-- Analytics: insert-only (no read-back needed from client).
GRANT INSERT ON public.analytics_events   TO authenticated;

-- Audit / ops tables: service_role only — no authenticated grant.
-- (audit_logs, backup_logs, config_audit_log, api_logs, error_logs)

-- Sequences: authenticated needs USAGE for INSERT on tables with serial PKs.
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- Service role retains full access (bypasses RLS anyway).
GRANT ALL ON ALL TABLES    IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- ── 6. Partition-ready range indexes on high-volume append-only tables ────────
-- These tables will be candidates for time-based range partitioning at the
-- 10k→100k MAU scaling tier. The BRIN indexes are cheap to maintain and
-- dramatically speed up retention deletes and time-range scans on large tables.

CREATE INDEX IF NOT EXISTS idx_notifications_created_brin
  ON public.notifications USING brin (created_at)
  WITH (pages_per_range = 128);

CREATE INDEX IF NOT EXISTS idx_analytics_events_created_brin
  ON public.analytics_events USING brin (created_at)
  WITH (pages_per_range = 128);

CREATE INDEX IF NOT EXISTS idx_api_logs_created_brin
  ON public.api_logs USING brin (created_at)
  WITH (pages_per_range = 128);

CREATE INDEX IF NOT EXISTS idx_error_logs_created_brin
  ON public.error_logs USING brin (created_at)
  WITH (pages_per_range = 128);

-- Composite covering index for the most common notification query pattern:
-- "unread notifications for user X, newest first"
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread_covering
  ON public.notifications (user_id, created_at DESC)
  INCLUDE (type, title, read)
  WHERE read = FALSE;

DO $$
BEGIN
  RAISE NOTICE '✅ 20261101000000: trips column normalization complete';
  RAISE NOTICE '   - Dropped redundant origin_lat/lng, destination_lat/lng, origin, destination columns';
  RAISE NOTICE '   - Wired trip_search_cache pg_cron refresh (every 5 min)';
  RAISE NOTICE '   - Replaced broad authenticated grant with explicit per-table grants';
  RAISE NOTICE '   - Added BRIN indexes on high-volume append-only tables';
END $$;

COMMIT;
