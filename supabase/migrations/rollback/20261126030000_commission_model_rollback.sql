-- Rollback stub: 20261126030000_commission_model
-- HIGH: Removes commission_rate_pct from trips, platform_fee/driver_earning from bookings/packages.
-- Only reverse if commission feature is being fully rolled back.
BEGIN;
RAISE NOTICE 'Rollback not yet implemented -- DBA action required.';
COMMIT;
