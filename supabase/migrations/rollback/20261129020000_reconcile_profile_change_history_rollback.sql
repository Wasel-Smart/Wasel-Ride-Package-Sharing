-- Rollback for 20261129020000_reconcile_profile_change_history.sql.
DO $$
BEGIN
  IF to_regclass('public.users') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trigger_log_profile_change ON public.users;
  END IF;
  IF to_regclass('public.profile_change_history') IS NOT NULL THEN
    ALTER TABLE public.profile_change_history
      DROP CONSTRAINT IF EXISTS profile_change_history_changed_by_fkey;
    ALTER TABLE public.profile_change_history
      DROP CONSTRAINT IF EXISTS profile_change_history_user_id_fkey;
  END IF;
END $$;
