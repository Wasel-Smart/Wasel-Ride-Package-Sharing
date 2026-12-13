-- The legacy drivers.id FK points to profiles(id), but new driver rows are
-- keyed from the canonical users identity. Rebind it without changing existing
-- IDs; NOT VALID preserves historical rows while enforcing future writes.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.drivers') IS NULL OR to_regclass('public.users') IS NULL THEN
    RAISE EXCEPTION 'public.drivers and public.users must exist before rebinding driver identity';
  END IF;

  ALTER TABLE public.drivers DROP CONSTRAINT IF EXISTS drivers_id_fkey;
  ALTER TABLE public.drivers
    ADD CONSTRAINT drivers_id_fkey
    FOREIGN KEY (id) REFERENCES public.users(id) ON DELETE CASCADE NOT VALID;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
