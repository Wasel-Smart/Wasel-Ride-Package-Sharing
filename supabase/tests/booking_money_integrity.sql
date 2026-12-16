-- Cash settlement and cancellation refund RPCs must remain locked,
-- idempotent, and service-role-only.
DO $$
DECLARE
  v_settle text;
  v_refund text;
  v_cash text;
BEGIN
  SELECT pg_get_functiondef('public.app_settle_booking_payment(uuid,text,text,boolean)'::regprocedure)
    INTO v_settle;
  SELECT pg_get_functiondef('public.app_refund_booking_on_cancel(uuid)'::regprocedure)
    INTO v_refund;
  SELECT pg_get_functiondef('public.app_complete_cash_booking(uuid,uuid)'::regprocedure)
    INTO v_cash;

  IF position('FOR UPDATE' IN v_settle) = 0
     OR position('already_settled' IN v_settle) = 0 THEN
    RAISE EXCEPTION 'Payment settlement RPC must lock and return idempotently';
  END IF;

  IF position('FOR UPDATE' IN v_refund) = 0
     OR position('already_refunded' IN v_refund) = 0
     OR position('seats_booked' IN v_refund) = 0
     OR position('captured' IN v_refund) = 0 THEN
    RAISE EXCEPTION 'Refund RPC must lock, be idempotent, and restore held seats once';
  END IF;

  IF position('FOR UPDATE' IN v_cash) = 0
     OR position('already_completed' IN v_cash) = 0
     OR position('only the trip driver' IN v_cash) = 0 THEN
    RAISE EXCEPTION 'Cash completion RPC must lock, be idempotent, and verify the driver';
  END IF;

  IF NOT has_function_privilege('service_role', 'public.app_settle_booking_payment(uuid,text,text,boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.app_settle_booking_payment(uuid,text,text,boolean)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.app_settle_booking_payment(uuid,text,text,boolean)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.app_refund_booking_on_cancel(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.app_refund_booking_on_cancel(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.app_refund_booking_on_cancel(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.app_complete_cash_booking(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.app_complete_cash_booking(uuid,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.app_complete_cash_booking(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Booking money RPCs must remain service-role-only';
  END IF;
END
$$;

\echo 'OK: booking payment, refund, and cash settlement contracts passed.'
