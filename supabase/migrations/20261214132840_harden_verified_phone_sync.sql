BEGIN;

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
           phone_verified_at = CASE
             WHEN v_verified_phone IS NULL THEN u.phone_verified_at
             WHEN u.phone_number IS NULL THEN v_auth.phone_confirmed_at
             WHEN u.phone_number = v_verified_phone THEN COALESCE(u.phone_verified_at, v_auth.phone_confirmed_at)
             ELSE u.phone_verified_at
           END,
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
          phone_verified_at = CASE
            WHEN EXCLUDED.phone_number IS NULL THEN public.users.phone_verified_at
            WHEN public.users.phone_number IS NULL THEN EXCLUDED.phone_verified_at
            WHEN public.users.phone_number = EXCLUDED.phone_number THEN COALESCE(public.users.phone_verified_at, EXCLUDED.phone_verified_at)
            ELSE public.users.phone_verified_at
          END,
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

NOTIFY pgrst, 'reload schema';
COMMIT;