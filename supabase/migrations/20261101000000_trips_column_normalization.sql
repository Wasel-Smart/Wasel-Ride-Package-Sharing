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
--      The canonical runtime uses its own route/location contract. The legacy
--      from_lat/from_lng and derived geography trigger were attached to the old
--      trips table and are not part of the canonical table. Alias columns are
--      removed when present; the obsolete trigger and cache are retired below.
--
--   2. trip_search_cache MATERIALIZED VIEW was built from the legacy trips
--      schema and is not used by current application code; it is removed.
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

-- ── 1. Drop redundant route aliases when present ─────────────────────────────
-- Canonical trip route data is maintained by the trip write service. These
-- legacy aliases are not used by current handlers.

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

-- ── 2. Retire the legacy geography trigger ───────────────────────────────────
-- The canonical trips table uses its own route/location contract and does not
-- contain the retired from_lat/from_lng/to_lat/to_lng columns. The original
-- trigger was attached to the legacy trips table before the schema cutover.
DO $legacy_trip_geo$
BEGIN
  IF to_regclass('public.trips') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_sync_trip_geography ON public.trips';
  END IF;
  IF to_regclass('public.legacy_catalog_trips') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trg_sync_trip_geography ON public.legacy_catalog_trips';
  END IF;
END
$legacy_trip_geo$;
DROP FUNCTION IF EXISTS public.sync_trip_geography() CASCADE;

-- ── 3. Retire the stale legacy trip search cache ────────────────────────────
-- This materialized view was built from the pre-cutover trips schema and is
-- not referenced by application code. It can expose stale legacy trip data.
DO $legacy_trip_cache$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_matviews
    WHERE schemaname = 'public' AND matviewname = 'trip_search_cache'
  ) THEN
    DROP MATERIALIZED VIEW public.trip_search_cache CASCADE;
  ELSIF to_regclass('public.trip_search_cache') IS NOT NULL THEN
    DROP VIEW public.trip_search_cache CASCADE;
  END IF;
END
$legacy_trip_cache$;

-- ── 4. Replace broad authenticated grant with explicit per-table grants ───────
-- The GRANT ... ON ALL TABLES IN SCHEMA public TO authenticated issued in the
-- baseline gives authenticated users full DML on every table, including tables
-- that should be service-role-only (audit_logs, backup_logs, config_audit_log,
-- etc.). Revoke the broad grant and replace with explicit column-safe grants.

-- Revoke the catch-all first.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;

-- Explicit grants are conditional because this repository supports multiple
-- deployment generations. Missing optional tables must not break a clean reset.
DO $explicit_authenticated_grants$
DECLARE
  grant_spec RECORD;
BEGIN
  FOR grant_spec IN
    SELECT * FROM (VALUES
      ('profiles', 'SELECT, INSERT, UPDATE'),
      ('users', 'SELECT'),
      ('trips', 'SELECT, INSERT, UPDATE'),
      ('bookings', 'SELECT, INSERT, UPDATE'),
      ('reviews', 'SELECT, INSERT'),
      ('messages', 'SELECT, INSERT, UPDATE'),
      ('notifications', 'SELECT, INSERT, UPDATE'),
      ('wallet_transactions', 'SELECT'),
      ('transactions', 'SELECT'),
      ('subscriptions', 'SELECT'),
      ('payments', 'SELECT'),
      ('countries', 'SELECT'),
      ('currencies', 'SELECT'),
      ('exchange_rates', 'SELECT'),
      ('service_zones', 'SELECT'),
      ('country_services', 'SELECT'),
      ('country_feature_flags', 'SELECT'),
      ('universities', 'SELECT'),
      ('favorites', 'SELECT, INSERT, UPDATE, DELETE'),
      ('saved_searches', 'SELECT, INSERT, UPDATE, DELETE'),
      ('emergency_contacts', 'SELECT, INSERT, UPDATE, DELETE'),
      ('fcm_tokens', 'SELECT, INSERT, UPDATE, DELETE'),
      ('push_tokens', 'SELECT, INSERT, UPDATE, DELETE'),
      ('devices', 'SELECT, INSERT, UPDATE, DELETE'),
      ('ratings', 'SELECT, INSERT'),
      ('user_regional_preferences', 'SELECT, INSERT, UPDATE, DELETE'),
      ('reported_content', 'SELECT, INSERT'),
      ('safety_incidents', 'SELECT, INSERT'),
      ('analytics_events', 'INSERT')
    ) AS grants(table_name, privileges)
  LOOP
    IF to_regclass(format('public.%I', grant_spec.table_name)) IS NOT NULL THEN
      EXECUTE format(
        'GRANT %s ON TABLE public.%I TO authenticated',
        grant_spec.privileges,
        grant_spec.table_name
      );
    END IF;
  END LOOP;
END
$explicit_authenticated_grants$;

-- Sequences: authenticated needs USAGE for INSERT on tables with serial PKs.
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- Service role retains full access (bypasses RLS anyway).
GRANT ALL ON ALL TABLES    IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- ── 5. Partition-ready range indexes on high-volume append-only tables ────────
-- These tables will be candidates for time-based range partitioning at the
-- 10k→100k MAU scaling tier. The BRIN indexes are cheap to maintain and
-- dramatically speed up retention deletes and time-range scans on large tables.

DROP INDEX IF EXISTS public.idx_notifications_created_brin;
DROP INDEX IF EXISTS public.idx_notifications_user_unread_covering;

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
  INCLUDE (type, title, is_read)
  WHERE is_read = FALSE;

DO $$
BEGIN
  RAISE NOTICE '✅ 20261101000000: trips column normalization complete';
  RAISE NOTICE '   - Dropped redundant route alias columns when present';
  RAISE NOTICE '   - Retired stale legacy trip_search_cache materialized view';
  RAISE NOTICE '   - Replaced broad authenticated grant with explicit per-table grants';
  RAISE NOTICE '   - Added BRIN indexes on high-volume append-only tables';
END $$;
