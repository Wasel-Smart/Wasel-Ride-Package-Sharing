BEGIN;

REVOKE ALL PRIVILEGES ON TABLE public.spatial_ref_sys
  FROM PUBLIC, anon, authenticated, service_role;

GRANT SELECT ON TABLE public.spatial_ref_sys
  TO anon, authenticated, service_role;

ALTER TABLE public.spatial_ref_sys ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS spatial_ref_sys_read ON public.spatial_ref_sys;
CREATE POLICY spatial_ref_sys_read
  ON public.spatial_ref_sys
  FOR SELECT
  TO anon, authenticated, service_role
  USING (true);

COMMIT;
