-- Driver payout idempotency and package settlement contract.
DO $$
DECLARE
  v_booking_def text;
  v_package_def text;
  v_index text;
BEGIN
  SELECT indexdef INTO v_index
    FROM pg_indexes
   WHERE schemaname = 'public'
     AND tablename = 'transactions'
     AND indexname = 'transactions_driver_earning_reference_uidx';

  IF v_index IS NULL OR position('UNIQUE INDEX' IN v_index) = 0
     OR position('reference_id' IN v_index) = 0 THEN
    RAISE EXCEPTION 'Driver earning transaction idempotency index is missing';
  END IF;

  SELECT pg_get_functiondef('public.app_credit_driver_earnings(uuid)'::regprocedure)
    INTO v_booking_def;
  IF position('FOR UPDATE OF b' IN v_booking_def) = 0
     OR position('wallet_post_transaction' IN v_booking_def) = 0
     OR position('platform_fee_ledger' IN v_booking_def) = 0
     OR position('already' IN lower(v_booking_def)) > 0 THEN
    RAISE EXCEPTION 'Booking payout RPC is missing row locking or atomic ledger settlement';
  END IF;

  SELECT pg_get_functiondef('public.app_confirm_package_delivery(uuid,uuid)'::regprocedure)
    INTO v_package_def;
  IF position('FOR UPDATE' IN v_package_def) = 0
     OR position('v_driver_user_id IS DISTINCT FROM v_package.carrier_id' IN v_package_def) = 0
     OR position('wallet_post_transaction' IN v_package_def) = 0
     OR position('delivery_verified' IN v_package_def) = 0 THEN
    RAISE EXCEPTION 'Package payout RPC is missing locking, carrier ownership, or atomic delivery completion';
  END IF;

  IF NOT has_function_privilege('service_role', 'public.app_credit_driver_earnings(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.app_credit_driver_earnings(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.app_credit_driver_earnings(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.app_confirm_package_delivery(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.app_confirm_package_delivery(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.app_confirm_package_delivery(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Driver payout RPCs must remain service-role-only';
  END IF;
END
$$;

\echo 'OK: booking and package payout idempotency contracts passed.'
