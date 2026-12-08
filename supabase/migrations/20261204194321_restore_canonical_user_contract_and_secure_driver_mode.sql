-- Restore the canonical identity contract required by the deployed Edge API
-- while preserving the existing profiles table and its UUIDs.
-- Existing public.users was absent; legacy profiles remain the source of truth.
BEGIN;

DO $$ BEGIN
  IF to_regtype('public.user_role_v2') IS NULL THEN
    CREATE TYPE public.user_role_v2 AS ENUM ('passenger', 'driver', 'admin');
  END IF;
  IF to_regtype('public.profile_status_v2') IS NULL THEN
    CREATE TYPE public.profile_status_v2 AS ENUM ('pending', 'active', 'suspended', 'blocked');
  END IF;
  IF to_regtype('public.verification_level_v2') IS NULL THEN
    CREATE TYPE public.verification_level_v2 AS ENUM ('level_0', 'level_1', 'level_2', 'level_3');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.users (
  id uuid PRIMARY KEY,
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  full_name text NOT NULL,
  phone_number text NOT NULL UNIQUE,
  email text NOT NULL UNIQUE,
  national_id bytea,
  national_id_hash text UNIQUE,
  national_id_last4 text,
  profile_status public.profile_status_v2 NOT NULL DEFAULT 'pending',
  role public.user_role_v2 NOT NULL DEFAULT 'passenger',
  verification_level public.verification_level_v2 NOT NULL DEFAULT 'level_0',
  phone_verified_at timestamptz,
  email_verified_at timestamptz,
  avatar_url text,
  two_factor_enabled boolean NOT NULL DEFAULT false,
  two_factor_secret text,
  two_factor_backup_codes text[],
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Keep canonical IDs equal to the existing auth/profile UUIDs so existing
-- profile-owned foreign keys remain stable during the compatibility period.
INSERT INTO public.users (
  id, auth_user_id, full_name, phone_number, email, profile_status,
  role, verification_level, phone_verified_at, email_verified_at,
  avatar_url, created_at, updated_at
)
SELECT
  p.id,
  p.id,
  COALESCE(NULLIF(BTRIM(p.full_name), ''), 'Wasel User'),
  COALESCE(NULLIF(BTRIM(p.phone), ''), 'pending-' || p.id::text),
  COALESCE(NULLIF(BTRIM(p.email), ''), 'pending-' || p.id::text || '@wasel.local'),
  CASE
    WHEN p.status = 'active' THEN 'active'::public.profile_status_v2
    WHEN p.status IN ('suspended', 'blocked') THEN p.status::public.profile_status_v2
    ELSE 'pending'::public.profile_status_v2
  END,
  CASE
    WHEN p.role = 'admin' THEN 'admin'::public.user_role_v2
    WHEN p.role = 'driver' THEN 'driver'::public.user_role_v2
    ELSE 'passenger'::public.user_role_v2
  END,
  'level_0'::public.verification_level_v2,
  CASE WHEN COALESCE(p.phone_verified, false) THEN COALESCE(p.updated_at, now()) ELSE NULL END,
  CASE WHEN COALESCE(p.email_verified, false) THEN COALESCE(p.updated_at, now()) ELSE NULL END,
  p.avatar_url,
  COALESCE(p.created_at, now()),
  COALESCE(p.updated_at, now())
FROM public.profiles p
JOIN auth.users au ON au.id = p.id
ON CONFLICT (auth_user_id) DO UPDATE SET
  full_name = EXCLUDED.full_name,
  email = EXCLUDED.email,
  avatar_url = COALESCE(EXCLUDED.avatar_url, public.users.avatar_url),
  updated_at = now();

ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.users FROM anon, authenticated;

CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA app_private TO authenticated;

CREATE OR REPLACE FUNCTION app_private.enable_driver_mode()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_role text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;

  SELECT u.id, u.role::text
    INTO v_user_id, v_role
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

  IF v_role <> 'driver' THEN
    UPDATE public.users
    SET role = 'driver'::public.user_role_v2,
        updated_at = timezone('utc', now())
    WHERE id = v_user_id;
  END IF;

  RETURN jsonb_build_object('enabled', true, 'role', 'driver');
END;
$$;

REVOKE ALL ON FUNCTION app_private.enable_driver_mode() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.enable_driver_mode() TO authenticated;

CREATE OR REPLACE FUNCTION public.app_enable_driver_mode()
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT app_private.enable_driver_mode();
$$;

REVOKE ALL ON FUNCTION public.app_enable_driver_mode() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_enable_driver_mode() TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
