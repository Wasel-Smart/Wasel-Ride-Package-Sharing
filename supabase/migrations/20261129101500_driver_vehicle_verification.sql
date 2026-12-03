-- Wasel driver and vehicle verification: additive, isolated, fail-closed foundation.
-- Do not apply to production until repository/database migration drift is reconciled.
BEGIN;
CREATE TABLE IF NOT EXISTS public.driver_verification_cases (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','processing','pending_external','manual_review','approved','rejected','expired')),
 risk_score smallint NOT NULL DEFAULT 0 CHECK (risk_score BETWEEN 0 AND 100),
 risk_reasons text[] NOT NULL DEFAULT '{}',
 idempotency_key text NOT NULL,
 details_ciphertext text,
 details_iv text,
 encryption_key_version smallint,
 submitted_at timestamptz,
 reviewed_at timestamptz,
 reviewer_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 reviewer_note text,
 expires_at timestamptz,
 due_at timestamptz NOT NULL DEFAULT (now() + interval '15 minutes'),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (user_id, idempotency_key),
 CHECK ((details_ciphertext IS NULL) = (details_iv IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS driver_verification_one_open_case_per_user
 ON public.driver_verification_cases(user_id)
 WHERE status NOT IN ('approved','rejected','expired');
CREATE INDEX IF NOT EXISTS driver_verification_cases_queue_idx ON public.driver_verification_cases(status, created_at);
CREATE INDEX IF NOT EXISTS driver_verification_cases_user_idx ON public.driver_verification_cases(user_id, created_at DESC);

-- Browser-readable progress only: no PII, document paths, risk details, or provider payloads.
CREATE TABLE IF NOT EXISTS public.driver_verification_progress (
 case_id uuid PRIMARY KEY REFERENCES public.driver_verification_cases(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','processing','pending_external','manual_review','approved','rejected','expired')),
 progress_percent smallint NOT NULL DEFAULT 0 CHECK (progress_percent BETWEEN 0 AND 100),
 completed_items smallint NOT NULL DEFAULT 0 CHECK (completed_items >= 0),
 total_items smallint NOT NULL DEFAULT 0 CHECK (total_items >= 0),
 next_action text NOT NULL DEFAULT 'Upload the required documents',
 due_at timestamptz,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS driver_verification_progress_user_idx ON public.driver_verification_progress(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.driver_verification_documents (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 case_id uuid NOT NULL REFERENCES public.driver_verification_cases(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 document_type text NOT NULL CHECK (document_type IN ('identity_front','identity_back','selfie','driving_license_front','driving_license_back','vehicle_registration','insurance_certificate','vehicle_inspection','owner_authorization')),
 storage_path text NOT NULL UNIQUE,
 sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
 content_type text NOT NULL CHECK (content_type IN ('application/pdf','image/jpeg','image/png')),
 byte_size integer NOT NULL CHECK (byte_size BETWEEN 1 AND 15728640),
 status text NOT NULL DEFAULT 'uploaded' CHECK (status IN ('pending_upload','uploaded','processing','manual_review','verified','rejected','unavailable')),
 extracted_data_ciphertext text,
 extracted_data_iv text,
 encryption_key_version smallint,
 retention_until timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((extracted_data_ciphertext IS NULL) = (extracted_data_iv IS NULL))
);
CREATE INDEX IF NOT EXISTS driver_verification_documents_case_idx ON public.driver_verification_documents(case_id, document_type, created_at DESC);
CREATE INDEX IF NOT EXISTS driver_verification_documents_hash_idx ON public.driver_verification_documents(sha256, document_type);

CREATE TABLE IF NOT EXISTS public.driver_verification_checks (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 case_id uuid NOT NULL REFERENCES public.driver_verification_cases(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 check_type text NOT NULL CHECK (check_type IN ('identity','liveness','face_match','document_ocr','document_authenticity','driving_license_registry','vehicle_registry','insurance_registry','vehicle_inspection_registry','ownership_or_authorization','fraud_screening')),
 provider text NOT NULL,
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','passed','failed','manual_review','unavailable','retrying')),
 provider_reference text,
 provider_operation_url text,
 provider_metadata_ciphertext text,
 provider_metadata_iv text,
 retry_count integer NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
 next_attempt_at timestamptz,
 last_error_code text,
 checked_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (case_id, check_type, provider),
 CHECK ((provider_metadata_ciphertext IS NULL) = (provider_metadata_iv IS NULL))
);
CREATE INDEX IF NOT EXISTS driver_verification_checks_case_idx ON public.driver_verification_checks(case_id, check_type);
CREATE INDEX IF NOT EXISTS driver_verification_checks_retry_idx ON public.driver_verification_checks(status, next_attempt_at) WHERE status IN ('pending','retrying');

CREATE TABLE IF NOT EXISTS public.driver_verification_vehicles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 case_id uuid NOT NULL REFERENCES public.driver_verification_cases(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 plate_hash text NOT NULL CHECK (plate_hash ~ '^[0-9a-f]{64}$'),
 vehicle_details_ciphertext text NOT NULL,
 vehicle_details_iv text NOT NULL,
 encryption_key_version smallint NOT NULL,
 ownership_type text NOT NULL CHECK (ownership_type IN ('self','authorized')),
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected','manual_review','unavailable')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS driver_verification_vehicles_plate_idx ON public.driver_verification_vehicles(plate_hash);

CREATE TABLE IF NOT EXISTS public.driver_verification_audit_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 case_id uuid REFERENCES public.driver_verification_cases(id) ON DELETE SET NULL,
 user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 actor_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
 action text NOT NULL,
 outcome text NOT NULL,
 metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS driver_verification_audit_case_idx ON public.driver_verification_audit_events(case_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.driver_verification_webhook_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 provider text NOT NULL,
 provider_event_id text NOT NULL,
 payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
 signature_verified boolean NOT NULL,
 processed_at timestamptz,
 processing_error text,
 received_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (provider, provider_event_id)
);

CREATE TABLE IF NOT EXISTS public.driver_verification_jobs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 case_id uuid NOT NULL REFERENCES public.driver_verification_cases(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 job_type text NOT NULL CHECK (job_type IN ('document_ocr','evaluate_case','retention_cleanup')),
 document_id uuid REFERENCES public.driver_verification_documents(id) ON DELETE CASCADE,
 idempotency_key text NOT NULL UNIQUE,
 status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','completed','failed','dead_letter')),
 attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
 max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
 next_attempt_at timestamptz NOT NULL DEFAULT now(),
 locked_at timestamptz,
 provider_operation_url text,
 last_error_code text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS driver_verification_jobs_claim_idx ON public.driver_verification_jobs(status, next_attempt_at, created_at) WHERE status IN ('pending','processing');

ALTER TABLE public.driver_verification_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_verification_cases FORCE ROW LEVEL SECURITY;
ALTER TABLE public.driver_verification_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_verification_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_verification_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE public.driver_verification_checks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_verification_checks FORCE ROW LEVEL SECURITY;
ALTER TABLE public.driver_verification_vehicles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_verification_vehicles FORCE ROW LEVEL SECURITY;
ALTER TABLE public.driver_verification_audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_verification_audit_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.driver_verification_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_verification_webhook_events FORCE ROW LEVEL SECURITY;
ALTER TABLE public.driver_verification_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_verification_jobs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS driver_verification_progress_owner_read ON public.driver_verification_progress;
CREATE POLICY driver_verification_progress_owner_read ON public.driver_verification_progress
 FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
REVOKE ALL ON TABLE public.driver_verification_cases FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.driver_verification_documents FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.driver_verification_checks FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.driver_verification_vehicles FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.driver_verification_audit_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.driver_verification_webhook_events FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.driver_verification_jobs FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.driver_verification_progress FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.driver_verification_progress TO authenticated;
GRANT ALL ON TABLE public.driver_verification_cases, public.driver_verification_progress, public.driver_verification_documents, public.driver_verification_checks, public.driver_verification_vehicles, public.driver_verification_audit_events, public.driver_verification_webhook_events, public.driver_verification_jobs TO service_role;

-- Identity columns use sequences; service_role needs explicit sequence privileges
-- when inserting audit and provider webhook events.
REVOKE ALL ON SEQUENCE
  public.driver_verification_audit_events_id_seq,
  public.driver_verification_webhook_events_id_seq
FROM PUBLIC, anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE
  public.driver_verification_audit_events_id_seq,
  public.driver_verification_webhook_events_id_seq
TO service_role;

INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES ('driver-verification','driver-verification',false,15728640,ARRAY['application/pdf','image/jpeg','image/png']::text[])
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
  BEGIN
   ALTER PUBLICATION supabase_realtime ADD TABLE public.driver_verification_progress;
  EXCEPTION WHEN duplicate_object THEN NULL;
  END;
 END IF;
END
$$;
COMMIT;
