-- Intentional data-preserving rollback policy.
-- Forward-only security hardening. Keep the hardened wallet posting and function protections; restoring the earlier implementation would weaken financial integrity.
-- This migration is forward-only; no DDL is executed during rollback.
BEGIN;
COMMIT;
