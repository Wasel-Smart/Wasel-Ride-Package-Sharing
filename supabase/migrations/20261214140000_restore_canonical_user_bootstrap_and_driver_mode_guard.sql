BEGIN;

-- Canonical profiles must exist before phone verification or driver activation.
-- Phone/email can be absent at signup; verification timestamps are authoritative.
ALTER TABLE public.users
  ALTER COLUMN email DROP NOT NULL,
  ALTER COLUMN phone_number DROP NOT NULL;

CREATE OR REPLACE FUNCTION app_private.ensure_canonical_user (
  p_auth_user_id uuid,
  p_full_name text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_auth auth.users%ROWTYPE;
  v_user public.users%ROWTYPE;
  v_full_name text;
  v_verified_phone text;
BEGIN
  IF p_auth_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication is required' USING ERRCODE = '42501';
  END IF;

  SELECT *
    INTO v_auth
    FROM auth.users
   WHERE id = p_auth_user_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Authentication user not found' USING ERRCODE = 'P0002';
  END IF;

  v_full_name := COALESCE(
    NULLIF(BTRIM(p_full_name), ''),
    NULLIF(BTRIM(v_auth.raw_user_meta_data->>'full_name'), ''),
    NULLIF(BTRIM(v_auth.raw_user_meta_data->>'name'), ''),
    NULLIF(BTRIM(v_auth.email), ''),
    'Wasel User'
  );

  v_verified_phone := CASE
    WHEN v_auth.phone_confirmed_at IS NOT NULL THEN NULLIF(BTRIM(v_auth.phone), '')
    ELSE NULL
  END;

  -- Never attach a verified number already owned by another canonical profile.
  IF v_verified_phone IS NOT NULL AND EXISTS (
    SELECT 1
      FROM public.users u
     WHERE u.phone_number = v_verified_phone
       AND u.auth_user_id IS DISTINCT FROM p_auth_user_id
       AND u.id <> p_auth_user_id
  ) THEN
    v_verified_phone := NULL;
  END IF;

  -- Link only by auth ID, same-ID legacy row, or an email already confirmed
  -- by Supabase Auth. Never claim an unverified email-matched profile.
  SELECT *
    INTO v_user
    FROM public.users u
   WHERE u.auth_user_id = p_auth_user_id
      OR (u.auth_user_id IS NULL AND u.id = p_auth_user_id)
      OR (
        u.auth_user_id IS NULL
        AND v_auth.email_confirmed_at IS NOT NULL
        AND v_auth.email IS NOT NULL
        AND lower(u.email) = lower(v_auth.email)
      )
   ORDER BY CASE
     WHEN u.auth_user_id = p_auth_user_id THEN 0
     WHEN u.id = p_auth_user_id THEN 1
     ELSE 2
   END
   LIMIT 1
   FOR UPDATE;

  IF FOUND THEN
    UPDATE public.users u
       SET auth_user_id = p_auth_user_id,
           email = COALESCE(v_auth.email, u.email),
           full_name = COALESCE(NULLIF(BTRIM(u.full_name), ''), v_full_name),
           phone_number = COALESCE(u.phone_number, v_verified_phone),
           phone_verified_at = COALESCE(
             u.phone_verified_at,
             CASE WHEN v_verified_phone IS NOT NULL THEN v_auth.phone_confirmed_at ELSE NULL END
           ),
           email_verified_at = COALESCE(u.email_verified_at, v_auth.email_confirmed_at),
           updated_at = timezone('utc', now())
     WHERE u.id = v_user.id
     RETURNING * INTO v_user;
  ELSE
    INSERT INTO public.users (
      id,
      auth_user_id,
      email,
      full_name,
      phone_number,
      phone_verified_at,
      email_verified_at,
      role
    )
    VALUES (
      p_auth_user_id,
      p_auth_user_id,
      v_auth.email,
      v_full_name,
      v_verified_phone,
      CASE WHEN v_verified_phone IS NOT NULL THEN v_auth.phone_confirmed_at ELSE NULL END,
      v_auth.email_confirmed_at,
      'passenger'::public.user_role_v2
    )
    ON CONFLICT (auth_user_id) DO UPDATE
      SET email = COALESCE(EXCLUDED.email, public.users.email),
          full_name = COALESCE(NULLIF(BTRIM(public.users.full_name), ''), EXCLUDED.full_name),
          phone_number = COALESCE(public.users.phone_number, EXCLUDED.phone_number),
          phone_verified_at = COALESCE(public.users.phone_verified_at, EXCLUDED.phone_verified_at),
          email_verified_at = COALESCE(public.users.email_verified_at, EXCLUDED.email_verified_at),
          updated_at = timezone('utc', now())
    RETURNING * INTO v_user;
  END IF;

  -- Return only client-safe profile fields. Never return national-ID or MFA secrets.
  RETURN jsonb_build_object(
    'id', v_user.id,
    'auth_user_id', v_user.auth_user_id,
    'email', v_user.email,
    'full_name', v_user.full_name,
    'phone_number', v_user.phone_number,
    'role', v_user.role,
    'profile_status', v_user.profile_status,
    'verification_level', v_user.verification_level,
    'phone_verified_at', v_user.phone_verified_at,
    'email_verified_at', v_user.email_verified_at,
    'avatar_url', v_user.avatar_url,
    'two_factor_enabled', v_user.two_factor_enabled,
    'referral_code', v_user.referral_code,
    'created_at', v_user.created_at,
    'updated_at', v_user.updated_at
  );
END;
$function$;

REVOKE ALL ON FUNCTION app_private.ensure_canonical_user(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.app_ensure_canonical_user (p_full_name text DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  RETURN app_private.ensure_canonical_user(auth.uid(), p_full_name);
END;
$function$;

REVOKE ALL ON FUNCTION public.app_ensure_canonical_user(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_ensure_canonical_user(text) TO authenticated;

-- Keep the legacy profile projection where it exists, but always create the
-- canonical public.users row used by the current application and its RPCs.
CREATE OR REPLACE FUNCTION public.handle_new_user ()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    INSERT INTO public.profiles (id, email, full_name, phone)
    VALUES (
      NEW.id,
      NEW.email,
      COALESCE(
        NULLIF(BTRIM(NEW.raw_user_meta_data->>'full_name'), ''),
        NULLIF(BTRIM(NEW.raw_user_meta_data->>'name'), ''),
        NULLIF(BTRIM(NEW.email), ''),
        'Wasel User'
      ),
      CASE WHEN NEW.phone_confirmed_at IS NOT NULL THEN NEW.phone ELSE NULL END
    )
    ON CONFLICT (id) DO NOTHING;
  END IF;

  PERFORM app_private.ensure_canonical_user(
    NEW.id,
    COALESCE(
      NULLIF(BTRIM(NEW.raw_user_meta_data->>'full_name'), ''),
      NULLIF(BTRIM(NEW.raw_user_meta_data->>'name'), '')
    )
  );

  RETURN NEW;
END;
$function$;

-- Repair existing auth accounts without creating duplicate profiles. The
-- helper links verified-email legacy rows and creates missing canonical rows.
DO $backfill$
DECLARE
  v_auth record;
BEGIN
  FOR v_auth IN
    SELECT id, raw_user_meta_data->>'full_name' AS full_name
      FROM auth.users
     ORDER BY created_at
  LOOP
    PERFORM app_private.ensure_canonical_user(v_auth.id, v_auth.full_name);
  END LOOP;
END;
$backfill$;

-- Driver mode is a privileged state transition and requires a verified phone.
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

  IF v_role <> 'driver' THEN
    UPDATE public.users
       SET role = 'driver'::public.user_role_v2,
           updated_at = timezone('utc', now())
     WHERE id = v_user_id;
  END IF;

  RETURN jsonb_build_object('enabled', true, 'role', 'driver');
END;
$function$;

REVOKE ALL ON FUNCTION app_private.enable_driver_mode() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.enable_driver_mode() TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;