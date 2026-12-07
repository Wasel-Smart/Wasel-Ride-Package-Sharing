-- Regionalization schema was consolidated into 20260210000000_baseline_schema.sql.
-- That baseline already creates countries, country_configs, currencies, indexes,
-- RLS policies, seed data, and helper functions. Replaying the original standalone
-- migration after the baseline caused duplicate-index failures on clean databases.
-- Keep this historical timestamp as a no-op so migration ordering remains stable.
DO $$
BEGIN
  RAISE NOTICE 'Regionalization schema already provided by consolidated baseline migration';
END $$;
