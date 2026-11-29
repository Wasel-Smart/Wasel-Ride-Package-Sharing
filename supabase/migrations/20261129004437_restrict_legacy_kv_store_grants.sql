-- Legacy KV store is optional in the canonical schema. If present, keep RLS
-- enabled, retain useful prefix/JSON indexes, and remove client table grants.
DO $kv$
BEGIN
  IF to_regclass('public.kv_store_0b1f4071') IS NOT NULL THEN
    EXECUTE 'ALTER TABLE public.kv_store_0b1f4071 ENABLE ROW LEVEL SECURITY';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_kv_store_key_prefix ON public.kv_store_0b1f4071 (key text_pattern_ops)';
    EXECUTE 'CREATE INDEX IF NOT EXISTS idx_kv_store_value_gin ON public.kv_store_0b1f4071 USING gin (value)';
    EXECUTE 'REVOKE ALL PRIVILEGES ON TABLE public.kv_store_0b1f4071 FROM anon, authenticated, PUBLIC';
  END IF;
END $kv$;
