-- Keep trip creation and wallet transfers behind the authenticated Edge API.
-- Mobile booking currently calls app_book_trip() directly through Supabase RPC;
-- preserve that path, but keep its caller-identity and verification guards.
BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.app_create_trip(uuid,text,text,timestamptz,integer,numeric,boolean,integer)') IS NULL THEN
    RAISE EXCEPTION 'Required RPC public.app_create_trip is missing';
  END IF;
  IF to_regprocedure('public.app_transfer_wallet_funds(uuid,uuid,numeric,public.payment_method_v2)') IS NULL THEN
    RAISE EXCEPTION 'Required RPC public.app_transfer_wallet_funds is missing';
  END IF;
  IF to_regprocedure('public.app_book_trip(uuid,uuid,integer,public.payment_method_v2)') IS NULL THEN
    RAISE EXCEPTION 'Required RPC public.app_book_trip is missing';
  END IF;
END $$;

REVOKE ALL ON FUNCTION public.app_create_trip(uuid,text,text,timestamptz,integer,numeric,boolean,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_create_trip(uuid,text,text,timestamptz,integer,numeric,boolean,integer)
  TO service_role;

REVOKE ALL ON FUNCTION public.app_transfer_wallet_funds(uuid,uuid,numeric,public.payment_method_v2)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_transfer_wallet_funds(uuid,uuid,numeric,public.payment_method_v2)
  TO service_role;

-- Booking is the one deliberate client-callable money-moving RPC. It verifies
-- p_passenger_id against the authenticated canonical user and checks that the
-- passenger has completed phone verification before charging the wallet.
REVOKE ALL ON FUNCTION public.app_book_trip(uuid,uuid,integer,public.payment_method_v2)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.app_book_trip(uuid,uuid,integer,public.payment_method_v2)
  TO authenticated, service_role;

DO $$
BEGIN
  IF has_function_privilege('anon', 'public.app_create_trip(uuid,text,text,timestamptz,integer,numeric,boolean,integer)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.app_create_trip(uuid,text,text,timestamptz,integer,numeric,boolean,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'app_create_trip must be service_role-only';
  END IF;
  IF has_function_privilege('anon', 'public.app_transfer_wallet_funds(uuid,uuid,numeric,public.payment_method_v2)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.app_transfer_wallet_funds(uuid,uuid,numeric,public.payment_method_v2)', 'EXECUTE') THEN
    RAISE EXCEPTION 'app_transfer_wallet_funds must be service_role-only';
  END IF;
  IF has_function_privilege('anon', 'public.app_book_trip(uuid,uuid,integer,public.payment_method_v2)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.app_book_trip(uuid,uuid,integer,public.payment_method_v2)', 'EXECUTE') THEN
    RAISE EXCEPTION 'app_book_trip must be callable by authenticated users only';
  END IF;
  IF NOT has_function_privilege('service_role', 'public.app_create_trip(uuid,text,text,timestamptz,integer,numeric,boolean,integer)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.app_transfer_wallet_funds(uuid,uuid,numeric,public.payment_method_v2)', 'EXECUTE')
     OR NOT has_function_privilege('service_role', 'public.app_book_trip(uuid,uuid,integer,public.payment_method_v2)', 'EXECUTE') THEN
    RAISE EXCEPTION 'service_role is missing a required RPC grant';
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;
