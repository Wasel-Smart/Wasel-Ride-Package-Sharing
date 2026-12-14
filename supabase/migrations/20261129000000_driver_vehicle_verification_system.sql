-- =============================================================================
-- Migration: Driver & Vehicle Verification System
-- Date:      2026-11-29
-- Purpose:
--   Adds the persistence layer for the automated Driver & Vehicle Verification
--   System: verification runs, uploaded document metadata, per-check results,
--   risk assessments, fraud signals, an outbound provider request ledger
--   (idempotency + retry), a webhook idempotency ledger, and an audit log.
--
--   Design notes:
--   * Binary documents are NOT stored in Postgres. Only metadata + a pointer to
--     a private Supabase Storage object (storage_path) is kept here.
--   * The file is fully idempotent (safe to re-run) and uses text + CHECK
--     constraints instead of CREATE TYPE so replays never fail.
--   * RLS mirrors the existing canonical pattern (public.current_user_id() /
--     public.is_admin()); the edge function uses the service role and bypasses
--     RLS, but direct client reads are locked to the owning user.
--   * A gate function (public.driver_verification_gate) is the authoritative
--     "may this driver publish rides?" check, consumed by trip creation.
-- =============================================================================

BEGIN;

-- ─────────────────────────────────────────────────────────────────────────────
-- Tables
-- ─────────────────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.verification_runs (
  run_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  driver_id uuid REFERENCES public.drivers(driver_id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'approved', 'rejected', 'needs_review')),
  decision text NULL
    CHECK (decision IN ('approved', 'rejected', 'escalated')),
  risk_score integer NOT NULL DEFAULT 0
    CHECK (risk_score >= 0 AND risk_score <= 100),
  risk_band text NOT NULL DEFAULT 'low'
    CHECK (risk_band IN ('low', 'medium', 'high')),
  failure_reasons jsonb NOT NULL DEFAULT '[]'::jsonb,
  licence_number text,
  required_categories jsonb NOT NULL DEFAULT '[]'::jsonb,
  plate_number text,
  insurance_policy_number text,
  submitted_at timestamptz,
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.verification_documents (
  document_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.verification_runs(run_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  document_type text NOT NULL
    CHECK (document_type IN ('identity', 'selfie', 'driving_licence', 'vehicle_registration', 'insurance', 'inspection')),
  storage_path text NOT NULL,
  mime_type text,
  checksum text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'verified', 'rejected', 'unavailable')),
  ocr_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  authenticity jsonb NOT NULL DEFAULT '{}'::jsonb,
  retention_expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.verification_checks (
  check_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.verification_runs(run_id) ON DELETE CASCADE,
  check_type text NOT NULL
    CHECK (check_type IN ('identity_authenticity', 'liveness', 'facial_match', 'driving_licence', 'vehicle_registration', 'insurance', 'inspection', 'watchlist')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'processing', 'passed', 'failed', 'escalated', 'unavailable', 'expired')),
  mandatory boolean NOT NULL DEFAULT true,
  provider text,
  provider_reference text,
  confidence numeric(5, 4)
    CHECK (confidence IS NULL OR (confidence >= 0 AND confidence <= 1)),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  failure_reason text,
  document_type text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.verification_risk_assessments (
  assessment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.verification_runs(run_id) ON DELETE CASCADE,
  score integer NOT NULL DEFAULT 0
    CHECK (score >= 0 AND score <= 100),
  band text NOT NULL DEFAULT 'low'
    CHECK (band IN ('low', 'medium', 'high')),
  signals jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.verification_fraud_signals (
  signal_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.verification_runs(run_id) ON DELETE CASCADE,
  code text NOT NULL,
  label text NOT NULL,
  category text NOT NULL
    CHECK (category IN ('document', 'identity', 'eligibility', 'fraud', 'behaviour')),
  weight integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

-- Idempotent column backfill for verification_runs (CREATE TABLE IF NOT EXISTS
-- never alters an existing table, so re-runs add the snapshot columns here).
ALTER TABLE public.verification_runs ADD COLUMN IF NOT EXISTS licence_number text;
ALTER TABLE public.verification_runs ADD COLUMN IF NOT EXISTS required_categories jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.verification_runs ADD COLUMN IF NOT EXISTS plate_number text;
ALTER TABLE public.verification_runs ADD COLUMN IF NOT EXISTS insurance_policy_number text;

CREATE TABLE IF NOT EXISTS public.verification_provider_requests (
  request_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.verification_runs(run_id) ON DELETE CASCADE,
  check_type text NOT NULL,
  provider text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  request_hash text,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'succeeded', 'failed', 'unavailable')),
  attempts integer NOT NULL DEFAULT 0,
  max_attempts integer NOT NULL DEFAULT 5,
  next_attempt_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  response jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.verification_webhook_events (
  event_row_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  provider text NOT NULL,
  event_id text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (provider, event_id)
);

CREATE TABLE IF NOT EXISTS public.verification_audit_log (
  audit_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid REFERENCES public.verification_runs(run_id) ON DELETE SET NULL,
  actor_type text NOT NULL
    CHECK (actor_type IN ('system', 'admin', 'driver', 'provider')),
  actor_id uuid,
  action text NOT NULL,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

-- ─────────────────────────────────────────────────────────────────────────────
-- Indexes
-- ─────────────────────────────────────────────────────────────────────────────

CREATE INDEX IF NOT EXISTS idx_verification_runs_user_created
  ON public.verification_runs (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_verification_runs_status
  ON public.verification_runs (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_verification_checks_run
  ON public.verification_checks (run_id);
CREATE INDEX IF NOT EXISTS idx_verification_documents_run
  ON public.verification_documents (run_id);
CREATE INDEX IF NOT EXISTS idx_verification_documents_retention
  ON public.verification_documents (retention_expires_at)
  WHERE retention_expires_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_verification_provider_requests_recovery
  ON public.verification_provider_requests (status, next_attempt_at)
  WHERE status IN ('pending', 'failed');
CREATE INDEX IF NOT EXISTS idx_verification_audit_run
  ON public.verification_audit_log (run_id, created_at DESC);

-- ─────────────────────────────────────────────────────────────────────────────
-- updated_at triggers
-- ─────────────────────────────────────────────────────────────────────────────

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'set_updated_at') THEN
    DROP TRIGGER IF EXISTS trg_verification_runs_updated_at ON public.verification_runs;
    CREATE TRIGGER trg_verification_runs_updated_at BEFORE UPDATE ON public.verification_runs
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

    DROP TRIGGER IF EXISTS trg_verification_documents_updated_at ON public.verification_documents;
    CREATE TRIGGER trg_verification_documents_updated_at BEFORE UPDATE ON public.verification_documents
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

    DROP TRIGGER IF EXISTS trg_verification_checks_updated_at ON public.verification_checks;
    CREATE TRIGGER trg_verification_checks_updated_at BEFORE UPDATE ON public.verification_checks
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

    DROP TRIGGER IF EXISTS trg_verification_provider_requests_updated_at ON public.verification_provider_requests;
    CREATE TRIGGER trg_verification_provider_requests_updated_at BEFORE UPDATE ON public.verification_provider_requests
      FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Row Level Security
-- ─────────────────────────────────────────────────────────────────────────────

ALTER TABLE public.verification_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_risk_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_fraud_signals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_provider_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.verification_audit_log ENABLE ROW LEVEL SECURITY;

-- verification_runs: owner read + admin/trust full
DROP POLICY IF EXISTS verification_runs_select_own ON public.verification_runs;
CREATE POLICY verification_runs_select_own ON public.verification_runs
  FOR SELECT USING (user_id = public.current_user_id() OR public.is_admin());
DROP POLICY IF EXISTS verification_runs_admin_update ON public.verification_runs;
CREATE POLICY verification_runs_admin_update ON public.verification_runs
  FOR UPDATE USING (public.is_admin()) WITH CHECK (public.is_admin());

-- verification_documents: owner read; writes happen through the service role only
DROP POLICY IF EXISTS verification_documents_select_own ON public.verification_documents;
CREATE POLICY verification_documents_select_own ON public.verification_documents
  FOR SELECT USING (user_id = public.current_user_id() OR public.is_admin());

-- verification_checks: readable by the owning user (via run) and admins
DROP POLICY IF EXISTS verification_checks_select_own ON public.verification_checks;
CREATE POLICY verification_checks_select_own ON public.verification_checks
  FOR SELECT USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.verification_runs r
      WHERE r.run_id = verification_checks.run_id
        AND r.user_id = public.current_user_id()
    )
  );

-- verification_risk_assessments: owning user + admins
DROP POLICY IF EXISTS verification_risk_select_own ON public.verification_risk_assessments;
CREATE POLICY verification_risk_select_own ON public.verification_risk_assessments
  FOR SELECT USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1 FROM public.verification_runs r
      WHERE r.run_id = verification_risk_assessments.run_id
        AND r.user_id = public.current_user_id()
    )
  );

