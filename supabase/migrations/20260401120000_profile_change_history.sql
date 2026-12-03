-- Profile change history uses the auth user ID, which is the stable identity
-- shared by public.profiles.id and public.users.auth_user_id.
-- This migration also upgrades older installations whose January migration
-- attached the history table directly to public.users.id.

CREATE TABLE IF NOT EXISTS public.profile_change_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  field_name text NOT NULL,
  old_value text,
  new_value text,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by uuid NOT NULL REFERENCES public.profiles(id),
  ip_address text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- If an older installation has foreign keys to the canonical users table,
-- translate those IDs to their auth.users identity before moving the FKs to
-- public.profiles. The clean-replay schema already points at public.profiles,
-- so this block is a no-op there.
DO $$
DECLARE
  v_user_id_att smallint;
  v_changed_by_att smallint;
  v_constraint record;
  v_has_user_id_fk boolean := false;
  v_has_changed_by_fk boolean := false;
BEGIN
  SELECT attnum INTO v_user_id_att
  FROM pg_attribute
  WHERE attrelid = 'public.profile_change_history'::regclass
    AND attname = 'user_id' AND NOT attisdropped;

  SELECT attnum INTO v_changed_by_att
  FROM pg_attribute
  WHERE attrelid = 'public.profile_change_history'::regclass
    AND attname = 'changed_by' AND NOT attisdropped;

  FOR v_constraint IN
    SELECT conname, conkey
    FROM pg_constraint
    WHERE conrelid = 'public.profile_change_history'::regclass
      AND contype = 'f'
      AND confrelid = 'public.users'::regclass
  LOOP
    v_has_user_id_fk := v_has_user_id_fk OR v_user_id_att = ANY(v_constraint.conkey);
    v_has_changed_by_fk := v_has_changed_by_fk OR v_changed_by_att = ANY(v_constraint.conkey);

    -- Drop the legacy FK before translating values; otherwise the update is
    -- checked against the old public.users.id reference and fails.
    EXECUTE format(
      'ALTER TABLE public.profile_change_history DROP CONSTRAINT %I',
      v_constraint.conname
    );
  END LOOP;

  IF v_has_user_id_fk THEN
    UPDATE public.profile_change_history h
    SET user_id = u.auth_user_id
    FROM public.users u
    WHERE h.user_id = u.id
      AND u.auth_user_id IS NOT NULL;
  END IF;

  IF v_has_changed_by_fk THEN
    UPDATE public.profile_change_history h
    SET changed_by = u.auth_user_id
    FROM public.users u
    WHERE h.changed_by = u.id
      AND u.auth_user_id IS NOT NULL;
  END IF;
END;
$$;

-- Ensure both identity columns reference the same stable auth identity.
DO $$
BEGIN
  -- Fail with a clear diagnostic instead of silently discarding audit history
  -- if a legacy user row cannot be mapped to an authenticated profile.
  IF EXISTS (
    SELECT 1
    FROM public.profile_change_history h
    LEFT JOIN public.profiles p ON p.id = h.user_id
    WHERE p.id IS NULL
  ) OR EXISTS (
    SELECT 1
    FROM public.profile_change_history h
    LEFT JOIN public.profiles p ON p.id = h.changed_by
    WHERE p.id IS NULL
  ) THEN
    RAISE EXCEPTION
      'Profile history contains IDs without a matching public.profiles row; reconcile legacy user IDs before applying this migration';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profile_change_history'::regclass
      AND conname = 'profile_change_history_user_id_fkey'
  ) THEN
    ALTER TABLE public.profile_change_history
      ADD CONSTRAINT profile_change_history_user_id_fkey
      FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.profile_change_history'::regclass
      AND conname = 'profile_change_history_changed_by_fkey'
  ) THEN
    ALTER TABLE public.profile_change_history
      ADD CONSTRAINT profile_change_history_changed_by_fkey
      FOREIGN KEY (changed_by) REFERENCES public.profiles(id) ON DELETE CASCADE;
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_profile_change_history_user_id
  ON public.profile_change_history(user_id);
CREATE INDEX IF NOT EXISTS idx_profile_change_history_changed_at
  ON public.profile_change_history(changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_profile_change_history_field_name
  ON public.profile_change_history(field_name);

ALTER TABLE public.profile_change_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS profile_change_history_select_own
  ON public.profile_change_history;
CREATE POLICY profile_change_history_select_own
  ON public.profile_change_history
  FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

-- Audit rows are written only by the SECURITY DEFINER trigger, never directly
-- by an end user. This prevents users from forging their own audit history.
DROP POLICY IF EXISTS profile_change_history_insert_system
  ON public.profile_change_history;
REVOKE ALL ON TABLE public.profile_change_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.profile_change_history TO authenticated;

CREATE OR REPLACE FUNCTION public.log_profile_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  -- Some imported/system-created user records may not yet be linked to auth.
  -- They have no authenticated owner, so do not write an unscoped audit row.
  IF NEW.auth_user_id IS NULL THEN
    RETURN NEW;
  END IF;

  IF OLD.full_name IS DISTINCT FROM NEW.full_name THEN
    INSERT INTO public.profile_change_history
      (user_id, field_name, old_value, new_value, changed_by)
    VALUES (NEW.auth_user_id, 'full_name', OLD.full_name, NEW.full_name, NEW.auth_user_id);
  END IF;

  IF OLD.email IS DISTINCT FROM NEW.email THEN
    INSERT INTO public.profile_change_history
      (user_id, field_name, old_value, new_value, changed_by)
    VALUES (NEW.auth_user_id, 'email', OLD.email, NEW.email, NEW.auth_user_id);
  END IF;

  IF OLD.phone_number IS DISTINCT FROM NEW.phone_number THEN
    INSERT INTO public.profile_change_history
      (user_id, field_name, old_value, new_value, changed_by)
    VALUES (NEW.auth_user_id, 'phone_number', OLD.phone_number, NEW.phone_number, NEW.auth_user_id);
  END IF;

  IF OLD.avatar_url IS DISTINCT FROM NEW.avatar_url THEN
    INSERT INTO public.profile_change_history
      (user_id, field_name, old_value, new_value, changed_by)
    VALUES (NEW.auth_user_id, 'avatar_url', 'changed', 'updated', NEW.auth_user_id);
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.log_profile_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trigger_log_profile_change ON public.users;
CREATE TRIGGER trigger_log_profile_change
  AFTER UPDATE ON public.users
  FOR EACH ROW
  EXECUTE FUNCTION public.log_profile_change();

CREATE OR REPLACE FUNCTION public.cleanup_old_profile_changes()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
BEGIN
  DELETE FROM public.profile_change_history
  WHERE changed_at < now() - interval '1 year';
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_old_profile_changes() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_old_profile_changes() TO service_role;

COMMENT ON TABLE public.profile_change_history IS
  'Audit trail for profile field changes with metadata';
COMMENT ON FUNCTION public.log_profile_change() IS
  'Automatically logs changes to canonical user profile fields';
COMMENT ON FUNCTION public.cleanup_old_profile_changes() IS
  'Removes profile change history older than one year';
