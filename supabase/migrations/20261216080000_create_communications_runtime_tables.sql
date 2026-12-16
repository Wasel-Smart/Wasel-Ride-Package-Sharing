-- Communications tables are owned by the tracked migration path.
-- Client access is intentionally denied; all reads/writes go through the
-- authenticated make-server edge handlers using the service role.
BEGIN;

CREATE TABLE IF NOT EXISTS public.communication_preferences (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  in_app_enabled boolean NOT NULL DEFAULT true,
  push_enabled boolean NOT NULL DEFAULT true,
  email_enabled boolean NOT NULL DEFAULT true,
  sms_enabled boolean NOT NULL DEFAULT true,
  whatsapp_enabled boolean NOT NULL DEFAULT false,
  trip_updates_enabled boolean NOT NULL DEFAULT true,
  booking_requests_enabled boolean NOT NULL DEFAULT true,
  messages_enabled boolean NOT NULL DEFAULT true,
  promotions_enabled boolean NOT NULL DEFAULT false,
  prayer_reminders_enabled boolean NOT NULL DEFAULT true,
  critical_alerts_enabled boolean NOT NULL DEFAULT true,
  preferred_language text NOT NULL DEFAULT 'en'
    CHECK (preferred_language IN ('en', 'ar')),
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.communication_deliveries (
  delivery_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  notification_id uuid NULL REFERENCES public.notifications(id) ON DELETE SET NULL,
  channel text NOT NULL
    CHECK (channel IN ('email', 'sms', 'whatsapp', 'push', 'in_app')),
  delivery_status text NOT NULL DEFAULT 'queued'
    CHECK (delivery_status IN ('queued', 'processing', 'sent', 'delivered', 'failed', 'cancelled')),
  destination text NULL,
  subject text NULL,
  payload jsonb NULL DEFAULT '{}'::jsonb,
  provider_name text NULL DEFAULT 'app_queue',
  external_reference text NULL,
  provider_response jsonb NULL,
  error_message text NULL,
  queued_at timestamptz NULL DEFAULT timezone('utc', now()),
  sent_at timestamptz NULL,
  delivered_at timestamptz NULL,
  failed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  idempotency_key text NULL,
  attempts_count integer NOT NULL DEFAULT 0,
  last_attempt_at timestamptz NULL,
  next_attempt_at timestamptz NULL,
  locked_at timestamptz NULL,
  processed_by text NULL
);

-- Upgrade compatibility for installations where the disabled runtime DDL
-- endpoint created the base tables but not the queue-operation columns.
ALTER TABLE public.communication_deliveries
  ADD COLUMN IF NOT EXISTS idempotency_key text NULL,
  ADD COLUMN IF NOT EXISTS attempts_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS locked_at timestamptz NULL,
  ADD COLUMN IF NOT EXISTS processed_by text NULL;

CREATE INDEX IF NOT EXISTS communication_deliveries_user_created_idx
  ON public.communication_deliveries (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS communication_deliveries_status_idx
  ON public.communication_deliveries (delivery_status, channel, queued_at DESC);

-- The old runtime DDL created a partial unique index. PostgREST upsert with
-- onConflict=idempotency_key needs a full unique index for reliable inference.
-- Keep the old index during rollout; this additive full index preserves data
-- and allows multiple NULL idempotency keys.
CREATE UNIQUE INDEX IF NOT EXISTS communication_deliveries_idempotency_key_full_idx
  ON public.communication_deliveries (idempotency_key);

CREATE INDEX IF NOT EXISTS communication_deliveries_retry_queue_idx
  ON public.communication_deliveries (delivery_status, next_attempt_at, queued_at);

CREATE INDEX IF NOT EXISTS communication_deliveries_provider_ref_idx
  ON public.communication_deliveries (provider_name, external_reference)
  WHERE external_reference IS NOT NULL;

ALTER TABLE public.communication_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.communication_deliveries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS communication_preferences_select_own
  ON public.communication_preferences;
CREATE POLICY communication_preferences_select_own
  ON public.communication_preferences
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.users AS u
      WHERE u.id = communication_preferences.user_id
        AND u.auth_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS communication_preferences_insert_own
  ON public.communication_preferences;
CREATE POLICY communication_preferences_insert_own
  ON public.communication_preferences
  FOR INSERT TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.users AS u
      WHERE u.id = communication_preferences.user_id
        AND u.auth_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS communication_preferences_update_own
  ON public.communication_preferences;
CREATE POLICY communication_preferences_update_own
  ON public.communication_preferences
  FOR UPDATE TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.users AS u
      WHERE u.id = communication_preferences.user_id
        AND u.auth_user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.users AS u
      WHERE u.id = communication_preferences.user_id
        AND u.auth_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS communication_deliveries_select_own
  ON public.communication_deliveries;
CREATE POLICY communication_deliveries_select_own
  ON public.communication_deliveries
  FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.users AS u
      WHERE u.id = communication_deliveries.user_id
        AND u.auth_user_id = (SELECT auth.uid())
    )
  );

-- No client INSERT/UPDATE/DELETE: destinations are verified and enforced by
-- the edge function. The edge service role receives only the operations used.
DROP POLICY IF EXISTS communication_deliveries_insert_own
  ON public.communication_deliveries;

REVOKE ALL ON TABLE public.communication_preferences FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.communication_deliveries FROM PUBLIC, anon, authenticated;

GRANT SELECT, INSERT, UPDATE
  ON TABLE public.communication_preferences TO service_role;
GRANT SELECT, INSERT, UPDATE
  ON TABLE public.communication_deliveries TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