-- fraud signals & provider requests & webhook events & audit: admins only
DROP POLICY IF EXISTS verification_fraud_signals_admin ON public.verification_fraud_signals;
CREATE POLICY verification_fraud_signals_admin ON public.verification_fraud_signals
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS verification_provider_requests_admin ON public.verification_provider_requests;
CREATE POLICY verification_provider_requests_admin ON public.verification_provider_requests
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS verification_webhook_events_admin ON public.verification_webhook_events;
CREATE POLICY verification_webhook_events_admin ON public.verification_webhook_events
  FOR ALL USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS verification_audit_admin ON public.verification_audit_log;
CREATE POLICY verification_audit_admin ON public.verification_audit_log
  FOR SELECT USING (public.is_admin());

-- ─────────────────────────────────────────────────────────────────────────────
-- Authoritative ride-publishing gate
--   Returns (may_publish, reason). A driver may publish only when an approved
--   verification run exists with every mandatory check passed and no expired
--   document. This is consumed by trip creation so a pending/failed/expired
--   verification can never publish a ride.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.driver_verification_gate(p_user_id uuid)
RETURNS TABLE (may_publish boolean, reason text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $gate$
DECLARE
  v_driver_status text;
  v_run_id uuid;
  v_run_status text;
  v_run_decision text;
  v_required_documents integer;
  v_required_checks integer;
  v_expired_documents integer;
BEGIN
  SELECT d.driver_status
    INTO v_driver_status
    FROM public.drivers d
   WHERE d.user_id = p_user_id
   LIMIT 1;

  IF v_driver_status IS NULL
     OR v_driver_status NOT IN ('approved', 'online', 'offline', 'busy')
  THEN
    RETURN QUERY SELECT false, 'Driver approval is required before publishing rides.';
    RETURN;
  END IF;

  -- The most recent run is authoritative. An older approved run must never
  -- override a later pending, rejected, or escalated re-verification.
  SELECT r.run_id, r.status, r.decision
    INTO v_run_id, v_run_status, v_run_decision
    FROM public.verification_runs r
   WHERE r.user_id = p_user_id
   ORDER BY r.created_at DESC, r.run_id DESC
   LIMIT 1;

  IF v_run_id IS NULL OR v_run_status <> 'approved' OR v_run_decision <> 'approved' THEN
    RETURN QUERY SELECT false, 'A current approved driver-verification run is required.';
    RETURN;
  END IF;

  SELECT count(DISTINCT d.document_type)
    INTO v_required_documents
    FROM public.verification_documents d
   WHERE d.run_id = v_run_id
     AND d.status = 'verified'
     AND d.document_type IN (
       'identity', 'selfie', 'driving_licence',
       'vehicle_registration', 'insurance', 'inspection'
     );

  IF v_required_documents <> 6 THEN
    RETURN QUERY SELECT false, 'All six required verification documents must be verified.';
    RETURN;
  END IF;

  SELECT count(DISTINCT c.check_type)
    INTO v_required_checks
    FROM public.verification_checks c
   WHERE c.run_id = v_run_id
     AND c.mandatory = true
     AND c.status = 'passed'
     AND c.check_type IN (
       'identity_authenticity', 'liveness', 'facial_match', 'driving_licence',
       'vehicle_registration', 'insurance', 'inspection', 'watchlist'
     );

  IF v_required_checks <> 8 THEN
    RETURN QUERY SELECT false, 'All eight mandatory verification checks must pass.';
    RETURN;
  END IF;

  -- Expiry metadata is ISO YYYY-MM-DD. Malformed expiry values fail closed.
  SELECT count(*)
    INTO v_expired_documents
    FROM public.verification_documents d
   WHERE d.run_id = v_run_id
     AND d.document_type IN ('driving_licence', 'insurance', 'inspection', 'vehicle_registration')
     AND d.status = 'verified'
     AND d.ocr_data ? 'expiry'
     AND (
       (d.ocr_data ->> 'expiry') !~ '^\d{4}-\d{2}-\d{2}$'
       OR (d.ocr_data ->> 'expiry') <= to_char(current_date, 'YYYY-MM-DD')
     );

  IF v_expired_documents > 0 THEN
    RETURN QUERY SELECT false, 'A required document has expired or has invalid expiry metadata.';
    RETURN;
  END IF;

  RETURN QUERY SELECT true, NULL::text;
END;
$gate$;

-- ─────────────────────────────────────────────────────────────────────────────
-- Retention: purge document metadata whose retention window has elapsed.
--   Binary objects in Storage are removed by a separate storage lifecycle rule;
--   this clears the metadata pointers. Intended to be scheduled via pg_cron.
-- ─────────────────────────────────────────────────────────────────────────────

CREATE OR REPLACE FUNCTION public.purge_expired_verification_documents()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $$
DECLARE
  v_count integer;
BEGIN
  DELETE FROM public.verification_documents
  WHERE retention_expires_at IS NOT NULL
    AND retention_expires_at <= timezone('utc', now());
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- These SECURITY DEFINER helpers are server-only. Never expose them as RPCs to
-- anonymous or authenticated clients.
REVOKE ALL ON FUNCTION public.driver_verification_gate(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.driver_verification_gate(uuid) TO service_role;
REVOKE ALL ON FUNCTION public.purge_expired_verification_documents() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_verification_documents() TO service_role;


-- ─────────────────────────────────────────────────────────────────────────────
-- Private document storage bucket + RLS.
--   Documents are uploaded by the client directly to this private bucket; only
--   the owning user (folder = their auth uid) and admins may read/write. The
--   edge function reads via the service role. Wrapped in exception handlers so a
--   deployment without direct storage-schema ownership never aborts the whole
--   migration (the bucket/policies can be applied out-of-band if needed).
-- ─────────────────────────────────────────────────────────────────────────────

DO $$ BEGIN
  INSERT INTO storage.buckets (id, name, public, file_size_limit)
  VALUES ('verification-documents', 'verification-documents', false, 10485760)
  ON CONFLICT (id) DO UPDATE
    SET name = EXCLUDED.name,
        public = false,
        file_size_limit = EXCLUDED.file_size_limit;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'verification: storage bucket not created: %', SQLERRM;
END $$;

DO $$ BEGIN
  DROP POLICY IF EXISTS verification_documents_storage_select ON storage.objects;
  CREATE POLICY verification_documents_storage_select ON storage.objects
    FOR SELECT USING (
      bucket_id = 'verification-documents'
      AND (auth.uid()::text = (storage.foldername(name))[1] OR public.is_admin())
    );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'verification: storage select policy not created: %', SQLERRM;
END $$;

DO $$ BEGIN
  DROP POLICY IF EXISTS verification_documents_storage_insert ON storage.objects;
  CREATE POLICY verification_documents_storage_insert ON storage.objects
    FOR INSERT WITH CHECK (
      bucket_id = 'verification-documents'
      AND auth.uid()::text = (storage.foldername(name))[1]
    );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'verification: storage insert policy not created: %', SQLERRM;
END $$;

DO $policy_update$ BEGIN
  DROP POLICY IF EXISTS verification_documents_storage_update ON storage.objects;
  CREATE POLICY verification_documents_storage_update ON storage.objects
    FOR UPDATE USING (
      bucket_id = 'verification-documents'
      AND auth.uid()::text = (storage.foldername(name))[1]
    );
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'verification: storage update policy not created: %', SQLERRM;
END $policy_update$;

-- Do not mark verification as installed if the private bucket or any required
-- storage policy could not be created by the migration role. On managed
-- Supabase projects these objects may be owned by supabase_storage_admin;
-- provision them as that owner, then rerun the migration.
DO $verify_storage$
DECLARE
  v_missing text[] := ARRAY[]::text[];
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'verification-documents' AND public = false
  ) THEN
    v_missing := array_append(v_missing, 'private storage bucket verification-documents');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'verification_documents_storage_select'
  ) THEN
    v_missing := array_append(v_missing, 'verification_documents_storage_select policy');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'verification_documents_storage_insert'
  ) THEN
    v_missing := array_append(v_missing, 'verification_documents_storage_insert policy');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'storage' AND tablename = 'objects'
      AND policyname = 'verification_documents_storage_update'
  ) THEN
    v_missing := array_append(v_missing, 'verification_documents_storage_update policy');
  END IF;

  IF cardinality(v_missing) > 0 THEN
    RAISE EXCEPTION
      'Driver verification storage is incomplete. Required objects missing: %. Create them as the storage table owner, then rerun this migration.',
      array_to_string(v_missing, ', ');
  END IF;
END
$verify_storage$;

COMMIT;