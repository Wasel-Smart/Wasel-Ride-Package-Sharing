-- Driver-owned profile data is writable by authenticated users, but approval
-- and verification state is controlled exclusively by trusted backend services.
-- RLS controls which rows a user may access; column grants prevent users from
-- promoting their own driver or vehicle records to an approved state.

REVOKE ALL ON TABLE public.drivers FROM anon, authenticated;
REVOKE ALL ON TABLE public.vehicles FROM anon, authenticated;
DO $revoke_driver_vehicle_column_grants$
DECLARE
  target_table TEXT;
  target_column RECORD;
BEGIN
  FOREACH target_table IN ARRAY ARRAY['drivers', 'vehicles']
  LOOP
    FOR target_column IN
      SELECT column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = target_table
    LOOP
      EXECUTE format('REVOKE SELECT (%I) ON TABLE public.%I FROM PUBLIC, anon, authenticated', target_column.column_name, target_table);
      EXECUTE format('REVOKE INSERT (%I) ON TABLE public.%I FROM PUBLIC, anon, authenticated', target_column.column_name, target_table);
      EXECUTE format('REVOKE UPDATE (%I) ON TABLE public.%I FROM PUBLIC, anon, authenticated', target_column.column_name, target_table);
      EXECUTE format('REVOKE REFERENCES (%I) ON TABLE public.%I FROM PUBLIC, anon, authenticated', target_column.column_name, target_table);
    END LOOP;
  END LOOP;
END
$revoke_driver_vehicle_column_grants$;

REVOKE INSERT (driver_status, verification_level, background_check_status) ON TABLE public.drivers FROM anon, authenticated;
REVOKE UPDATE (driver_status, verification_level, background_check_status) ON TABLE public.drivers FROM anon, authenticated;
REVOKE INSERT (registration_status) ON TABLE public.vehicles FROM anon, authenticated;
REVOKE UPDATE (registration_status) ON TABLE public.vehicles FROM anon, authenticated;

GRANT SELECT (driver_id, user_id, driver_status, created_at) ON TABLE public.drivers TO authenticated;
-- Driver records are created and changed only by trusted verification services.

GRANT SELECT ON TABLE public.vehicles TO authenticated;
GRANT INSERT (driver_id, vehicle_type, plate_number, capacity) ON TABLE public.vehicles TO authenticated;
GRANT UPDATE (vehicle_type, plate_number, capacity) ON TABLE public.vehicles TO authenticated;

GRANT ALL ON TABLE public.drivers TO service_role;
GRANT ALL ON TABLE public.vehicles TO service_role;

COMMENT ON COLUMN public.drivers.driver_status IS
  'Verification-controlled status. Authenticated clients cannot write this column.';
COMMENT ON COLUMN public.drivers.verification_level IS
  'Verification-controlled level. Authenticated clients cannot write this column.';
COMMENT ON COLUMN public.drivers.background_check_status IS
  'Verification-controlled status. Authenticated clients cannot write this column.';
COMMENT ON COLUMN public.vehicles.registration_status IS
  'Admin/provider-controlled registration status. Authenticated clients cannot write this column.';

-- Any material vehicle-identity change invalidates the previous approval.
-- A trusted reviewer/provider must approve the edited record again.
CREATE OR REPLACE FUNCTION public.reset_vehicle_registration_on_change()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF ROW(NEW.vehicle_type, NEW.plate_number, NEW.capacity)
     IS DISTINCT FROM
     ROW(OLD.vehicle_type, OLD.plate_number, OLD.capacity) THEN
    NEW.registration_status := 'pending';
  END IF;
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION public.reset_vehicle_registration_on_change() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_vehicle_registration_on_change() TO service_role;

DROP TRIGGER IF EXISTS trg_reset_vehicle_registration_on_change ON public.vehicles;
CREATE TRIGGER trg_reset_vehicle_registration_on_change
BEFORE UPDATE OF vehicle_type, plate_number, capacity ON public.vehicles
FOR EACH ROW
EXECUTE FUNCTION public.reset_vehicle_registration_on_change();
