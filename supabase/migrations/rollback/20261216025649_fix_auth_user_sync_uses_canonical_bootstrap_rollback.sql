-- Intentional data-preserving rollback policy.
-- Forward-only auth bootstrap hardening. Keep canonical-user synchronization enabled; reverting it could recreate duplicate or orphaned auth/profile records.
-- This migration is forward-only; no DDL is executed during rollback.
BEGIN;
COMMIT;
