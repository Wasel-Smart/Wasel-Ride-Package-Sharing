-- Enforce driver and vehicle eligibility at the database boundary as well as
-- in API handlers. This prevents direct Supabase clients from bypassing the
-- driver approval and active-vehicle checks in trip-service/make-server.

CREATE OR REPLACE FUNCTION public.can_publish_driver(p_driver_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, auth, pg_temp
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.drivers d
    JOIN public.users u ON u.id = d.user_id
    JOIN auth.users au ON au.id = u.auth_user_id
    WHERE d.driver_id = p_driver_id
      AND d.user_id = public.current_user_id()
      AND d.driver_status IN ('approved', 'online', 'offline', 'busy')
      AND d.verification_level = 'level_3'
      AND d.background_check_status = 'verified'
      AND NULLIF(BTRIM(d.license_number), '') IS NOT NULL
      AND u.phone_verified_at IS NOT NULL
      AND au.email_confirmed_at IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.vehicles v
        WHERE v.driver_id = d.driver_id
          AND v.registration_status = 'active'
      )
  );
$function$;

REVOKE ALL ON FUNCTION public.can_publish_driver(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_publish_driver(UUID) TO authenticated, service_role;

DROP POLICY IF EXISTS trips_driver_or_admin_insert ON public.trips;
CREATE POLICY trips_driver_or_admin_insert
  ON public.trips
  FOR INSERT
  WITH CHECK (
    public.is_admin()
    OR (
      trip_status = 'open'
      AND public.can_publish_driver(driver_id)
    )
  );

DROP POLICY IF EXISTS trips_driver_or_admin_update ON public.trips;
CREATE POLICY trips_driver_or_admin_update
  ON public.trips
  FOR UPDATE
  USING (
    public.is_admin()
    OR EXISTS (
      SELECT 1
      FROM public.drivers d
      WHERE d.driver_id = trips.driver_id
        AND d.user_id = public.current_user_id()
    )
  )
  WITH CHECK (
    public.is_admin()
    OR (
      EXISTS (
        SELECT 1
        FROM public.drivers d
        WHERE d.driver_id = trips.driver_id
          AND d.user_id = public.current_user_id()
      )
      AND (
        trip_status IN ('draft', 'cancelled')
        OR (
          trip_status = 'open'
          AND public.can_publish_driver(driver_id)
        )
      )
    )
  );

COMMENT ON FUNCTION public.can_publish_driver(UUID) IS
  'True only for the current authenticated user with verified identity, approved driver status, level-3 verification, and an active registered vehicle.';
