-- Intentional data-preserving rollback policy.
-- Keep issue reports and audit evidence during rollback. Do not drop user-submitted records.
-- This migration is forward-only; no DDL is executed during rollback.
BEGIN;
COMMIT;
