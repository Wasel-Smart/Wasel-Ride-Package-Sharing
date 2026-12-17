-- Rollback: 20261216110000_harden_server_only_data_and_outbox_claims
-- Re-grants table access and drops the outbox_record_failure function.
-- WARNING: Re-enables direct Data API access on server-only tables.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.business_accounts') IS NOT NULL THEN
    GRANT ALL PRIVILEGES ON TABLE public.business_accounts TO authenticated;
  END IF;

  IF to_regclass('public.event_outbox') IS NOT NULL THEN
    GRANT ALL PRIVILEGES ON TABLE public.event_outbox TO authenticated;
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.outbox_record_failure(UUID, INTEGER, TEXT, UUID);

COMMIT;
