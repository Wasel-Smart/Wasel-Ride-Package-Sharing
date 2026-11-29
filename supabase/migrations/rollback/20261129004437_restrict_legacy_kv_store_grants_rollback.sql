-- Rollback for 20261129030000_restrict_legacy_kv_store_grants.sql.
-- Restore the prior client table privileges only if the legacy client contract
-- explicitly requires them. RLS still has no policies, so access remains denied.
DO $$
BEGIN
  IF to_regclass('public.kv_store_0b1f4071') IS NOT NULL THEN
    EXECUTE 'GRANT ALL PRIVILEGES ON TABLE public.kv_store_0b1f4071 TO anon, authenticated';
  END IF;
END $$;
