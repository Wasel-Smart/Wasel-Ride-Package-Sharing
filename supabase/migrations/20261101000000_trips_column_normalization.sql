-- ============================================================================
-- TRIPS COLUMN NORMALIZATION & SCHEMA HYGIENE
-- Migration: 20261101000000_trips_column_normalization.sql
--
-- Problems addressed:
--   1. Trip coordinate columns vary across historical schemas. The current
--      production operating model is city-based and does not guarantee any
--      legacy coordinate/geography columns. Preserve all legacy data until the
--      canonical-runtime backfill has completed; install geometry sync only
--      when the complete legacy column set exists.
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

-- ── 1. Preserve legacy coordinate columns until canonical backfill ────────
-- The production operating model uses city-based columns (origin_city,
-- destination_city, departure_time) and does not guarantee the legacy
-- from_lat/from_lng or origin_lat/origin_lng sets exist. Do not drop any
-- coordinate aliases here: the later canonical-runtime migration still needs
-- legacy location data on installations that have not completed cutover.

-- ── 2. Optional legacy geography sync ───────────────────────────────────────
-- Install the legacy trigger only when the complete coordinate + geography
-- column set exists. Fresh canonical schemas intentionally skip this trigger.

DO $$
DECLARE
  v_has_legacy_geometry boolean;
BEGIN
  SELECT count(*) = 6
    INTO v_has_legacy_geometry
    FROM information_schema.columns
   WHERE table_schema = 'public'
     AND table_name = 'trips'
     AND column_name IN (
       'from_lat', 'from_lng', 'to_lat', 'to_lng',
       'from_location_geom', 'to_location_geom'
     );

  IF v_has_legacy_geometry THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.sync_trip_geography()
      RETURNS TRIGGER AS $body$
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
      $body$ LANGUAGE plpgsql;
    $fn$;

    EXECUTE 'DROP TRIGGER IF EXISTS trg_sync_trip_geography ON public.trips';
    EXECUTE 'CREATE TRIGGER trg_sync_trip_geography
      BEFORE INSERT OR UPDATE OF from_lat, from_lng, to_lat, to_lng
      ON public.trips
      FOR EACH ROW EXECUTE FUNCTION public.sync_trip_geography()';
  ELSE
    RAISE NOTICE 'Skipping legacy trip geography trigger; canonical trips schema has no complete coordinate geometry set';
  END IF;
END $$;

-- ── 3. Schedule trip_search_cache refresh ────────────────────────────────────
-- The baseline migration left the pg_cron schedule commented out. Wire it up
-- now. The CONCURRENTLY flag means reads are never blocked during refresh.

DO $$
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
      $job$REFRESH MATERIALIZED VIEW CONCURRENTLY public.trip_search_cache$job$
    );
  END IF;
END $$;

-- ── 4. Replace broad authenticated grant with explicit per-table grants ───────
-- The GRANT ... ON ALL TABLES IN SCHEMA public TO authenticated issued in the
-- baseline gives authenticated users full DML on every table, including tables
-- that should be service-role-only (audit_logs, backup_logs, config_audit_log,
-- etc.). Revoke the broad grant and replace with explicit column-safe grants.

-- Revoke the catch-all first.
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM authenticated;

