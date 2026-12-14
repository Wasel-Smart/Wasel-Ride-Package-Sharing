-- Make wallet withdrawals a real, recoverable money-movement workflow.
-- Requests reserve funds immediately by posting a debit to the active wallets /
-- transactions ledger. Reject/fail transitions return those funds exactly once.

ALTER TABLE public.withdrawal_requests
  ADD COLUMN IF NOT EXISTS idempotency_key text;
ALTER TABLE public.withdrawal_requests
  ADD COLUMN IF NOT EXISTS processed_by uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS processed_at timestamptz,
  ADD COLUMN IF NOT EXISTS payout_reference text,
  ADD COLUMN IF NOT EXISTS funds_reserved boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS reserved_at timestamptz,
  ADD COLUMN IF NOT EXISTS funds_refunded boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS refund_transaction_id uuid REFERENCES public.transactions(transaction_id) ON DELETE RESTRICT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.withdrawal_requests'::regclass
      AND conname = 'withdrawal_requests_user_id_idempotency_key_key'
  ) THEN
    ALTER TABLE public.withdrawal_requests
      ADD CONSTRAINT withdrawal_requests_user_id_idempotency_key_key
      UNIQUE (user_id, idempotency_key);
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.withdrawal_request_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  withdrawal_request_id uuid NOT NULL REFERENCES public.withdrawal_requests(id) ON DELETE RESTRICT,
  actor_user_id uuid REFERENCES public.users(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('requested', 'approved', 'rejected', 'completed', 'failed')),
  from_status text,
  to_status text NOT NULL CHECK (to_status IN ('pending', 'approved', 'rejected', 'completed', 'failed')),
  ledger_transaction_id uuid REFERENCES public.transactions(transaction_id) ON DELETE RESTRICT,
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_withdrawal_request_events_request_created
  ON public.withdrawal_request_events(withdrawal_request_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_unreserved_active
  ON public.withdrawal_requests(user_id)
  WHERE funds_reserved = false AND status IN ('pending', 'approved');

ALTER TABLE public.withdrawal_request_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.withdrawal_request_events FROM public, anon, authenticated;
GRANT ALL ON public.withdrawal_request_events TO service_role;

-- The canonical public.users.id is not auth.uid(); resolve ownership through
-- the application's existing canonical-user helper instead of comparing IDs
-- from different identity domains.
DROP POLICY IF EXISTS withdrawal_requests_owner_select ON public.withdrawal_requests;
CREATE POLICY withdrawal_requests_owner_select ON public.withdrawal_requests
  FOR SELECT TO authenticated
  USING (user_id = (SELECT public.current_user_id()));

-- Pre-migration open requests did not reserve funds. Until finance resolves
-- them, fail closed on unrelated debits so later wallet activity cannot spend
-- money promised to the legacy request. The finance RPC marks one legacy row
-- reserved before writing its debit, in the same transaction.
CREATE OR REPLACE FUNCTION public.guard_debits_for_unreserved_withdrawals()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_user_id uuid;
BEGIN
  IF NEW.direction = 'debit' AND NEW.reference_type IS DISTINCT FROM 'withdrawal_request' THEN
    SELECT user_id INTO v_user_id FROM public.wallets WHERE wallet_id = NEW.wallet_id;
    IF EXISTS (
      SELECT 1 FROM public.withdrawal_requests wr
      WHERE wr.user_id = v_user_id
        AND wr.funds_reserved = false
        AND wr.status IN ('pending', 'approved')
    ) THEN
      RAISE EXCEPTION 'wallet has an unresolved legacy withdrawal request' USING ERRCODE = 'P0001';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS guard_debits_for_unreserved_withdrawals ON public.transactions;
CREATE TRIGGER guard_debits_for_unreserved_withdrawals
  BEFORE INSERT ON public.transactions
  FOR EACH ROW EXECUTE FUNCTION public.guard_debits_for_unreserved_withdrawals();

CREATE OR REPLACE FUNCTION public.app_create_wallet_withdrawal_request(
  p_user_id uuid,
  p_amount_jod numeric,
  p_payout_method text,
  p_bank_account text,
  p_pin_verified boolean,
  p_idempotency_key text
)
RETURNS TABLE (request_id uuid, status text, replayed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_wallet_id uuid;
  v_balance numeric;
  v_wallet_status public.wallet_status_v2;
  v_request_id uuid;
  v_status text;
  v_transaction_id uuid;
  v_existing public.withdrawal_requests%ROWTYPE;
BEGIN
  IF p_user_id IS NULL OR p_amount_jod IS NULL OR p_amount_jod < 1
     OR p_amount_jod > 2000 OR p_amount_jod <> round(p_amount_jod, 2) THEN
    RAISE EXCEPTION 'invalid withdrawal amount' USING ERRCODE = '22023';
  END IF;
  IF p_payout_method IS NULL OR p_payout_method NOT IN ('bank_transfer', 'cliq_alias', 'cash_pickup') THEN
    RAISE EXCEPTION 'invalid payout method' USING ERRCODE = '22023';
  END IF;
  IF p_bank_account IS NULL OR length(btrim(p_bank_account)) = 0 OR length(p_bank_account) > 200 THEN
    RAISE EXCEPTION 'invalid payout destination' USING ERRCODE = '22023';
  END IF;
  IF p_idempotency_key IS NULL OR p_idempotency_key !~ '^[A-Za-z0-9_-]{16,128}$' THEN
    RAISE EXCEPTION 'invalid idempotency key' USING ERRCODE = '22023';
  END IF;

  SELECT w.wallet_id, w.balance, w.wallet_status
    INTO v_wallet_id, v_balance, v_wallet_status
    FROM public.wallets AS w
   WHERE w.user_id = p_user_id
   FOR UPDATE;
  IF v_wallet_id IS NULL THEN
    RAISE EXCEPTION 'wallet not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_wallet_status <> 'active' THEN
    RAISE EXCEPTION 'wallet is not active' USING ERRCODE = '42501';
  END IF;

  -- Check retries after the wallet lock so duplicate calls serialize. If the
  -- key already exists, return its original request without moving money again.
  SELECT * INTO v_existing
    FROM public.withdrawal_requests AS wr
   WHERE wr.user_id = p_user_id AND wr.idempotency_key = p_idempotency_key
   FOR UPDATE;
  IF FOUND THEN
    IF v_existing.amount_jod <> p_amount_jod
       OR v_existing.payout_method <> p_payout_method
       OR v_existing.bank_account <> btrim(p_bank_account) THEN
      RAISE EXCEPTION 'idempotency key reused with a different withdrawal request' USING ERRCODE = '22023';
    END IF;
    RETURN QUERY SELECT v_existing.id, v_existing.status, true;
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.withdrawal_requests wr
    WHERE wr.user_id = p_user_id
      AND wr.funds_reserved = false
      AND wr.status IN ('pending', 'approved')
  ) THEN
    RAISE EXCEPTION 'unresolved legacy withdrawal request' USING ERRCODE = 'P0001';
  END IF;

  IF v_balance < p_amount_jod THEN
    RAISE EXCEPTION 'insufficient wallet balance' USING ERRCODE = 'P0001';
  END IF;
  IF (SELECT count(*) FROM public.withdrawal_requests wr
      WHERE wr.user_id = p_user_id AND wr.status = 'pending') >= 3 THEN
    RAISE EXCEPTION 'too many pending withdrawal requests' USING ERRCODE = 'P0001';
  END IF;

  INSERT INTO public.withdrawal_requests (
    user_id, amount_jod, payout_method, bank_account, pin_verified, status, idempotency_key, funds_reserved, reserved_at
  ) VALUES (
    p_user_id, p_amount_jod, p_payout_method, btrim(p_bank_account), coalesce(p_pin_verified, false), 'pending', p_idempotency_key, true, now()
  ) RETURNING id, withdrawal_requests.status INTO v_request_id, v_status;

  v_transaction_id := public.wallet_post_transaction(
    v_wallet_id, p_amount_jod, 'withdraw_funds', 'wallet_balance', 'debit',
    'withdrawal_request', v_request_id, jsonb_build_object('request_id', v_request_id)
  );

  INSERT INTO public.withdrawal_request_events (
    withdrawal_request_id, actor_user_id, event_type, from_status, to_status, ledger_transaction_id
  ) VALUES (v_request_id, p_user_id, 'requested', NULL, 'pending', v_transaction_id);

  RETURN QUERY SELECT v_request_id, v_status, false;
END;
$$;

CREATE OR REPLACE FUNCTION public.app_transition_wallet_withdrawal_request(
  p_request_id uuid,
  p_actor_user_id uuid,
  p_next_status text,
  p_note text DEFAULT NULL,
  p_payout_reference text DEFAULT NULL
)
RETURNS TABLE (request_id uuid, status text, replayed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_request public.withdrawal_requests%ROWTYPE;
  v_user_id uuid;
  v_wallet_id uuid;
  v_balance numeric;
  v_transaction_id uuid;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_payout_reference text := nullif(btrim(coalesce(p_payout_reference, '')), '');
BEGIN
  IF p_request_id IS NULL OR p_actor_user_id IS NULL OR p_next_status IS NULL OR p_next_status NOT IN ('approved', 'rejected', 'completed', 'failed') THEN
    RAISE EXCEPTION 'invalid withdrawal transition' USING ERRCODE = '22023';
  END IF;
  IF v_note IS NOT NULL AND length(v_note) > 500 THEN
    RAISE EXCEPTION 'operator note is too long' USING ERRCODE = '22023';
  END IF;
  IF v_payout_reference IS NOT NULL AND length(v_payout_reference) > 120 THEN
    RAISE EXCEPTION 'payout reference is too long' USING ERRCODE = '22023';
  END IF;
  IF p_next_status IN ('rejected', 'failed') AND v_note IS NULL THEN
    RAISE EXCEPTION 'a reason is required when releasing reserved funds' USING ERRCODE = '22023';
  END IF;
  IF p_next_status = 'completed' AND v_payout_reference IS NULL THEN
    RAISE EXCEPTION 'payout reference is required to complete a withdrawal' USING ERRCODE = '22023';
  END IF;

  -- Use the same lock order as withdrawal creation (wallet, then request) to
  -- avoid deadlocks when a client retry races a finance decision.
  SELECT user_id INTO v_user_id
    FROM public.withdrawal_requests WHERE id = p_request_id;
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'withdrawal request not found' USING ERRCODE = 'P0002';
  END IF;
  SELECT wallet_id INTO v_wallet_id FROM public.wallets WHERE user_id = v_user_id FOR UPDATE;
  IF v_wallet_id IS NULL THEN
    RAISE EXCEPTION 'wallet not found for withdrawal request' USING ERRCODE = 'P0002';
  END IF;
  SELECT * INTO v_request
    FROM public.withdrawal_requests WHERE id = p_request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'withdrawal request not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_request.user_id <> v_user_id THEN
    RAISE EXCEPTION 'withdrawal request owner changed during transition' USING ERRCODE = '40001';
  END IF;

  IF v_request.status = p_next_status THEN
    RETURN QUERY SELECT v_request.id, v_request.status, true;
    RETURN;
  END IF;

  IF NOT ((v_request.status = 'pending' AND p_next_status IN ('approved', 'rejected'))
       OR (v_request.status = 'approved' AND p_next_status IN ('completed', 'failed'))) THEN
    RAISE EXCEPTION 'invalid withdrawal state transition' USING ERRCODE = '22023';
  END IF;

  IF p_next_status = 'completed' AND NOT v_request.funds_reserved THEN
    RAISE EXCEPTION 'withdrawal funds were not reserved; reconcile this legacy request before payment' USING ERRCODE = '22023';
  END IF;

  -- Historical pending requests had no ledger reservation. Reserve one before
  -- approval and before any external payout can be made.
  IF v_request.status = 'pending' AND p_next_status = 'approved' AND NOT v_request.funds_reserved THEN
    SELECT balance INTO v_balance FROM public.wallets WHERE wallet_id = v_wallet_id;
    IF v_balance < v_request.amount_jod THEN
      RAISE EXCEPTION 'insufficient wallet balance to reserve legacy withdrawal' USING ERRCODE = 'P0001';
    END IF;
    UPDATE public.withdrawal_requests SET funds_reserved = true, reserved_at = now() WHERE id = v_request.id;
    v_transaction_id := public.wallet_post_transaction(
      v_wallet_id, v_request.amount_jod, 'withdraw_funds', 'wallet_balance', 'debit',
      'withdrawal_request', v_request.id, jsonb_build_object('request_id', v_request.id, 'reserved_at_approval', true)
    );
  ELSIF p_next_status IN ('rejected', 'failed') AND v_request.funds_reserved THEN
    v_transaction_id := public.wallet_post_transaction(
      v_wallet_id, v_request.amount_jod, 'refund', 'wallet_balance', 'credit',
      'withdrawal_request', v_request.id,
      jsonb_build_object('refund_for_status', p_next_status)
    );
  END IF;

  UPDATE public.withdrawal_requests
     SET status = p_next_status,
         reviewed_by = CASE WHEN v_request.status = 'pending' THEN p_actor_user_id ELSE reviewed_by END,
         reviewed_at = CASE WHEN v_request.status = 'pending' THEN now() ELSE reviewed_at END,
         processed_by = CASE WHEN v_request.status = 'approved' THEN p_actor_user_id ELSE processed_by END,
         processed_at = CASE WHEN v_request.status = 'approved' THEN now() ELSE processed_at END,
         funds_reserved = CASE WHEN p_next_status IN ('rejected', 'failed') THEN false ELSE funds_reserved END,
         reserved_at = CASE WHEN p_next_status IN ('rejected', 'failed') THEN NULL ELSE reserved_at END,
         funds_refunded = CASE WHEN p_next_status IN ('rejected', 'failed') THEN v_transaction_id IS NOT NULL ELSE funds_refunded END,
         refund_transaction_id = CASE WHEN p_next_status IN ('rejected', 'failed') THEN v_transaction_id ELSE refund_transaction_id END,
         payout_reference = CASE WHEN p_next_status = 'completed' THEN v_payout_reference ELSE payout_reference END,
         operator_note = coalesce(v_note, operator_note)
   WHERE id = v_request.id;

  INSERT INTO public.withdrawal_request_events (
    withdrawal_request_id, actor_user_id, event_type, from_status, to_status, ledger_transaction_id, note
  ) VALUES (
    v_request.id, p_actor_user_id, p_next_status, v_request.status, p_next_status, v_transaction_id, v_note
  );

  RETURN QUERY SELECT v_request.id, p_next_status, false;
END;
$$;

REVOKE ALL ON FUNCTION public.app_create_wallet_withdrawal_request(uuid, numeric, text, text, boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.app_transition_wallet_withdrawal_request(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_create_wallet_withdrawal_request(uuid, numeric, text, text, boolean, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.app_transition_wallet_withdrawal_request(uuid, uuid, text, text, text) TO service_role;

COMMENT ON FUNCTION public.app_create_wallet_withdrawal_request(uuid, numeric, text, text, boolean, text) IS
  'Creates an idempotent withdrawal request and reserves JOD funds in one transaction.';
COMMENT ON FUNCTION public.app_transition_wallet_withdrawal_request(uuid, uuid, text, text, text) IS
  'Applies a legal finance review transition and releases reserved funds once on rejection or confirmed payout failure.';
COMMENT ON TABLE public.withdrawal_requests IS
  'New withdrawal requests reserve funds from wallets.balance on creation. Rejected or confirmed failed payouts refund reserved funds atomically; completed requests require a payout reference. funds_reserved and funds_refunded distinguish pre-migration legacy requests from debited and refunded requests.';
