-- Wallet reward schema, least-privilege, and atomic RPC contract.
-- Run after a clean migration replay; this script performs no financial writes.
DO $$
DECLARE
  v_function oid := 'public.app_claim_wallet_reward(uuid,text)'::regprocedure;
  v_definition text;
  v_wallet_definition text;
  v_config text[];
BEGIN
  IF to_regclass('public.wallet_rewards') IS NULL
     OR to_regclass('public.wallet_reward_claims') IS NULL THEN
    RAISE EXCEPTION 'wallet reward runtime tables are missing';
  END IF;

  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.wallet_rewards'::regclass)
     OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.wallet_reward_claims'::regclass) THEN
    RAISE EXCEPTION 'wallet reward tables must have RLS enabled';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint c
    WHERE c.conrelid = 'public.wallet_reward_claims'::regclass
      AND c.contype = 'u'
      AND (
        SELECT array_agg(a.attname ORDER BY key.ordinality)
        FROM unnest(c.conkey) WITH ORDINALITY AS key(attnum, ordinality)
        JOIN pg_attribute a
          ON a.attrelid = c.conrelid
         AND a.attnum = key.attnum
      ) = ARRAY['reward_id', 'user_id']::name[]
  ) THEN
    RAISE EXCEPTION 'wallet reward claims must have a unique reward/user constraint';
  END IF;

  IF has_table_privilege('anon', 'public.wallet_rewards', 'SELECT')
     OR has_table_privilege('authenticated', 'public.wallet_rewards', 'SELECT')
     OR has_table_privilege('anon', 'public.wallet_reward_claims', 'SELECT')
     OR has_table_privilege('authenticated', 'public.wallet_reward_claims', 'SELECT')
     OR has_table_privilege('anon', 'public.wallet_reward_claims', 'INSERT')
     OR has_table_privilege('authenticated', 'public.wallet_reward_claims', 'INSERT') THEN
    RAISE EXCEPTION 'wallet reward tables must remain inaccessible to client roles';
  END IF;

  IF NOT has_table_privilege('service_role', 'public.wallet_rewards', 'SELECT')
     OR NOT has_table_privilege('service_role', 'public.wallet_reward_claims', 'SELECT')
     OR NOT has_table_privilege('service_role', 'public.wallet_reward_claims', 'INSERT') THEN
    RAISE EXCEPTION 'service_role is missing required wallet reward table privileges';
  END IF;

  IF NOT has_function_privilege('service_role', v_function, 'EXECUTE')
     OR has_function_privilege('anon', v_function, 'EXECUTE')
     OR has_function_privilege('authenticated', v_function, 'EXECUTE') THEN
    RAISE EXCEPTION 'wallet reward RPC execute grants are not least-privilege';
  END IF;

  SELECT p.proconfig, pg_get_functiondef(p.oid)
    INTO v_config, v_definition
    FROM pg_proc p
   WHERE p.oid = v_function;

  IF NOT coalesce((SELECT prosecdef FROM pg_proc WHERE oid = v_function), false) THEN
    RAISE EXCEPTION 'wallet reward RPC must be SECURITY DEFINER';
  END IF;

  IF NOT ('search_path=pg_catalog' = ANY (coalesce(v_config, '{}'))) THEN
    RAISE EXCEPTION 'wallet reward RPC must pin search_path to pg_catalog';
  END IF;

  IF position('wallet_post_transaction' in v_definition) = 0
     OR position('wallet_reward_claims' in v_definition) = 0
     OR position('alreadyClaimed' in v_definition) = 0 THEN
    RAISE EXCEPTION 'wallet reward RPC must own both the claim insert and wallet ledger posting';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_enum e
    JOIN pg_type t ON t.oid = e.enumtypid
    WHERE t.typname = 'transaction_type_v2'
      AND e.enumlabel = 'reward'
  ) THEN
    RAISE EXCEPTION 'transaction_type_v2 is missing the reward label';
  END IF;

  SELECT pg_get_functiondef(
    'public.wallet_post_transaction(uuid,numeric,public.transaction_type_v2,public.payment_method_v2,text,text,uuid,jsonb)'::regprocedure
  ) INTO v_wallet_definition;

  IF position('UPDATE public.wallets' in v_wallet_definition) = 0
     OR position('RETURNING transaction_id INTO v_transaction_id' in v_wallet_definition) = 0
     OR position('FOR UPDATE' in v_wallet_definition) = 0
     OR position('Infinity' in v_wallet_definition) = 0 THEN
    RAISE EXCEPTION 'wallet_post_transaction must validate finite amounts and atomically post the ledger and wallet balance';
  END IF;
END
$$;

\echo 'OK: wallet reward schema, atomic RPC, and privilege contract passed.'
