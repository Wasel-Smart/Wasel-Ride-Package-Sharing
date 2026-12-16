-- Rollback: 20260302_regionalization_schema
-- Drops all tables and types created by the regionalization schema migration.
BEGIN;

DROP TABLE IF EXISTS public.region_configs CASCADE;
DROP TABLE IF EXISTS public.country_configs CASCADE;
DROP TABLE IF EXISTS public.countries CASCADE;

COMMIT;
