-- Pin SECURITY DEFINER rate-limit functions to a trusted search path.
-- Their table references are schema-qualified; pg_catalog is sufficient for
-- built-in functions and prevents public-schema object shadowing.
BEGIN;

ALTER FUNCTION public.consume_rate_limit(text, integer, integer)
  SET search_path = pg_catalog;

ALTER FUNCTION public.reset_rate_limit(text)
  SET search_path = pg_catalog;

NOTIFY pgrst, 'reload schema';
COMMIT;
