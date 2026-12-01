-- Compatibility marker only.
-- The original migration referenced private.current_profile_id(), but the
-- private schema is not part of the canonical database. It also allowed
-- authenticated clients to insert driver and verification records directly.
-- The supported service-managed driver workflow and safe public summary view
-- are installed by 20261201160000_public_driver_summary_view.sql.
DO $migration$
BEGIN
  RAISE NOTICE 'Legacy private-schema driver policy patch retired; canonical driver permissions are installed by a forward migration.';
END
$migration$;
