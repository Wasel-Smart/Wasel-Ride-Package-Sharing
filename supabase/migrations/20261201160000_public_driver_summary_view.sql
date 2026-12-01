-- Safe, read-only public driver summary plus service-managed identity state.
-- Driver and verification records are created/updated only by trusted Edge
-- Functions; clients receive only the fields needed to display approved drivers.

ALTER TABLE public.drivers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS drivers_insert_pending_self ON public.drivers;
DROP POLICY IF EXISTS verification_records_insert_pending_self ON public.verification_records;
DROP POLICY IF EXISTS drivers_public_approved_select ON public.drivers;

CREATE POLICY drivers_public_approved_select
  ON public.drivers
  FOR SELECT TO authenticated
  USING (driver_status IN ('approved', 'online', 'offline', 'busy'));

ALTER TABLE public.drivers DROP COLUMN IF EXISTS sanad_identity_linked;
ALTER TABLE public.users DROP COLUMN IF EXISTS sanad_verified_status;
ALTER TABLE public.verification_records DROP COLUMN IF EXISTS sanad_status;

-- Rebuild the summary view with a minimal public field set. SECURITY INVOKER
-- applies the approved-driver row policy and column grants on public.drivers.
DROP VIEW IF EXISTS public.v_drivers_public CASCADE;
CREATE VIEW public.v_drivers_public
WITH (security_invoker = true)
AS
SELECT driver_id, user_id, driver_status, created_at
FROM public.drivers
WHERE driver_status IN ('approved', 'online', 'offline', 'busy');

ALTER VIEW public.v_drivers_public OWNER TO postgres;
REVOKE ALL ON public.v_drivers_public FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_drivers_public TO authenticated;

-- The approval RPC is an internal administrative operation. It cannot be
-- invoked by anon/authenticated clients, and it refuses unverified records.
CREATE OR REPLACE FUNCTION public.app_approve_driver(p_driver_id UUID, p_admin_id UUID)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp
AS $function$
DECLARE
  v_user_id UUID;
  v_log_id UUID;
BEGIN
  SELECT user_id
    INTO v_user_id
    FROM public.drivers
   WHERE driver_id = p_driver_id
     AND driver_status = 'pending_approval'
     AND background_check_status = 'verified'
     AND verification_level = 'level_3'
     AND NULLIF(BTRIM(license_number), '') IS NOT NULL
     FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'driver is not eligible for administrative approval'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.drivers
     SET driver_status = 'approved'
   WHERE driver_id = p_driver_id;

  UPDATE public.users
     SET role = 'driver',
         verification_level = 'level_3',
         profile_status = 'active'
   WHERE id = v_user_id;

  INSERT INTO public.admin_logs (admin_id, action, entity_type, entity_id, metadata)
  VALUES (
    p_admin_id,
    'approve_driver',
    'driver',
    p_driver_id,
    jsonb_build_object('user_id', v_user_id)
  )
  RETURNING log_id INTO v_log_id;

  RETURN v_log_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.app_approve_driver(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_approve_driver(UUID, UUID) TO service_role;

COMMENT ON VIEW public.v_drivers_public IS
  'Approved-driver summary only; license, background-check details, and verification documents are never exposed.';
