-- Driver-owned profile data is writable by authenticated users, but approval
-- and verification state is controlled exclusively by trusted backend services.
-- RLS controls which rows a user may access; column grants prevent users from
-- promoting their own driver or vehicle records to an approved state.

REVOKE ALL ON TABLE public.drivers FROM anon, authenticated;
REVOKE ALL ON TABLE public.vehicles FROM anon, authenticated;

GRANT SELECT ON TABLE public.drivers TO authenticated;
GRANT INSERT (user_id, license_number) ON TABLE public.drivers TO authenticated;
GRANT UPDATE (license_number) ON TABLE public.drivers TO authenticated;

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
