-- Intentional data-preserving rollback policy.
-- The regionalization migration may contain migrated user data and expanded schemas. Keep its changes during rollback; reverse only through a separately reviewed, data-preserving migration.
-- This migration is forward-only; no DDL is executed during rollback.
BEGIN;
COMMIT;
