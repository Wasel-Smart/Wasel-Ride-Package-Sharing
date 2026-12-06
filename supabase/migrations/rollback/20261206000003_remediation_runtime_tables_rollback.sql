-- Rollback for 20261206000000_remediation_runtime_tables.sql
BEGIN;

DROP TABLE IF EXISTS public.wallet_reward_claims;
DROP TABLE IF EXISTS public.wallet_rewards;
DROP TABLE IF EXISTS public.emergency_contacts;
DROP TABLE IF EXISTS public.scheduled_pickups;
DROP TABLE IF EXISTS public.bus_bookings;

ALTER TABLE public.vehicles
  DROP COLUMN IF EXISTS registration_document_url,
  DROP COLUMN IF EXISTS insurance_expiry,
  DROP COLUMN IF EXISTS is_active,
  DROP COLUMN IF EXISTS color,
  DROP COLUMN IF EXISTS year,
  DROP COLUMN IF EXISTS model,
  DROP COLUMN IF EXISTS make;

COMMIT;
