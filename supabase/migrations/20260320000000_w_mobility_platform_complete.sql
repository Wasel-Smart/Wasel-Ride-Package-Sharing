-- Legacy W Mobility Platform schema retired in favor of the canonical
-- production operating model introduced by 20260327090000_production_operating_model.sql.
--
-- The original file attempted to recreate public.users, public.trips,
-- public.packages, and other tables already created by the consolidated
-- baseline, then installed a second incompatible set of enums, triggers,
-- policies, and views. It failed clean database resets (duplicate trip_status)
-- and its foreign keys followed legacy table renames.
--
-- The canonical schema is created by the baseline + 20260326080000 legacy
-- cutover + 20260327090000 production operating model. The supplemental
-- service-owned tables still used by Wasel are created with canonical
-- references in 20261201090000_canonical_growth_and_mobility_tables.sql.
DO $migration$
BEGIN
  RAISE NOTICE 'Legacy W Mobility schema retired; canonical production operating model owns these tables.';
END
$migration$;
