-- Refuses to discard verification evidence or uploaded documents.
BEGIN;
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM public.driver_verification_cases LIMIT 1)
 OR EXISTS (SELECT 1 FROM public.driver_verification_documents LIMIT 1)
 OR EXISTS (SELECT 1 FROM public.driver_verification_audit_events LIMIT 1) THEN
  RAISE EXCEPTION 'Rollback blocked: export and retention-review verification data before removal.';
 END IF;
 IF EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id='driver-verification' LIMIT 1) THEN
  RAISE EXCEPTION 'Rollback blocked: private verification bucket is not empty.';
 END IF;
END
$$;
DO $$
BEGIN
 IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
  ALTER PUBLICATION supabase_realtime DROP TABLE IF EXISTS public.driver_verification_progress;
 END IF;
END
$$;
DELETE FROM storage.buckets WHERE id='driver-verification';
DROP TABLE IF EXISTS public.driver_verification_jobs;
DROP TABLE IF EXISTS public.driver_verification_webhook_events;
DROP TABLE IF EXISTS public.driver_verification_audit_events;
DROP TABLE IF EXISTS public.driver_verification_vehicles;
DROP TABLE IF EXISTS public.driver_verification_checks;
DROP TABLE IF EXISTS public.driver_verification_documents;
DROP TABLE IF EXISTS public.driver_verification_progress;
DROP TABLE IF EXISTS public.driver_verification_cases;
COMMIT;
