-- Rollback: 20261216030103_restore_authenticated_canonical_user_rpc_grant
-- Reverts the GRANT, restoring the previous REVOKE-only state.
BEGIN;

REVOKE EXECUTE ON FUNCTION public.app_ensure_canonical_user(text) FROM authenticated;

COMMIT;
