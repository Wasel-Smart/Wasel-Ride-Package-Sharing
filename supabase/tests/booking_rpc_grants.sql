BEGIN;

DO $$
DECLARE
  booking_definition text;
BEGIN
  IF NOT has_function_privilege('service_role', 'public.app_create_trip(uuid,text,text,timestamptz,integer,numeric,boolean,integer)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.app_create_trip(uuid,text,text,timestamptz,integer,numeric,boolean,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.app_create_trip(uuid,text,text,timestamptz,integer,numeric,boolean,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'app_create_trip grants violate service-role-only contract';
  END IF;

  IF NOT has_function_privilege('service_role', 'public.app_transfer_wallet_funds(uuid,uuid,numeric,public.payment_method_v2)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.app_transfer_wallet_funds(uuid,uuid,numeric,public.payment_method_v2)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.app_transfer_wallet_funds(uuid,uuid,numeric,public.payment_method_v2)', 'EXECUTE') THEN
    RAISE EXCEPTION 'app_transfer_wallet_funds grants violate service-role-only contract';
  END IF;

  IF NOT has_function_privilege('service_role', 'public.app_book_trip(uuid,uuid,integer,public.payment_method_v2)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.app_book_trip(uuid,uuid,integer,public.payment_method_v2)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.app_book_trip(uuid,uuid,integer,public.payment_method_v2)', 'EXECUTE') THEN
    RAISE EXCEPTION 'app_book_trip must remain authenticated-callable and anon-denied';
  END IF;

  SELECT pg_get_functiondef('public.app_book_trip(uuid,uuid,integer,public.payment_method_v2)'::regprocedure)
    INTO booking_definition;
  IF position('p_passenger_id IS DISTINCT FROM public.current_user_id()' IN booking_definition) = 0
     OR position('verification_level' IN booking_definition) = 0
     OR position('level_0' IN booking_definition) = 0 THEN
    RAISE EXCEPTION 'app_book_trip is missing its caller identity or phone-verification guard';
  END IF;
END $$;

ROLLBACK;
