-- Intentional data-preserving rollback policy.
-- Forward-only canonical-user RPC access. Keep the reviewed authenticated bootstrap path; do not revoke it as an automatic rollback.
-- This migration is forward-only; no DDL is executed during rollback.
BEGIN;
COMMIT;
