-- Pin application-owned SECURITY DEFINER routines to pg_catalog.
-- All application relations and non-built-in functions referenced by these routines
-- are schema-qualified. Extension-owned PostGIS functions are intentionally excluded.
BEGIN;

ALTER FUNCTION public.wallet_post_transaction(uuid, numeric, public.transaction_type_v2, public.payment_method_v2, text, text, uuid, jsonb)
  SET search_path = pg_catalog;
ALTER FUNCTION public.app_add_wallet_funds(uuid, numeric, public.payment_method_v2, text)
  SET search_path = pg_catalog;
ALTER FUNCTION public.app_approve_driver(uuid, uuid)
  SET search_path = pg_catalog;
ALTER FUNCTION public.app_confirm_package_delivery(uuid, uuid)
  SET search_path = pg_catalog;
ALTER FUNCTION public.app_credit_driver_earnings(uuid)
  SET search_path = pg_catalog;
ALTER FUNCTION public.cleanup_api_rate_limits()
  SET search_path = pg_catalog;
ALTER FUNCTION public.cleanup_expired_idempotency_keys()
  SET search_path = pg_catalog;
ALTER FUNCTION public.guard_booking_pricing()
  SET search_path = pg_catalog;
ALTER FUNCTION public.reset_rate_limit(text)
  SET search_path = pg_catalog;
ALTER FUNCTION public.update_driver_rating_summary()
  SET search_path = pg_catalog;
ALTER FUNCTION public.app_settle_booking_payment(uuid, text, text, boolean)
  SET search_path = pg_catalog;
ALTER FUNCTION public.app_refund_booking_on_cancel(uuid)
  SET search_path = pg_catalog;
ALTER FUNCTION public.app_complete_cash_booking(uuid, uuid)
  SET search_path = pg_catalog;

COMMIT;
