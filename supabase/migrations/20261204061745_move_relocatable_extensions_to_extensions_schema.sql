-- Move relocatable extensions out of the exposed public schema.
-- PostGIS is intentionally excluded: it owns geometry/geography types used by
-- production tables and must be relocated by Supabase Support without dropping it.
ALTER EXTENSION pg_trgm SET SCHEMA extensions;
ALTER EXTENSION "uuid-ossp" SET SCHEMA extensions;
