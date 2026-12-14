BEGIN;

DO $types$
BEGIN
  IF to_regtype('public.verification_status_v2') IS NULL THEN
    CREATE TYPE public.verification_status_v2 AS ENUM
      ('unverified', 'pending', 'verified', 'rejected', 'expired');
  END IF;

  IF to_regtype('public.otp_purpose_v2') IS NULL THEN
    CREATE TYPE public.otp_purpose_v2 AS ENUM
      ('login', 'wallet_transfer', 'wallet_withdrawal', 'driver_action', 'admin_action');
  END IF;
END
$types$;

CREATE TABLE IF NOT EXISTS public.verification_records (
  verification_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  document_status public.verification_status_v2 NOT NULL DEFAULT 'pending',
  verification_level public.verification_level_v2 NOT NULL DEFAULT 'level_0',
  verification_timestamp timestamptz NOT NULL DEFAULT timezone('utc', now()),
  provider_reference text,
  document_reference text,
  reviewer_admin_id uuid,
  failure_reason text,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.otp_sessions (
  otp_session_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  phone_number text NOT NULL,
  purpose public.otp_purpose_v2 NOT NULL,
  otp_hash text NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_verification_records_user_timestamp
  ON public.verification_records (user_id, verification_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_otp_sessions_user_purpose_created
  ON public.otp_sessions (user_id, purpose, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_otp_sessions_unconsumed_expiry
  ON public.otp_sessions (expires_at)
  WHERE consumed_at IS NULL;

ALTER TABLE public.verification_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.otp_sessions ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.verification_records FROM anon, authenticated;
GRANT SELECT, INSERT ON TABLE public.verification_records TO authenticated;
GRANT ALL ON TABLE public.verification_records TO service_role;

REVOKE ALL ON TABLE public.otp_sessions FROM anon, authenticated;
GRANT ALL ON TABLE public.otp_sessions TO service_role;

DROP POLICY IF EXISTS verification_records_select_own ON public.verification_records;
CREATE POLICY verification_records_select_own
  ON public.verification_records
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS verification_records_insert_pending_self ON public.verification_records;
CREATE POLICY verification_records_insert_pending_self
  ON public.verification_records
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND document_status = 'pending'
    AND reviewer_admin_id IS NULL
    AND failure_reason IS NULL
  );

NOTIFY pgrst, 'reload schema';
COMMIT;