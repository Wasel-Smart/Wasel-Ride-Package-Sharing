-- Migration: Profile Change History Tracking (legacy layout)
-- Description: Adds comprehensive audit trail for profile updates
-- Author: Amazon Q
-- Date: 2026-01-XX
--
-- GUARDED: this migration targets databases that already have public.users (the
-- pre-baseline layout). On a FRESH project public.users is only created later by
-- 20260320000000_w_mobility_platform_complete.sql, so running this first fails with
-- 'relation "public.users" does not exist'. The consolidated baseline
-- (20260210000000_baseline_schema.sql) creates profile_change_history against
-- public.profiles, so on a fresh database there is nothing to do here.
-- Existing databases already recorded this version and never re-run it.

DO $legacy$
BEGIN
  IF to_regclass('public.users') IS NULL THEN
    RAISE NOTICE 'Skipping 20260125000000_profile_change_history: public.users not present (fresh database); the baseline migration supplies this table.';
    RETURN;
  END IF;

  -- Create profile_change_history table
  CREATE TABLE IF NOT EXISTS public.profile_change_history (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
    field_name TEXT NOT NULL,
    old_value TEXT,
    new_value TEXT,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    changed_by UUID NOT NULL REFERENCES public.users(id),
    ip_address TEXT,
    user_agent TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  );

  -- Create indexes for performance
  CREATE INDEX IF NOT EXISTS idx_profile_change_history_user_id ON public.profile_change_history(user_id);
  CREATE INDEX IF NOT EXISTS idx_profile_change_history_changed_at ON public.profile_change_history(changed_at DESC);
  CREATE INDEX IF NOT EXISTS idx_profile_change_history_field_name ON public.profile_change_history(field_name);

  -- Enable Row Level Security
  ALTER TABLE public.profile_change_history ENABLE ROW LEVEL SECURITY;

  -- RLS Policy: Users can view their own change history
  DROP POLICY IF EXISTS profile_change_history_select_own ON public.profile_change_history;
  CREATE POLICY profile_change_history_select_own
    ON public.profile_change_history
    FOR SELECT
    USING (auth.uid() = user_id);

  -- RLS Policy: System can insert change records
  DROP POLICY IF EXISTS profile_change_history_insert_system ON public.profile_change_history;
  CREATE POLICY profile_change_history_insert_system
    ON public.profile_change_history
    FOR INSERT
    WITH CHECK (auth.uid() = changed_by);

  -- Grant permissions
  GRANT SELECT ON public.profile_change_history TO authenticated;
  GRANT INSERT ON public.profile_change_history TO authenticated;

  COMMENT ON TABLE public.profile_change_history IS 'Audit trail for profile field changes with metadata';

  -- Create function to automatically log profile changes
  CREATE OR REPLACE FUNCTION public.log_profile_change()
  RETURNS TRIGGER AS $fn$
  BEGIN
    -- Log changes for specific fields
    IF (TG_OP = 'UPDATE') THEN
      IF (OLD.full_name IS DISTINCT FROM NEW.full_name) THEN
        INSERT INTO public.profile_change_history (user_id, field_name, old_value, new_value, changed_by)
        VALUES (NEW.id, 'full_name', OLD.full_name, NEW.full_name, NEW.id);
      END IF;

      IF (OLD.email IS DISTINCT FROM NEW.email) THEN
        INSERT INTO public.profile_change_history (user_id, field_name, old_value, new_value, changed_by)
        VALUES (NEW.id, 'email', OLD.email, NEW.email, NEW.id);
      END IF;

      IF (OLD.phone_number IS DISTINCT FROM NEW.phone_number) THEN
        INSERT INTO public.profile_change_history (user_id, field_name, old_value, new_value, changed_by)
        VALUES (NEW.id, 'phone_number', OLD.phone_number, NEW.phone_number, NEW.id);
      END IF;

      IF (OLD.avatar_url IS DISTINCT FROM NEW.avatar_url) THEN
        INSERT INTO public.profile_change_history (user_id, field_name, old_value, new_value, changed_by)
        VALUES (NEW.id, 'avatar_url', 'changed', 'updated', NEW.id);
      END IF;
    END IF;

    RETURN NEW;
  END;
  $fn$ LANGUAGE plpgsql SECURITY DEFINER;

  -- Create trigger on users table
  DROP TRIGGER IF EXISTS trigger_log_profile_change ON public.users;
  CREATE TRIGGER trigger_log_profile_change
    AFTER UPDATE ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.log_profile_change();

  -- Add retention policy (keeps last 1 year of history)
  CREATE OR REPLACE FUNCTION public.cleanup_old_profile_changes()
  RETURNS void AS $fn$
  BEGIN
    DELETE FROM public.profile_change_history
    WHERE changed_at < NOW() - INTERVAL '1 year';
  END;
  $fn$ LANGUAGE plpgsql SECURITY DEFINER;

  COMMENT ON FUNCTION public.log_profile_change() IS 'Automatically logs profile field changes to audit trail';
  COMMENT ON FUNCTION public.cleanup_old_profile_changes() IS 'Removes profile change history older than 1 year';
END
$legacy$;
