-- Rollback: 20261216025649_fix_auth_user_sync_uses_canonical_bootstrap
-- Removes the trigger and drops the function replacement.
-- WARNING: auth.users will no longer sync to canonical users after rollback.
BEGIN;

DROP TRIGGER IF EXISTS on_auth_user_synced_to_canonical ON auth.users;
DROP FUNCTION IF EXISTS public.sync_auth_user_to_canonical_user();

COMMIT;
