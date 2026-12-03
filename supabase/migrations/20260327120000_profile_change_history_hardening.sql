-- Normalize profile-change auditing after the canonical users table and
-- baseline profiles table exist. This is safe both for fresh databases (where
-- the legacy January migration was skipped) and upgraded databases (where the
-- old migration may have created history rows against the retired users table).

BEGIN;

CREATE TABLE IF NOT EXISTS public.profile_change_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  field_name text NOT NULL,
  old_value text,
  new_value text,
  changed_at timestamptz NOT NULL DEFAULT now(),
  changed_by uuid NOT NULL,
  ip_address text,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Historical installs may have foreign keys to the retired users table;
-- preserve existing audit rows while directing all new rows to profiles.
DO $$
DECLARE
  fk record;
BEGIN
  FOR fk IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a
      ON a.attrelid = c.conrelid
     AND a.attnum = ANY (c.conkey)
    WHERE c.conrelid = 'public.profile_change_history'::regclass
      AND c.contype = 'f'
      AND a.attname IN ('user_id', 'changed_by')
  LOOP
    EXECUTE format(
      'ALTER TABLE public.profile_change_history DROP CONSTRAINT %I',
      fk.conname
    );
  END LOOP;
END;
$$;

ALTER TABLE public.profile_change_history
  ADD CONSTRAINT profile_change_history_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE NOT VALID;

ALTER TABLE public.profile_change_history
  ADD CONSTRAINT profile_change_history_changed_by_fkey
  FOREIGN KEY (changed_by) REFERENCES public.profiles(id) ON DELETE RESTRICT NOT VALID;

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
  FOR SELECT
  TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS profile_change_history_insert_system
  ON public.profile_change_history;

REVOKE ALL PRIVILEGES ON TABLE public.profile_change_history
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.profile_change_history TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.profile_change_history TO service_role;

CREATE OR REPLACE FUNCTION public.log_profile_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  old_data jsonb;
  new_data jsonb;
  actor_id uuid;
  changed_field text;
  old_field_value text;
  new_field_value text;
BEGIN
  old_data := to_jsonb(OLD);
  new_data := to_jsonb(NEW);
  actor_id := COALESCE(auth.uid(), NEW.id);

  FOREACH changed_field IN ARRAY ARRAY[
    'full_name',
    'email',
    'phone',
    'phone_number',
    'avatar_url'
  ]
  LOOP
    old_field_value := old_data ->> changed_field;
    new_field_value := new_data ->> changed_field;

    IF old_field_value IS DISTINCT FROM new_field_value THEN
      INSERT INTO public.profile_change_history (
        user_id,
        field_name,
        old_value,
        new_value,
        changed_by
      )
      VALUES (
        NEW.id,
        changed_field,
        CASE WHEN changed_field = 'avatar_url' THEN 'changed' ELSE old_field_value END,
        CASE WHEN changed_field = 'avatar_url' THEN 'updated' ELSE new_field_value END,
        actor_id
      );
    END IF;
  END LOOP;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.log_profile_change()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.log_profile_change() TO service_role;

CREATE OR REPLACE FUNCTION public.cleanup_old_profile_changes()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  DELETE FROM public.profile_change_history
  WHERE changed_at < pg_catalog.now() - interval '1 year';
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_old_profile_changes()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.cleanup_old_profile_changes() TO service_role;

-- Remove the obsolete trigger if the original migration attached it to the
-- legacy table before the users-table cutover.
DO $$
BEGIN
  IF to_regclass('public.legacy_users_segments') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trigger_log_profile_change ON public.legacy_users_segments';
  END IF;
  IF to_regclass('public.users') IS NOT NULL THEN
    EXECUTE 'DROP TRIGGER IF EXISTS trigger_log_profile_change ON public.users';
  END IF;
END;
$$;

DROP TRIGGER IF EXISTS trigger_log_profile_change ON public.profiles;
CREATE TRIGGER trigger_log_profile_change
  AFTER UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.log_profile_change();

COMMENT ON TABLE public.profile_change_history IS
  'Audit trail for profile field changes. Existing legacy rows are retained; new records reference public.profiles.';
COMMENT ON FUNCTION public.log_profile_change() IS
  'Logs selected profile changes using a fixed search_path and profile-scoped actor identity.';
COMMENT ON FUNCTION public.cleanup_old_profile_changes() IS
  'Removes profile change history older than one year; service-role only.';

COMMIT;
