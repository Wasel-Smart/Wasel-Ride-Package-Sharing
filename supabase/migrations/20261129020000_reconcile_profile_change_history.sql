-- Reconcile profile history references after the canonical users table is created.
-- The older 20260125 migration is also applied in legacy production history; this
-- migration is idempotent for databases that already have its original FKs/trigger.

CREATE OR REPLACE FUNCTION public.log_profile_change()
RETURNS TRIGGER AS $$
DECLARE
  field_name TEXT;
  old_text TEXT;
  new_text TEXT;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    FOREACH field_name IN ARRAY ARRAY['full_name', 'email', 'phone_number', 'avatar_url'] LOOP
      old_text := to_jsonb(OLD) ->> field_name;
      new_text := to_jsonb(NEW) ->> field_name;
      IF old_text IS DISTINCT FROM new_text THEN
        INSERT INTO public.profile_change_history
          (user_id, field_name, old_value, new_value, changed_by)
        VALUES
          (NEW.id, field_name, old_text, new_text, NEW.id);
      END IF;
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp;

DO $$
BEGIN
  IF to_regclass('public.users') IS NULL OR to_regclass('public.profile_change_history') IS NULL THEN
    RETURN;
  END IF;

  -- Fail explicitly rather than attaching foreign keys over orphaned audit
  -- records. Any legacy identity mapping must be reconciled before production.
  IF EXISTS (
    SELECT 1 FROM public.profile_change_history h
    LEFT JOIN public.users u ON u.id = h.user_id
    WHERE u.id IS NULL
  ) OR EXISTS (
    SELECT 1 FROM public.profile_change_history h
    LEFT JOIN public.users u ON u.id = h.changed_by
    WHERE u.id IS NULL
  ) THEN
    RAISE EXCEPTION 'Profile history contains user IDs absent from canonical public.users; reconcile identities before applying this migration.';
  END IF;

  -- Earlier deployments may have these constraints pointing at the renamed
  -- legacy_users_segments table. Rebind them to the canonical users table.
  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profile_change_history'::regclass
      AND conname = 'profile_change_history_user_id_fkey'
      AND confrelid <> 'public.users'::regclass
  ) THEN
    ALTER TABLE public.profile_change_history
      DROP CONSTRAINT profile_change_history_user_id_fkey;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profile_change_history'::regclass
      AND conname = 'profile_change_history_user_id_fkey'
      AND confrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.profile_change_history
      ADD CONSTRAINT profile_change_history_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profile_change_history'::regclass
      AND conname = 'profile_change_history_changed_by_fkey'
      AND confrelid <> 'public.users'::regclass
  ) THEN
    ALTER TABLE public.profile_change_history
      DROP CONSTRAINT profile_change_history_changed_by_fkey;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profile_change_history'::regclass
      AND conname = 'profile_change_history_changed_by_fkey'
      AND confrelid = 'public.users'::regclass
  ) THEN
    ALTER TABLE public.profile_change_history
      ADD CONSTRAINT profile_change_history_changed_by_fkey
      FOREIGN KEY (changed_by) REFERENCES public.users(id);
  END IF;

  IF to_regclass('public.legacy_users_segments') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trigger_log_profile_change ON public.legacy_users_segments;
  END IF;
  DROP TRIGGER IF EXISTS trigger_log_profile_change ON public.users;
  CREATE TRIGGER trigger_log_profile_change
    AFTER UPDATE ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.log_profile_change();
END $$;
