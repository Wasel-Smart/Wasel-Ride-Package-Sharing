BEGIN;

CREATE TABLE IF NOT EXISTS public.security_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  severity text NOT NULL CHECK (severity IN ('info', 'warning', 'critical')),
  title text NOT NULL,
  description text NOT NULL,
  context jsonb NOT NULL DEFAULT '{}',
  trace_id text,
  user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  acknowledged boolean NOT NULL DEFAULT false,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS security_alerts_severity_created_idx
  ON public.security_alerts (severity, created_at DESC);
CREATE INDEX IF NOT EXISTS security_alerts_resolved_idx
  ON public.security_alerts (resolved_at)
  WHERE resolved_at IS NULL;

ALTER TABLE public.security_alerts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.security_alerts FROM anon, authenticated;
GRANT SELECT ON TABLE public.security_alerts TO authenticated;
GRANT ALL ON TABLE public.security_alerts TO service_role;

DROP POLICY IF EXISTS security_alerts_admin_select ON public.security_alerts;
CREATE POLICY security_alerts_admin_select
  ON public.security_alerts
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.users
      WHERE auth_user_id::text = auth.uid()::text
        AND role = 'admin'::public.user_role_v2
    )
  );

DROP POLICY IF EXISTS security_alerts_service_insert ON public.security_alerts;
CREATE POLICY security_alerts_service_insert
  ON public.security_alerts
  FOR INSERT
  TO service_role
  WITH CHECK (true);

NOTIFY pgrst, 'reload schema';
COMMIT;