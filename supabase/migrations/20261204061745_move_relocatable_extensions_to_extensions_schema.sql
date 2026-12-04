-- Move relocatable extensions out of the exposed public schema.
-- Safe for both fresh installations (already in extensions) and existing installs.
-- PostGIS is intentionally excluded: it owns geometry/geography types used by
-- production tables and must be relocated by Supabase Support without dropping it.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_extension e
    JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'pg_trgm' AND n.nspname <> 'extensions'
  ) THEN
    EXECUTE 'ALTER EXTENSION pg_trgm SET SCHEMA extensions';
  END IF;

  IF EXISTS (
    SELECT 1 FROM pg_extension e
    JOIN pg_namespace n ON n.oid = e.extnamespace
    WHERE e.extname = 'uuid-ossp' AND n.nspname <> 'extensions'
  ) THEN
    EXECUTE 'ALTER EXTENSION "uuid-ossp" SET SCHEMA extensions';
  END IF;
END
$$;
