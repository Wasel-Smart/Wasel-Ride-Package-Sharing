-- Rollback: 20261216090000_create_issue_reports
-- Drops the issue_reports table and all associated policies and indexes.
BEGIN;

DROP TABLE IF EXISTS public.issue_reports CASCADE;

COMMIT;