-- Grant only on relations that exist in this installation. The canonical
-- migration chain intentionally omits several optional/legacy tables that are
-- still present in the schema snapshot and older production databases.
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('profiles', 'SELECT, INSERT, UPDATE', 'authenticated'),
      ('trips', 'SELECT, INSERT, UPDATE', 'authenticated'),
      ('bookings', 'SELECT, INSERT, UPDATE', 'authenticated'),
      ('reviews', 'SELECT, INSERT', 'authenticated'),
      ('messages', 'SELECT, INSERT, UPDATE', 'authenticated'),
      ('notifications', 'SELECT, INSERT, UPDATE', 'authenticated'),
      ('trip_search_cache', 'SELECT', 'authenticated'),
      ('trip_search_cache', 'SELECT', 'anon'),
      ('wallet_transactions', 'SELECT', 'authenticated'),
      ('transactions', 'SELECT', 'authenticated'),
      ('subscriptions', 'SELECT', 'authenticated'),
      ('payments', 'SELECT', 'authenticated'),
      ('countries', 'SELECT', 'authenticated'),
      ('currencies', 'SELECT', 'authenticated'),
      ('exchange_rates', 'SELECT', 'authenticated'),
      ('service_zones', 'SELECT', 'authenticated'),
      ('country_services', 'SELECT', 'authenticated'),
      ('country_feature_flags', 'SELECT', 'authenticated'),
      ('universities', 'SELECT', 'authenticated'),
      ('favorites', 'SELECT, INSERT, UPDATE, DELETE', 'authenticated'),
      ('saved_searches', 'SELECT, INSERT, UPDATE, DELETE', 'authenticated'),
      ('emergency_contacts', 'SELECT, INSERT, UPDATE, DELETE', 'authenticated'),
      ('fcm_tokens', 'SELECT, INSERT, UPDATE, DELETE', 'authenticated'),
      ('push_tokens', 'SELECT, INSERT, UPDATE, DELETE', 'authenticated'),
      ('devices', 'SELECT, INSERT, UPDATE, DELETE', 'authenticated'),
      ('ratings', 'SELECT, INSERT', 'authenticated'),
      ('user_regional_preferences', 'SELECT, INSERT, UPDATE, DELETE', 'authenticated'),
      ('reported_content', 'INSERT, SELECT', 'authenticated'),
      ('safety_incidents', 'INSERT, SELECT', 'authenticated'),
      ('analytics_events', 'INSERT', 'authenticated')
    ) AS grants(table_name, privileges, role_name)
  LOOP
    IF to_regclass(format('public.%I', r.table_name)) IS NOT NULL THEN
      EXECUTE format(
        'GRANT %s ON TABLE public.%I TO %I',
        r.privileges,
        r.table_name,
        r.role_name
      );
    ELSE
      RAISE NOTICE 'Skipping grant for absent optional relation public.%', r.table_name;
    END IF;
  END LOOP;
END $$;

-- Wallet: column-level grant from 20261028000000 remains the only authenticated
-- write path. Service role retains full access below.
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- ── 5. Partition-ready range indexes on high-volume append-only tables ────────
-- These tables will be candidates for time-based range partitioning at the
-- 10k→100k MAU scaling tier. Create indexes only when the target relation and
-- required columns exist in the active schema.

DO $$
DECLARE
  v_has_notifications_created boolean;
  v_has_analytics_created boolean;
  v_has_api_logs_created boolean;
  v_has_error_logs_created boolean;
  v_has_notification_covering boolean;
BEGIN
  SELECT count(*) = 1 INTO v_has_notifications_created
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'notifications'
     AND column_name = 'created_at';

  IF v_has_notifications_created THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_notifications_created_brin
      ON public.notifications USING brin (created_at)
      WITH (pages_per_range = 128)';
  END IF;

  SELECT count(*) = 1 INTO v_has_analytics_created
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'analytics_events'
     AND column_name = 'created_at';

  IF v_has_analytics_created THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_analytics_events_created_brin
      ON public.analytics_events USING brin (created_at)
      WITH (pages_per_range = 128)';
  END IF;

  SELECT count(*) = 1 INTO v_has_api_logs_created
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'api_logs'
     AND column_name = 'created_at';

  IF v_has_api_logs_created THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_api_logs_created_brin
      ON public.api_logs USING brin (created_at)
      WITH (pages_per_range = 128)';
  END IF;

  SELECT count(*) = 1 INTO v_has_error_logs_created
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'error_logs'
     AND column_name = 'created_at';

  IF v_has_error_logs_created THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_error_logs_created_brin
      ON public.error_logs USING brin (created_at)
      WITH (pages_per_range = 128)';
  END IF;

  SELECT count(*) = 5 INTO v_has_notification_covering
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'notifications'
     AND column_name IN ('user_id', 'created_at', 'type', 'title', 'read');

  IF v_has_notification_covering THEN
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_notifications_user_unread_covering
      ON public.notifications (user_id, created_at DESC)
      INCLUDE (type, title, read)
      WHERE read = FALSE';
  END IF;
END $$;

DO $$
BEGIN
  RAISE NOTICE '✅ 20261101000000: trips column normalization complete';
  RAISE NOTICE '   - Preserved legacy trip coordinates and conditionally installed geography sync';
  RAISE NOTICE '   - Wired trip_search_cache pg_cron refresh (every 5 min)';
  RAISE NOTICE '   - Replaced broad authenticated grant with explicit per-table grants';
  RAISE NOTICE '   - Added BRIN indexes on high-volume append-only tables';
END $$;
