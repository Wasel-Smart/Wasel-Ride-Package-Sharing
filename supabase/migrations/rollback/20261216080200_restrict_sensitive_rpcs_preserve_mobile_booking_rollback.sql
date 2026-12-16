-- Restore the prior migration-chain state: all three sensitive RPCs
-- were service_role-only after 20261103230701_secure_sensitive_rpc_execution.
BEGIN;
REVOKE ALL ON FUNCTION public.app_book_trip(uuid,uuid,integer,public.payment_method_v2)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_book_trip(uuid,uuid,integer,public.payment_method_v2)
  TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;
