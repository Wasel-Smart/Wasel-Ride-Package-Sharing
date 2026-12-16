-- Intentional data-preserving rollback policy.
-- Keep rate-limit state and tables during rollback. Dropping them would erase abuse-control history and weaken protections.
-- This migration is forward-only; no DDL is executed during rollback.
BEGIN;
COMMIT;
