-- Historical compatibility migration.
--
-- The canonical security policies, triggers, and indexes from this legacy
-- migration are already included in 20260210000000_baseline_schema.sql.
-- Recreating them here causes duplicate-policy failures on clean installs.
--
-- Preserve only the two profile indexes absent from the baseline.

CREATE INDEX IF NOT EXISTS idx_profiles_city_country
  ON public.profiles(city, country);

CREATE INDEX IF NOT EXISTS idx_profiles_verified
  ON public.profiles(is_verified)
  WHERE is_verified = true;
