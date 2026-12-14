-- Run only after rolling back application code that reads/writes these tables.
-- Preserve user verification data: refuse to drop either table when it is non-empty.
BEGIN;
DO $$
BEGIN
  IF to_regclass('public.otp_sessions') IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.otp_sessions LIMIT 1) THEN
    RAISE EXCEPTION 'otp_sessions contains data; export and review before rollback';
  END IF;
  IF to_regclass('public.verification_records') IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.verification_records LIMIT 1) THEN
    RAISE EXCEPTION 'verification_records contains data; export and review before rollback';
  END IF;
  DROP TABLE IF EXISTS public.otp_sessions;
  DROP TABLE IF EXISTS public.verification_records;
  DROP TYPE IF EXISTS public.otp_purpose_v2;
  DROP TYPE IF EXISTS public.verification_status_v2;
END
$$;
COMMIT;
