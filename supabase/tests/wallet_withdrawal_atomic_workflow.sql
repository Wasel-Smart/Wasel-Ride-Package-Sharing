-- Behavioural test for reserving and releasing withdrawal funds safely.
-- Run after migrations with a configured test database:
--   psql "$DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/wallet_withdrawal_atomic_workflow.sql
-- The transaction is rolled back after all assertions.

BEGIN;

DO $$
DECLARE
  v_user_id uuid;
  v_wallet_id uuid;
  v_request_id uuid;
  v_status text;
  v_replayed boolean;
  v_balance numeric;
  v_count integer;
BEGIN
  INSERT INTO public.users (full_name, phone_number, email)
  VALUES ('Withdrawal Workflow Test', '+962790000098', 'withdrawal-workflow-test@example.invalid')
  RETURNING id INTO v_user_id;

  SELECT wallet_id INTO v_wallet_id FROM public.wallets WHERE user_id = v_user_id;
  IF v_wallet_id IS NULL THEN
    INSERT INTO public.wallets (user_id) VALUES (v_user_id) RETURNING wallet_id INTO v_wallet_id;
  END IF;
  PERFORM public.wallet_post_transaction(
    v_wallet_id, 100, 'add_funds', 'card_payment', 'credit', 'test_fixture', NULL, '{}'::jsonb
  );

  SELECT request_id, status, replayed INTO v_request_id, v_status, v_replayed
  FROM public.app_create_wallet_withdrawal_request(
    v_user_id, 60, 'bank_transfer', 'JO00TEST0001', false, 'withdrawal_test_request_01'
  );
  SELECT balance INTO v_balance FROM public.wallets WHERE wallet_id = v_wallet_id;
  IF v_status <> 'pending' OR v_replayed OR v_balance <> 40 THEN
    RAISE EXCEPTION 'create must reserve once: status %, replayed %, balance %', v_status, v_replayed, v_balance;
  END IF;

  SELECT request_id, status, replayed INTO v_request_id, v_status, v_replayed
  FROM public.app_create_wallet_withdrawal_request(
    v_user_id, 60, 'bank_transfer', 'JO00TEST0001', false, 'withdrawal_test_request_01'
  );
  SELECT balance INTO v_balance FROM public.wallets WHERE wallet_id = v_wallet_id;
  IF NOT v_replayed OR v_balance <> 40 THEN
    RAISE EXCEPTION 'idempotent replay moved funds: replayed %, balance %', v_replayed, v_balance;
  END IF;

  BEGIN
    PERFORM public.app_create_wallet_withdrawal_request(
      v_user_id, 61, 'bank_transfer', 'JO00TEST0001', false, 'withdrawal_test_request_01'
    );
    RAISE EXCEPTION 'idempotency key reuse with a different request was accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;

  SELECT status INTO v_status FROM public.app_transition_wallet_withdrawal_request(
    v_request_id, v_user_id, 'approved', 'Reviewed for payment', NULL
  );
  SELECT balance INTO v_balance FROM public.wallets WHERE wallet_id = v_wallet_id;
  IF v_status <> 'approved' OR v_balance <> 40 THEN
    RAISE EXCEPTION 'approval must retain the reservation: status %, balance %', v_status, v_balance;
  END IF;

  BEGIN
    PERFORM public.app_transition_wallet_withdrawal_request(v_request_id, v_user_id, 'completed', NULL, NULL);
    RAISE EXCEPTION 'completion without payout reference was accepted';
  EXCEPTION WHEN SQLSTATE '22023' THEN NULL;
  END;

  SELECT status INTO v_status FROM public.app_transition_wallet_withdrawal_request(
    v_request_id, v_user_id, 'completed', 'Payout sent', 'BANK-REF-1001'
  );
  SELECT balance INTO v_balance FROM public.wallets WHERE wallet_id = v_wallet_id;
  IF v_status <> 'completed' OR v_balance <> 40 THEN
    RAISE EXCEPTION 'completion must not debit a second time: status %, balance %', v_status, v_balance;
  END IF;

  SELECT request_id INTO v_request_id FROM public.app_create_wallet_withdrawal_request(
    v_user_id, 15, 'cliq_alias', 'test@cliq', false, 'withdrawal_test_request_02'
  );
  PERFORM public.app_transition_wallet_withdrawal_request(v_request_id, v_user_id, 'rejected', 'Destination could not be verified', NULL);
  SELECT status, replayed INTO v_status, v_replayed FROM public.app_transition_wallet_withdrawal_request(
    v_request_id, v_user_id, 'rejected', 'Repeat request', NULL
  );
  SELECT balance INTO v_balance FROM public.wallets WHERE wallet_id = v_wallet_id;
  IF v_balance <> 40 OR NOT v_replayed THEN
    RAISE EXCEPTION 'rejection replay must not refund twice: replayed %, balance %', v_replayed, v_balance;
  END IF;

  SELECT request_id INTO v_request_id FROM public.app_create_wallet_withdrawal_request(
    v_user_id, 30, 'bank_transfer', 'JO00TEST0002', false, 'withdrawal_test_request_03'
  );
  PERFORM public.app_transition_wallet_withdrawal_request(v_request_id, v_user_id, 'approved', NULL, NULL);
  PERFORM public.app_transition_wallet_withdrawal_request(v_request_id, v_user_id, 'failed', 'Bank rejected payout', NULL);
  SELECT balance INTO v_balance FROM public.wallets WHERE wallet_id = v_wallet_id;
  IF v_balance <> 40 THEN
    RAISE EXCEPTION 'confirmed payout failure must refund the reservation, balance %', v_balance;
  END IF;

  SELECT count(*) INTO v_count FROM public.withdrawal_request_events;
  IF v_count <> 8 THEN
    RAISE EXCEPTION 'expected 8 append-only lifecycle events, found %', v_count;
  END IF;

  -- Simulate a pre-migration request with no ledger reservation. New withdrawal
  -- requests and other debits must fail closed until finance resolves it.
  INSERT INTO public.users (full_name, phone_number, email)
  VALUES ('Legacy Withdrawal Test', '+962790000097', 'legacy-withdrawal-test@example.invalid')
  RETURNING id INTO v_user_id;
  SELECT wallet_id INTO v_wallet_id FROM public.wallets WHERE user_id = v_user_id;
  IF v_wallet_id IS NULL THEN
    INSERT INTO public.wallets (user_id) VALUES (v_user_id) RETURNING wallet_id INTO v_wallet_id;
  END IF;
  PERFORM public.wallet_post_transaction(
    v_wallet_id, 20, 'add_funds', 'card_payment', 'credit', 'test_fixture', NULL, '{}'::jsonb
  );
  INSERT INTO public.withdrawal_requests (user_id, amount_jod, bank_account, status)
  VALUES (v_user_id, 5, 'JO00LEGACY', 'pending')
  RETURNING id INTO v_request_id;

  BEGIN
    PERFORM public.app_create_wallet_withdrawal_request(
      v_user_id, 10, 'bank_transfer', 'JO00TEST0003', false, 'withdrawal_legacy_request_01'
    );
    RAISE EXCEPTION 'new withdrawal unexpectedly bypassed unresolved legacy request protection';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN NULL;
  END;

  BEGIN
    PERFORM public.wallet_post_transaction(
      v_wallet_id, 3, 'transfer_funds', 'wallet_balance', 'debit', 'test_debit', NULL, '{}'::jsonb
    );
    RAISE EXCEPTION 'wallet debit unexpectedly bypassed unresolved legacy request protection';
  EXCEPTION WHEN SQLSTATE 'P0001' THEN NULL;
  END;

  PERFORM public.app_transition_wallet_withdrawal_request(v_request_id, v_user_id, 'approved', 'Legacy request reviewed', NULL);
  SELECT balance INTO v_balance FROM public.wallets WHERE wallet_id = v_wallet_id;
  IF v_balance <> 15 THEN
    RAISE EXCEPTION 'legacy approval did not reserve against the current ledger balance: %', v_balance;
  END IF;
  PERFORM public.app_transition_wallet_withdrawal_request(v_request_id, v_user_id, 'failed', 'Legacy bank payout failed', NULL);
  SELECT balance INTO v_balance FROM public.wallets WHERE wallet_id = v_wallet_id;
  IF v_balance <> 20 THEN
    RAISE EXCEPTION 'legacy failed payout did not refund the newly reserved amount: %', v_balance;
  END IF;

  IF has_function_privilege('anon', 'public.app_create_wallet_withdrawal_request(uuid,numeric,text,text,boolean,text)', 'execute')
     OR has_function_privilege('authenticated', 'public.app_create_wallet_withdrawal_request(uuid,numeric,text,text,boolean,text)', 'execute')
     OR has_function_privilege('anon', 'public.app_transition_wallet_withdrawal_request(uuid,uuid,text,text,text)', 'execute')
     OR has_function_privilege('authenticated', 'public.app_transition_wallet_withdrawal_request(uuid,uuid,text,text,text)', 'execute') THEN
    RAISE EXCEPTION 'withdrawal RPCs must not be executable by client roles';
  END IF;

  RAISE NOTICE 'Atomic wallet withdrawal workflow test passed.';
END;
$$;

ROLLBACK;
