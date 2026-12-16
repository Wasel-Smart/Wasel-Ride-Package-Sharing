-- Safe rollback: remove only the RPC entry point.
-- Keep reward tables, claim history, and the enum value to avoid data loss.
BEGIN;
DROP FUNCTION IF EXISTS public.app_claim_wallet_reward(uuid, text);
COMMIT;
