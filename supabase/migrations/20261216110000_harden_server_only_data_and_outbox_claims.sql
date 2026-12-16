-- Restrict server-owned tables from direct Data API access and require claim
-- ownership for outbox failure transitions. RLS remains deny-all for clients.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.business_accounts') IS NOT NULL THEN
    ALTER TABLE public.business_accounts ENABLE ROW LEVEL SECURITY;
    REVOKE ALL PRIVILEGES ON TABLE public.business_accounts FROM PUBLIC, anon, authenticated;
    COMMENT ON TABLE public.business_accounts IS
      'Business account records are accessed only through authenticated Edge Functions; RLS intentionally denies direct Data API access to anon and authenticated roles.';
  END IF;

  IF to_regclass('public.event_outbox') IS NOT NULL THEN
    ALTER TABLE public.event_outbox ENABLE ROW LEVEL SECURITY;
    REVOKE ALL PRIVILEGES ON TABLE public.event_outbox FROM PUBLIC, anon, authenticated;
    COMMENT ON TABLE public.event_outbox IS
      'Transactional event queue is server-only; RLS denies direct Data API access to anon and authenticated roles.';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.outbox_record_failure(
  p_id UUID,
  p_claim_token UUID,
  p_max_attempts INTEGER DEFAULT 5,
  p_error TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_max_attempts INTEGER := GREATEST(COALESCE(p_max_attempts, 5), 1);
  v_outbox_event public.event_outbox%ROWTYPE;
BEGIN
  IF p_claim_token IS NULL THEN
    RAISE EXCEPTION 'outbox claim token is required' USING ERRCODE = '22023';
  END IF;

  UPDATE public.event_outbox
  SET attempts = attempts + 1,
      last_error = left(COALESCE(p_error, 'dispatch_failed'), 2000),
      next_attempt_at = CASE
        WHEN attempts + 1 >= v_max_attempts THEN NULL
        ELSE public.outbox_next_attempt_at(attempts + 1)
      END,
      status = CASE
        WHEN attempts + 1 >= v_max_attempts THEN 'failed'
        ELSE 'pending'
      END,
      claim_token = NULL,
      locked_until = NULL
  WHERE id = p_id
    AND status = 'pending'
    AND claim_token = p_claim_token
  RETURNING * INTO v_outbox_event;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'outbox claim not found or expired' USING ERRCODE = '40001';
  END IF;

  IF v_outbox_event.status = 'failed' THEN
    INSERT INTO public.dead_letter_messages (
      original_topic, original_id, payload, error, retry_count, trace_id, worker
    )
    VALUES (
      v_outbox_event.topic,
      v_outbox_event.id::text,
      v_outbox_event.payload,
      left(COALESCE(p_error, 'dispatch_failed'), 2000),
      v_outbox_event.attempts,
      v_outbox_event.trace_id,
      'outbox-worker'
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.outbox_record_failure(UUID, UUID, INTEGER, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.outbox_record_failure(UUID, UUID, INTEGER, TEXT)
  TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
