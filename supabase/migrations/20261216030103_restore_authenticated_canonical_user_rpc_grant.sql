BEGIN;

-- The authenticated client calls this SECURITY DEFINER wrapper after sign-in.
-- Keep the helper private and expose only the auth.uid()-guarded public RPC.
REVOKE ALL ON FUNCTION public.app_ensure_canonical_user(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_ensure_canonical_user(text) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
