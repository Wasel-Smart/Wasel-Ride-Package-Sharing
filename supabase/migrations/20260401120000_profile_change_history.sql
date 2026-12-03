-- Profile change history, created after the canonical users table.
-- This migration is intentionally idempotent so it also repairs environments
-- where the historical January migration was already applied.

CREATE TABLE IF NOT EXISTS public.profile_change_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  field_name text NOT NULL,
  old_value text,
  new_value text,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by uuid NOT NULL REFERENCES public.users(id),
  ip_address text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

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
  USING (public.current_user_id() = user_id);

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
  IF TG_OP = 'UPDATE' THEN
    IF OLD.full_name IS DISTINCT FROM NEW.full_name THEN
      INSERT INTO public.profile_change_history
        (user_id, field_name, old_value, new_value, changed_by)
      VALUES (NEW.id, 'full_name', OLD.full_name, NEW.full_name, NEW.id);
    END IF;

    IF OLD.email IS DISTINCT FROM NEW.email THEN
      INSERT INTO public.profile_change_history
        (user_id, field_name, old_value, new_value, changed_by)
      VALUES (NEW.id, 'email', OLD.email, NEW.email, NEW.id);
    END IF;

    IF OLD.phone_number IS DISTINCT FROM NEW.phone_number THEN
      INSERT INTO public.profile_change_history
        (user_id, field_name, old_value, new_value, changed_by)
      VALUES (NEW.id, 'phone_number', OLD.phone_number, NEW.phone_number, NEW.id);
    END IF;

    IF OLD.avatar_url IS DISTINCT FROM NEW.avatar_url THEN
      INSERT INTO public.profile_change_history
        (user_id, field_name, old_value, new_value, changed_by)
      VALUES (NEW.id, 'avatar_url', 'changed', 'updated', NEW.id);
    END IF;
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
