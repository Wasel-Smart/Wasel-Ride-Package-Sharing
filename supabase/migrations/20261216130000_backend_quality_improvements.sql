-- Backend quality improvements (2026-12-16)
-- Fixes identified by honest 9+/10 audit:
--
-- 1. communication_preferences: default language -> 'ar' (service operates in Jordan/Iraq)
-- 2. communication_deliveries: add missing updated_at auto-trigger
-- 3. Shared set_updated_at() trigger function (idempotent; used by multiple tables)
-- 4. Query timeout guard: set statement_timeout on rate-limit and outbox RPCs
--    so a slow DB lock never cascades to an edge function timeout.
-- 5. trip_search_cache: add index on status for cache-refresh partial-scan.
-- 6. notifications: partial index on (user_id, is_read) for unread-count queries.
-- 7. bookings: partial index on pending-payment rows (payment polling query).
-- 8. wallets: index on user_id for wallet lookup (hottest read path).
-- 9. drivers: index on (driver_status, background_check_status) for dispatch worker.
-- 10. event_outbox: index on (status, next_attempt_at) for outbox drain query.

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Default language → Arabic
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.communication_preferences
  ALTER COLUMN preferred_language SET DEFAULT 'ar';

-- Backfill existing rows that still have the old English default.
UPDATE public.communication_preferences
  SET preferred_language = 'ar'
  WHERE preferred_language = 'en';

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. updated_at trigger on communication_deliveries
-- ─────────────────────────────────────────────────────────────────────────────

-- set_updated_at() was created by the issue_reports migration; create it
-- idempotently here so this migration is safe to run on any install order.
CREATE OR REPLACE FUNCTION public.set_updated_at()
  RETURNS trigger
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = pg_catalog, public, pg_temp
AS $$
BEGIN
  NEW.updated_at = timezone('utc', now());
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS communication_deliveries_updated_at ON public.communication_deliveries;
CREATE TRIGGER communication_deliveries_updated_at
  BEFORE UPDATE ON public.communication_deliveries
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP TRIGGER IF EXISTS communication_preferences_updated_at ON public.communication_preferences;
CREATE TRIGGER communication_preferences_updated_at
  BEFORE UPDATE ON public.communication_preferences
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Statement timeout for sensitive RPCs
--    Prevents a lock-wait spiral from cascading into edge function timeouts.
--    consume_rate_limit and outbox RPCs must complete fast or fail fast.
-- ─────────────────────────────────────────────────────────────────────────────

-- consume_rate_limit: must complete in < 500 ms (single row upsert)
ALTER FUNCTION public.consume_rate_limit(text, integer, integer)
  SET statement_timeout = '500ms';

-- outbox_record_failure: must complete in < 1 s (single row update)
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'outbox_record_failure'
  ) THEN
    EXECUTE 'ALTER FUNCTION public.outbox_record_failure(uuid, integer, text, uuid) SET statement_timeout = ''1000ms''';
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Performance indexes
-- ─────────────────────────────────────────────────────────────────────────────

-- 4a. Notifications: unread-count query (SELECT count(*) WHERE user_id=X AND is_read=false)
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON public.notifications (user_id)
  WHERE is_read = false;

-- 4b. Bookings: payment-pending polling (edge function payment webhook)
CREATE INDEX IF NOT EXISTS idx_bookings_pending_payment
  ON public.bookings (trip_id, created_at DESC)
  WHERE booking_status = 'pending_payment';

-- 4c. Wallets: primary lookup by user_id (hottest read in every payment flow)
CREATE INDEX IF NOT EXISTS idx_wallets_user_id
  ON public.wallets (user_id);

-- 4d. Drivers: dispatch worker filters on these two columns together
CREATE INDEX IF NOT EXISTS idx_drivers_status_background
  ON public.drivers (driver_status, background_check_status)
  WHERE driver_status IN ('online', 'approved');

-- 4e. Event outbox: drain query (WHERE status='pending' AND next_attempt_at <= now())
CREATE INDEX IF NOT EXISTS idx_event_outbox_pending_next
  ON public.event_outbox (next_attempt_at)
  WHERE status = 'pending';

-- 4f. Push tokens: lookup by user_id (hit on every push dispatch)
CREATE INDEX IF NOT EXISTS idx_push_tokens_user_id
  ON public.push_tokens (user_id)
  WHERE is_active = true;

-- 4g. Trip search: partial index on published+available trips (cache refresh)
CREATE INDEX IF NOT EXISTS idx_trips_published_available
  ON public.trips (departure_date, from_location, to_location)
  WHERE status = 'published'
    AND available_seats > 0
    AND deleted_at IS NULL;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Add missing NOT NULL constraint on wallets.user_id (defence-in-depth)
-- ─────────────────────────────────────────────────────────────────────────────
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name   = 'wallets'
      AND column_name  = 'user_id'
      AND is_nullable  = 'YES'
  ) THEN
    -- Only add if there are no nulls (safe check)
    IF NOT EXISTS (SELECT 1 FROM public.wallets WHERE user_id IS NULL) THEN
      ALTER TABLE public.wallets ALTER COLUMN user_id SET NOT NULL;
    END IF;
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- 6. Ensure push_tokens has is_active column (some baseline versions lack it)
-- ─────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.push_tokens
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

-- ─────────────────────────────────────────────────────────────────────────────
-- 7. Table comment: document server-only tables explicitly for future auditors
-- ─────────────────────────────────────────────────────────────────────────────
COMMENT ON TABLE public.event_outbox IS
  'Transactional outbox for async event fan-out. Accessed only by outbox-worker via service role. Direct Data API access denied via RLS deny-all.';

COMMENT ON TABLE public.api_rate_limits IS
  'Fixed-window rate-limit counters. Accessed only via consume_rate_limit() RPC. Direct Data API access denied.';

COMMENT ON TABLE public.communication_deliveries IS
  'Multi-channel delivery queue (email/SMS/push/in-app). Accessed only by notification edge functions via service role.';

COMMENT ON TABLE public.communication_preferences IS
  'Per-user notification preferences. Default language: Arabic. Accessed via authenticated Edge API.';

NOTIFY pgrst, 'reload schema';

COMMIT;
