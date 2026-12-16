-- Rollback stub: 20261103230701_secure_sensitive_rpc_execution
-- HIGH RISK: This migration restricts wallet/booking RPCs to service_role only.
-- Reversing re-exposes privileged functions to the Data API.
-- DBA + security review required before reversing.
BEGIN;
RAISE NOTICE 'Rollback not yet implemented -- DBA action required.';
COMMIT;
