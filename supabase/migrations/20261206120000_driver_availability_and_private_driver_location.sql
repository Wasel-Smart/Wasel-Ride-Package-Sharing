-- Driver availability (persisted) + private driver-location broadcast channels.
--
-- 1. public.driver_availability: one row per driver user. The client can read its
--    own row but can never write it directly; app_set_driver_availability() is the
--    only write path and requires an account that is already in Driver mode.
-- 2. realtime.messages RLS: broadcast topics named `driver-location:<trip_id>` are
--    private. Only the trip's driver may publish, and only the driver or a
--    passenger with an active booking on that trip may receive.
--
-- Rollback: supabase/migrations/rollback/20261206120000_driver_availability_and_private_driver_location_rollback.sql

BEGIN;

-- ── 1. Driver availability ───────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.driver_availability (
  user_id    uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  is_online  boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT timezone('utc', now())
);

ALTER TABLE public.driver_availability ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS driver_availability_select_own ON public.driver_availability;
CREATE POLICY driver_availability_select_own
  ON public.driver_availability
  FOR SELECT
  TO authenticated
  USING (
    user_id IN (
      SELECT u.id FROM public.users u
      WHERE u.auth_user_id = auth.uid()
         OR (u.auth_user_id IS NULL AND u.id = auth.uid())
    )
  );

REVOKE ALL ON public.driver_availability FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.driver_availability TO authenticated;

CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA app_private TO authenticated;

CREATE OR REPLACE FUNCTION app_private.set_driver_availability(p_online boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_role    text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Not authenticated' USING ERRCODE = '42501';
  END IF;
  IF p_online IS NULL THEN
    RAISE EXCEPTION 'availability must be true or false' USING ERRCODE = '22023';
  END IF;

  SELECT u.id, u.role::text
    INTO v_user_id, v_role
    FROM public.users u
   WHERE u.auth_user_id = auth.uid()
      OR (u.auth_user_id IS NULL AND u.id = auth.uid());

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Complete your account profile first' USING ERRCODE = 'P0002';
  END IF;
  IF v_role IS DISTINCT FROM 'driver' THEN
    RAISE EXCEPTION 'Only Driver accounts can change availability' USING ERRCODE = '42501';
  END IF;

  INSERT INTO public.driver_availability (user_id, is_online, updated_at)
  VALUES (v_user_id, p_online, timezone('utc', now()))
  ON CONFLICT (user_id) DO UPDATE
    SET is_online = EXCLUDED.is_online,
        updated_at = EXCLUDED.updated_at;

  RETURN jsonb_build_object('online', p_online);
END;
$$;

REVOKE ALL ON FUNCTION app_private.set_driver_availability(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION app_private.set_driver_availability(boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.app_set_driver_availability(p_online boolean)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT app_private.set_driver_availability(p_online);
$$;

REVOKE ALL ON FUNCTION public.app_set_driver_availability(boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_set_driver_availability(boolean) TO authenticated;

-- ── 2. Private driver-location broadcast ─────────────────────────────────────
-- Helper kept in app_private so policies stay readable and the lookup runs with
-- definer rights (the caller has no direct SELECT on every table involved).

CREATE OR REPLACE FUNCTION app_private.driver_location_access(p_topic text, p_publish boolean)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_topic IS NULL OR p_topic NOT LIKE 'driver-location:%' THEN false
    ELSE EXISTS (
      SELECT 1
        FROM public.trips t
        JOIN public.drivers d ON d.driver_id = t.driver_id
        JOIN public.users du ON du.id = d.user_id
       WHERE t.trip_id::text = split_part(p_topic, ':', 2)
         AND (du.auth_user_id = auth.uid() OR (du.auth_user_id IS NULL AND du.id = auth.uid()))
    )
    OR (
      NOT p_publish AND EXISTS (
        SELECT 1
          FROM public.bookings b
          JOIN public.users pu ON pu.id = b.passenger_id
         WHERE b.trip_id::text = split_part(p_topic, ':', 2)
           AND (pu.auth_user_id = auth.uid() OR (pu.auth_user_id IS NULL AND pu.id = auth.uid()))
           AND coalesce(to_jsonb(b) ->> 'status', to_jsonb(b) ->> 'booking_status', '')
               NOT IN ('cancelled', 'rejected', 'expired')
      )
    )
  END;
$$;

REVOKE ALL ON FUNCTION app_private.driver_location_access(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_private.driver_location_access(text, boolean) TO authenticated;

DROP POLICY IF EXISTS driver_location_receive ON realtime.messages;
CREATE POLICY driver_location_receive
  ON realtime.messages
  FOR SELECT
  TO authenticated
  USING (
    realtime.messages.extension = 'broadcast'
    AND app_private.driver_location_access(realtime.topic(), false)
  );

DROP POLICY IF EXISTS driver_location_publish ON realtime.messages;
CREATE POLICY driver_location_publish
  ON realtime.messages
  FOR INSERT
  TO authenticated
  WITH CHECK (
    realtime.messages.extension = 'broadcast'
    AND app_private.driver_location_access(realtime.topic(), true)
  );

COMMIT;
