-- Every application-owned SECURITY DEFINER routine must pin a trusted search_path.
-- Extension-owned PostGIS functions are excluded from this application policy.
DO $$
DECLARE
  v_unsafe text[];
  v_target text[];
BEGIN
  SELECT array_agg(format('%I(%s)', p.proname, pg_get_function_identity_arguments(p.oid)))
    INTO v_unsafe
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.prosecdef
     AND NOT EXISTS (
       SELECT 1
         FROM pg_depend d
        WHERE d.classid = 'pg_proc'::regclass
          AND d.objid = p.oid
          AND d.deptype = 'e'
     )
     AND NOT EXISTS (
       SELECT 1
         FROM unnest(coalesce(p.proconfig, '{}')) cfg
        WHERE cfg LIKE 'search_path=%'
     );

  IF coalesce(array_length(v_unsafe, 1), 0) > 0 THEN
    RAISE EXCEPTION 'SECURITY DEFINER functions without a pinned search_path: %', array_to_string(v_unsafe, ', ');
  END IF;

  SELECT array_agg(format('%I(%s)', p.proname, pg_get_function_identity_arguments(p.oid)))
    INTO v_target
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public'
     AND p.prosecdef
     AND p.proname = ANY (ARRAY[
       'wallet_post_transaction','app_add_wallet_funds','app_approve_driver',
       'app_confirm_package_delivery','app_credit_driver_earnings',
       'cleanup_api_rate_limits','cleanup_expired_idempotency_keys',
       'guard_booking_pricing','reset_rate_limit','update_driver_rating_summary',
       'app_settle_booking_payment','app_refund_booking_on_cancel','app_complete_cash_booking'
     ])
     AND NOT ('search_path=pg_catalog' = ANY (coalesce(p.proconfig, '{}')));

  IF coalesce(array_length(v_target, 1), 0) > 0 THEN
    RAISE EXCEPTION 'Application SECURITY DEFINER functions are not pinned to pg_catalog: %', array_to_string(v_target, ', ');
  END IF;
END
$$;

\echo 'OK: application SECURITY DEFINER search paths are pinned.'
