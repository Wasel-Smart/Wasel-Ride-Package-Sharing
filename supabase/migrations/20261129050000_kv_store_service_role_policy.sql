-- The legacy KV table is server-only. Keep client roles without grants and
-- make the only permitted policy explicit for static RLS coverage.
ALTER TABLE public.kv_store_0b1f4071 ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.kv_store_0b1f4071 FROM anon, authenticated, PUBLIC;
DROP POLICY IF EXISTS kv_store_service_role_access ON public.kv_store_0b1f4071;
CREATE POLICY kv_store_service_role_access
  ON public.kv_store_0b1f4071
  FOR ALL
  TO service_role
  USING (true)
  WITH CHECK (true);
