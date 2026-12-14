BEGIN;

CREATE OR REPLACE FUNCTION app_private.enable_driver_mode ()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid;
  v_role text;
  v_phone_number text;
  v_phone_verified_at timestamptz;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  PERFORM app_private.ensure_canonical_user(auth.uid(), NULL);

  SELECT u.id, u.role::text, u.phone_number, u.phone_verified_at
    INTO v_user_id, v_role, v_phone_number, v_phone_verified_at
    FROM public.users u
   WHERE u.auth_user_id = auth.uid()
      OR (u.auth_user_id IS NULL AND u.id = auth.uid())
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Complete your account profile before enabling Driver mode'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_role IN ('admin', 'operator', 'support', 'finance', 'trust') THEN
    RAISE EXCEPTION 'Staff accounts cannot switch to Driver mode'
      USING ERRCODE = '42501';
  END IF;

  IF v_phone_number IS NULL OR v_phone_verified_at IS NULL THEN
    RAISE EXCEPTION 'Verify your phone number before enabling Driver mode'
      USING ERRCODE = '42501';
  END IF;

  IF v_role NOT IN ('driver', 'both') THEN
    UPDATE public.users
       SET role = 'driver'::public.user_role_v2,
           updated_at = timezone('utc', now())
     WHERE id = v_user_id;
  END IF;

  RETURN jsonb_build_object(
    'enabled', true,
    'role', CASE WHEN v_role = 'both' THEN 'both' ELSE 'driver' END
  );
END;
$function$;

NOTIFY pgrst, 'reload schema';
COMMIT;