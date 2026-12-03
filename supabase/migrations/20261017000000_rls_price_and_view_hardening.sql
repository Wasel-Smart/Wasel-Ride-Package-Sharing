-- Compatibility marker only. The original 20261017000000 migration was
-- explicitly quarantined because it targets the retired schema (trips.id,
-- bookings.seats_requested, profiles, and legacy shared KV). Replaying it
-- against the canonical production model creates invalid triggers and views.
-- The original source is retained under supabase/migrations_quarantine for
-- historical reference. Canonical booking permissions and pricing protections
-- are applied by the current production contract migrations.
DO $migration$
BEGIN
  RAISE NOTICE 'Legacy 20261017000000 hardening script is quarantined; canonical protections are installed by forward migrations.';
END
$migration$;
