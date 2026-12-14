-- Run only after rolling back the internal security-alert endpoint.
-- Preserve incident records and refuse destructive rollback if any exist.
BEGIN;
DO $$
BEGIN
  IF to_regclass('public.security_alerts') IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.security_alerts LIMIT 1) THEN
    RAISE EXCEPTION 'security_alerts contains records; export and review before rollback';
  END IF;
  DROP TABLE IF EXISTS public.security_alerts;
END
$$;
COMMIT;
