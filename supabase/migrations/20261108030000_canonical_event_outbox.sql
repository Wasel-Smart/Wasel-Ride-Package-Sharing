BEGIN;

-- Create the canonical outbox table before retry/claim migrations alter it.
-- Outbox payloads may contain personal and payment-adjacent event metadata;
-- clients must never read them directly or subscribe through Realtime.

CREATE TABLE IF NOT EXISTS public.event_outbox (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  trace_id TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  published_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at TIMESTAMPTZ,
  last_error TEXT,
  claim_token UUID,
  locked_until TIMESTAMPTZ
);

ALTER TABLE public.event_outbox
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc', now()),
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending',
  ADD COLUMN IF NOT EXISTS attempts INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS last_error TEXT,
  ADD COLUMN IF NOT EXISTS claim_token UUID,
  ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_event_outbox_unpublished
  ON public.event_outbox (published_at)
  WHERE published_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_event_outbox_due
  ON public.event_outbox (next_attempt_at, created_at)
  WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_event_outbox_claim_expiry
  ON public.event_outbox (locked_until)
  WHERE status = 'pending';

ALTER TABLE public.event_outbox ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS event_outbox_authenticated_select ON public.event_outbox;
DROP POLICY IF EXISTS event_outbox_service_role_only ON public.event_outbox;
CREATE POLICY event_outbox_service_role_only
  ON public.event_outbox FOR ALL TO service_role
  USING (true) WITH CHECK (true);

REVOKE ALL ON TABLE public.event_outbox FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.event_outbox TO service_role;

-- This is an internal worker queue, not a client-facing realtime feed.
DO $outbox_publication$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'event_outbox'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.event_outbox;
  END IF;
END
$outbox_publication$;

COMMIT;
