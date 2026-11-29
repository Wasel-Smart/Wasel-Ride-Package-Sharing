-- The legacy Figma Make KV store is accessed by the Edge Function with
-- service_role. RLS has no client policies; remove unnecessary client grants.
DO $$
BEGIN
  IF to_regclass('public.kv_store_0b1f4071') IS NOT NULL THEN
    EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE public.kv_store_0b1f4071 FROM anon, authenticated, PUBLIC';
  END IF;
END $$;
