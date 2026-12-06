-- Security hardening migration: least-privilege grants for sensitive tables & PostGIS

-- 1. Ensure public.users (if present) is locked down from anon/PUBLIC
DO $$
BEGIN
  IF to_regclass('public.users') IS NOT NULL THEN
    ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.users FROM PUBLIC;
    REVOKE ALL ON TABLE public.users FROM anon;
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Skipping public.users hardening due to insufficient_privilege';
END $$;

-- 2. Ensure public.bookings (if present) has no anon/PUBLIC table privileges
DO $$
BEGIN
  IF to_regclass('public.bookings') IS NOT NULL THEN
    ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;
    REVOKE ALL ON TABLE public.bookings FROM PUBLIC;
    REVOKE ALL ON TABLE public.bookings FROM anon;
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Skipping public.bookings hardening due to insufficient_privilege';
END $$;

-- 3. Revoke write privileges on PostGIS spatial_ref_sys from anon/authenticated (if owner permits)
DO $$
BEGIN
  IF to_regclass('public.spatial_ref_sys') IS NOT NULL THEN
    REVOKE INSERT, UPDATE, DELETE ON TABLE public.spatial_ref_sys FROM PUBLIC, anon, authenticated;
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'spatial_ref_sys is platform-owned (supabase_admin); skipping REVOKE';
END $$;

-- 4. Revoke public EXECUTE on PostGIS st_estimatedextent SECURITY DEFINER overloads (if owner permits)
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'st_estimatedextent'
  LOOP
    BEGIN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXCEPTION WHEN insufficient_privilege THEN
      RAISE NOTICE 'Skipping REVOKE on % due to insufficient_privilege', r.sig;
    END;
  END LOOP;
END $$;
