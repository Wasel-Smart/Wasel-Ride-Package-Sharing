-- Production-safe smoke test for the legacy drivers.id compatibility trigger.
-- Uses a temporary table and rolls back every statement; no application rows
-- are read or changed.
BEGIN;

CREATE TEMP TABLE driver_identity_compat_smoke (
  id uuid NOT NULL,
  driver_id uuid DEFAULT gen_random_uuid(),
  user_id uuid
);

CREATE TRIGGER driver_identity_compat_smoke_sync
  BEFORE INSERT ON driver_identity_compat_smoke
  FOR EACH ROW EXECUTE FUNCTION public.sync_driver_identity_compatibility();

DO $$
DECLARE
  expected_user_id uuid := gen_random_uuid();
  inserted_row record;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'drivers' AND column_name = 'driver_id'
  ) OR NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'drivers' AND column_name = 'user_id'
  ) OR NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
    WHERE c.conrelid = 'public.drivers'::regclass
      AND c.conname = 'drivers_id_fkey'
      AND c.contype = 'f'
      AND c.confrelid = 'public.users'::regclass
      AND a.attname = 'id'
  ) THEN
    RAISE EXCEPTION 'public.drivers identity schema is not reconciled';
  END IF;

  INSERT INTO driver_identity_compat_smoke (user_id)
  VALUES (expected_user_id)
  RETURNING * INTO inserted_row;

  IF inserted_row.id IS DISTINCT FROM expected_user_id
     OR inserted_row.driver_id IS DISTINCT FROM expected_user_id THEN
    RAISE EXCEPTION 'legacy id/user_id/driver_id keys did not reconcile';
  END IF;
END $$;

ROLLBACK;
