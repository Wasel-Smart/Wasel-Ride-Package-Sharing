-- Reconcile legacy `drivers.id` tables with the canonical runtime contract.
-- Older baseline installations use `id` as the profile UUID, while current
-- services read/write `driver_id` and `user_id`. Keep existing IDs and foreign
-- keys intact, and expose a stable compatibility key for both generations.
BEGIN;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$
DECLARE
  has_legacy_id boolean;
  has_status boolean;
  has_verification_status boolean;
BEGIN
  IF to_regclass('public.drivers') IS NULL THEN
    CREATE TABLE public.drivers (
      driver_id uuid,
      user_id uuid,
      license_number text,
      driver_status text,
      verification_level text,
      background_check_status text,
      created_at timestamptz NOT NULL DEFAULT timezone('utc', now()),
      updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
    );
  END IF;

  ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS driver_id uuid;
  ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS user_id uuid;
  ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS license_number text;
  ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS driver_status text;
  ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS verification_level text;
  ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS background_check_status text;
  ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS created_at timestamptz DEFAULT timezone('utc', now());
  ALTER TABLE public.drivers ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT timezone('utc', now());

  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'drivers' AND column_name = 'id'
  ) INTO has_legacy_id;
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'drivers' AND column_name = 'status'
  ) INTO has_status;
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'drivers' AND column_name = 'verification_status'
  ) INTO has_verification_status;

  -- Preserve the profile UUID used by existing trips/FKs as the canonical
  -- driver identifier. Canonical-only schemas receive UUIDs for legacy rows.
  IF has_legacy_id THEN
    UPDATE public.drivers
    SET driver_id = COALESCE(driver_id, id, user_id, gen_random_uuid()),
        user_id = COALESCE(user_id, id)
    WHERE driver_id IS NULL OR user_id IS NULL;
  ELSE
    UPDATE public.drivers
    SET driver_id = COALESCE(driver_id, user_id, gen_random_uuid())
    WHERE driver_id IS NULL;
  END IF;

  IF to_regclass('public.users') IS NOT NULL THEN
    EXECUTE $sql$
      UPDATE public.drivers d
      SET verification_level = u.verification_level::text
      FROM public.users u
      WHERE d.user_id = u.id AND d.verification_level IS NULL
    $sql$;
  END IF;

  IF has_status AND has_verification_status THEN
    EXECUTE $sql$
      UPDATE public.drivers
      SET driver_status = CASE
        WHEN lower(COALESCE(verification_status::text, '')) = 'rejected' THEN 'rejected'
        WHEN lower(COALESCE(background_check_status::text, '')) = 'rejected' THEN 'rejected'
        WHEN lower(COALESCE(verification_status::text, '')) = 'pending' THEN 'pending_approval'
        WHEN lower(COALESCE(verification_status::text, '')) IN ('verified', 'approved')
          AND lower(COALESCE(status::text, '')) NOT IN ('online', 'busy') THEN 'approved'
        WHEN lower(COALESCE(status::text, '')) = 'online' THEN 'online'
        WHEN lower(COALESCE(status::text, '')) = 'busy' THEN 'busy'
        ELSE 'offline'
      END
      WHERE driver_status IS NULL
    $sql$;
    EXECUTE $sql$
      UPDATE public.drivers
      SET background_check_status = CASE
        WHEN lower(COALESCE(verification_status::text, '')) IN ('verified', 'approved')
          AND lower(COALESCE(background_check_status::text, '')) = 'pending' THEN 'verified'
        WHEN lower(COALESCE(verification_status::text, '')) = 'rejected'
          AND lower(COALESCE(background_check_status::text, '')) = 'pending' THEN 'rejected'
        ELSE background_check_status
      END
      WHERE background_check_status IS NULL
         OR lower(COALESCE(background_check_status::text, '')) = 'pending'
    $sql$;
  ELSIF has_status THEN
    EXECUTE $sql$
      UPDATE public.drivers
      SET driver_status = CASE lower(COALESCE(status::text, ''))
        WHEN 'online' THEN 'online'
        WHEN 'busy' THEN 'busy'
        ELSE 'offline'
      END
      WHERE driver_status IS NULL
    $sql$;
  END IF;

  UPDATE public.drivers
  SET driver_status = COALESCE(driver_status, 'pending_approval'),
      verification_level = COALESCE(verification_level, 'level_0'),
      background_check_status = COALESCE(background_check_status, 'pending'),
      created_at = COALESCE(created_at, timezone('utc', now())),
      updated_at = COALESCE(updated_at, timezone('utc', now()));
