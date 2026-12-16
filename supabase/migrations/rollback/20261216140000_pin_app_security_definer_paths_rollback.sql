-- Intentional data-preserving rollback policy.
-- Forward-only search-path hardening. Keep application SECURITY DEFINER functions pinned to pg_catalog; do not restore public, pg_temp.
-- This migration is forward-only; no DDL is executed during rollback.
BEGIN;
COMMIT;
