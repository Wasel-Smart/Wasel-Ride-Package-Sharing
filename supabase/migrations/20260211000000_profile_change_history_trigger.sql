BEGIN;

-- Attach the audit trigger after the baseline schema creates public.profiles.
-- The original audit migration runs before the baseline and therefore cannot
-- create a trigger against a table that does not exist yet.

DROP TRIGGER IF EXISTS trigger_log_profile_change ON public.profiles;
CREATE TRIGGER trigger_log_profile_change
  AFTER UPDATE ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.log_profile_change();

COMMIT;