END $$;

ALTER TABLE public.drivers ALTER COLUMN driver_id SET DEFAULT gen_random_uuid();
ALTER TABLE public.drivers ALTER COLUMN driver_id SET NOT NULL;
ALTER TABLE public.drivers ALTER COLUMN driver_status SET DEFAULT 'pending_approval';
ALTER TABLE public.drivers ALTER COLUMN verification_level SET DEFAULT 'level_0';
ALTER TABLE public.drivers ALTER COLUMN background_check_status SET DEFAULT 'pending';

-- The document-submission contract currently records a license number and
-- stores the remaining license evidence in the verification workflow; older
-- baseline rows required an expiry date that the current form does not collect.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'drivers' AND column_name = 'license_expiry'
  ) THEN
    ALTER TABLE public.drivers ALTER COLUMN license_expiry DROP NOT NULL;
  END IF;
END $$;

DO $$
DECLARE
  driver_id_attnum smallint;
  user_id_attnum smallint;
BEGIN
  SELECT attnum INTO driver_id_attnum FROM pg_attribute
  WHERE attrelid = 'public.drivers'::regclass AND attname = 'driver_id' AND NOT attisdropped;
  SELECT attnum INTO user_id_attnum FROM pg_attribute
  WHERE attrelid = 'public.drivers'::regclass AND attname = 'user_id' AND NOT attisdropped;

  IF NOT EXISTS (
    SELECT 1 FROM pg_index i
    WHERE i.indrelid = 'public.drivers'::regclass
      AND i.indisunique AND i.indnkeyatts = 1 AND i.indkey[0] = driver_id_attnum
  ) THEN
    CREATE UNIQUE INDEX drivers_driver_id_compat_uidx ON public.drivers (driver_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_index i
    WHERE i.indrelid = 'public.drivers'::regclass
      AND i.indisunique AND i.indnkeyatts = 1 AND i.indkey[0] = user_id_attnum
  ) THEN
    CREATE UNIQUE INDEX drivers_user_id_compat_uidx ON public.drivers (user_id)
    WHERE user_id IS NOT NULL;
  END IF;
END $$;

-- Existing drivers.id is NOT NULL on the baseline schema. Map canonical
-- inserts (which send user_id) into that legacy key and keep all three keys
-- aligned. The canonical schema without id uses its own generated driver_id.
DO $$
DECLARE
  has_legacy_id boolean;
BEGIN
  SELECT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'drivers' AND column_name = 'id'
  ) INTO has_legacy_id;

  IF has_legacy_id THEN
    EXECUTE $function$
      CREATE OR REPLACE FUNCTION public.sync_driver_identity_compatibility()
      RETURNS trigger
      LANGUAGE plpgsql
      SET search_path = ''
      AS $body$
      BEGIN
        NEW.user_id := COALESCE(NEW.user_id, NEW.id);
        NEW.id := COALESCE(NEW.id, NEW.user_id, NEW.driver_id);
        NEW.driver_id := COALESCE(NEW.id, NEW.user_id, NEW.driver_id, gen_random_uuid());
        RETURN NEW;
      END
      $body$
    $function$;
    DROP TRIGGER IF EXISTS drivers_sync_identity_compatibility ON public.drivers;
    CREATE TRIGGER drivers_sync_identity_compatibility
      BEFORE INSERT ON public.drivers
      FOR EACH ROW EXECUTE FUNCTION public.sync_driver_identity_compatibility();
  ELSE
    EXECUTE $function$
      CREATE OR REPLACE FUNCTION public.sync_driver_identity_compatibility()
      RETURNS trigger
      LANGUAGE plpgsql
      SET search_path = ''
      AS $body$
      BEGIN
        NEW.driver_id := COALESCE(NEW.driver_id, gen_random_uuid());
        RETURN NEW;
      END
      $body$
    $function$;
    DROP TRIGGER IF EXISTS drivers_sync_identity_compatibility ON public.drivers;
    CREATE TRIGGER drivers_sync_identity_compatibility
      BEFORE INSERT ON public.drivers
      FOR EACH ROW EXECUTE FUNCTION public.sync_driver_identity_compatibility();
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.sync_driver_identity_compatibility() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF to_regclass('public.users') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
       WHERE c.conrelid = 'public.drivers'::regclass
         AND c.contype = 'f'
         AND a.attname = 'user_id'
         AND c.confrelid = 'public.users'::regclass
     ) THEN
    ALTER TABLE public.drivers
      ADD CONSTRAINT drivers_user_id_users_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE NOT VALID;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
