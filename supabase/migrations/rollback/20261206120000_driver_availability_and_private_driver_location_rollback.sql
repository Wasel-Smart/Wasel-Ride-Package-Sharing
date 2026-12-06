-- Rollback for 20261206120000_driver_availability_and_private_driver_location.sql
BEGIN;

DROP POLICY IF EXISTS driver_location_receive ON realtime.messages;
DROP POLICY IF EXISTS driver_location_publish ON realtime.messages;

DROP FUNCTION IF EXISTS app_private.driver_location_access(text, boolean);
DROP FUNCTION IF EXISTS public.app_set_driver_availability(boolean);
DROP FUNCTION IF EXISTS app_private.set_driver_availability(boolean);

DROP POLICY IF EXISTS driver_availability_select_own ON public.driver_availability;
DROP TABLE IF EXISTS public.driver_availability;

COMMIT;
