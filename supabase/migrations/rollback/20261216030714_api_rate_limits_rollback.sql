-- Rollback: 20261216030714_api_rate_limits
-- Drops the rate-limit table and all associated functions.
BEGIN;

DROP FUNCTION IF EXISTS public.cleanup_api_rate_limits() CASCADE;
DROP FUNCTION IF EXISTS public.reset_rate_limit(text) CASCADE;
DROP FUNCTION IF EXISTS public.consume_rate_limit(text, integer, integer) CASCADE;
DROP INDEX IF EXISTS public.idx_api_rate_limits_window_start;
DROP TABLE IF EXISTS public.api_rate_limits CASCADE;

COMMIT;
