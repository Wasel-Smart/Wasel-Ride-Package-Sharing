-- Rollback: enforce_final_profile_privileges
-- Restores SELECT on public.profiles to authenticated and anon.
-- WARNING: this re-exposes legacy profile data to the Data API.
-- Only run this if the application fully depends on direct profile reads
-- and the Edge API migration is not yet complete.

BEGIN;

GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT SELECT ON TABLE public.profiles TO anon;

COMMIT;
