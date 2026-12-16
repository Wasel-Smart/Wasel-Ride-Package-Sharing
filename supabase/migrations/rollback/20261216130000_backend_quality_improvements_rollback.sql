-- Rollback: backend_quality_improvements
BEGIN;

-- Restore default language to English
ALTER TABLE public.communication_preferences
  ALTER COLUMN preferred_language SET DEFAULT 'en';

-- Drop the triggers added by this migration
DROP TRIGGER IF EXISTS communication_deliveries_updated_at ON public.communication_deliveries;
DROP TRIGGER IF EXISTS communication_preferences_updated_at ON public.communication_preferences;

-- Drop indexes added by this migration
DROP INDEX IF EXISTS public.idx_notifications_user_unread;
DROP INDEX IF EXISTS public.idx_bookings_pending_payment;
DROP INDEX IF EXISTS public.idx_wallets_user_id;
DROP INDEX IF EXISTS public.idx_drivers_status_background;
DROP INDEX IF EXISTS public.idx_event_outbox_pending_next;
DROP INDEX IF EXISTS public.idx_push_tokens_user_id;
DROP INDEX IF EXISTS public.idx_trips_published_available;

COMMIT;
