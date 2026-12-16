-- Restore the wallet reward runtime tables and make claiming one atomic database operation.
-- This migration is additive. Rollback intentionally retains reward history and enum values.
BEGIN;

ALTER TYPE public.transaction_type_v2 ADD VALUE IF NOT EXISTS 'reward';

CREATE TABLE IF NOT EXISTS public.wallet_rewards (
  reward_id text PRIMARY KEY,
  title text NOT NULL,
  description text NOT NULL,
  reward_type text NOT NULL DEFAULT 'credit'
    CHECK (reward_type IN ('credit', 'discount', 'badge')),
  amount_jod numeric(14,2) NOT NULL DEFAULT 0
    CHECK (amount_jod >= 0 AND amount_jod <= 50),
  required_trips integer NOT NULL DEFAULT 1
    CHECK (required_trips >= 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wallet_reward_claims (
  claim_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reward_id text NOT NULL REFERENCES public.wallet_rewards(reward_id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  claimed_at timestamptz NOT NULL DEFAULT now()
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.wallet_reward_claims
    GROUP BY reward_id, user_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'wallet_reward_claims contains duplicate reward/user pairs; reconcile before adding uniqueness';
  END IF;
END
$$;

DO $$
BEGIN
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
    ALTER TABLE public.wallet_reward_claims
      ADD CONSTRAINT wallet_reward_claims_reward_user_key UNIQUE (reward_id, user_id);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS wallet_reward_claims_user_claimed_idx
  ON public.wallet_reward_claims (user_id, claimed_at DESC);

ALTER TABLE public.wallet_rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_reward_claims ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.wallet_rewards FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.wallet_reward_claims FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.wallet_rewards TO service_role;
GRANT SELECT, INSERT ON TABLE public.wallet_reward_claims TO service_role;

COMMENT ON TABLE public.wallet_rewards IS
  'Server-managed wallet reward catalogue. Accessed through authenticated edge handlers.';
COMMENT ON TABLE public.wallet_reward_claims IS
  'Server-managed reward claim ledger. Claim and wallet credit are committed atomically by app_claim_wallet_reward.';

INSERT INTO public.wallet_rewards
  (reward_id, title, description, reward_type, amount_jod, required_trips, is_active)
VALUES
  ('first-ride-bonus', 'First Journey Credit', 'Complete your first verified ride or package trip on Wasel.', 'credit', 1.50, 1, true),
  ('commuter-streak-5', 'Corridor Commuter Milestone', 'Complete 5 confirmed trips across Jordan corridors.', 'credit', 3.00, 5, true),
  ('green-pioneer-10', 'Movement Green Pioneer', 'Reach 10 completed trips saving intercity CO2 emissions.', 'credit', 5.00, 10, true)
ON CONFLICT (reward_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.app_claim_wallet_reward(
  p_user_id uuid,
  p_reward_id text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  v_reward public.wallet_rewards%ROWTYPE;
  v_completed_trips bigint;
  v_wallet_id uuid;
  v_claim_id uuid;
  v_transaction_id uuid;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'service_role is required'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL OR nullif(btrim(p_reward_id), '') IS NULL THEN
    RAISE EXCEPTION 'user_id and reward_id are required'
      USING ERRCODE = '22023';
  END IF;

  SELECT *
    INTO v_reward
    FROM public.wallet_rewards
   WHERE reward_id = btrim(p_reward_id)
     AND is_active = true
   FOR SHARE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('claimed', false, 'reason', 'not_available');
  END IF;

  SELECT claim_id
    INTO v_claim_id
    FROM public.wallet_reward_claims
   WHERE reward_id = v_reward.reward_id
     AND user_id = p_user_id;

  IF FOUND THEN
    SELECT transaction_id
      INTO v_transaction_id
      FROM public.transactions
     WHERE metadata ->> 'claim_id' = v_claim_id::text
       AND transaction_type = 'reward'::public.transaction_type_v2
       AND direction = 'credit'
     LIMIT 1;

    RETURN jsonb_build_object(
      'claimed', true,
      'alreadyClaimed', true,
      'rewardId', v_reward.reward_id,
      'claimId', v_claim_id,
      'transactionId', v_transaction_id,
      'amountJod', v_reward.amount_jod
    );
  END IF;

  SELECT count(*)
    INTO v_completed_trips
    FROM public.bookings
   WHERE passenger_id = p_user_id
     AND booking_status = 'completed';

  IF v_completed_trips < v_reward.required_trips THEN
    RETURN jsonb_build_object('claimed', false, 'reason', 'not_eligible');
  END IF;

  IF v_reward.amount_jod > 0 THEN
    SELECT wallet_id
      INTO v_wallet_id
      FROM public.wallets
     WHERE user_id = p_user_id
     FOR UPDATE;

    IF v_wallet_id IS NULL THEN
      RETURN jsonb_build_object('claimed', false, 'reason', 'wallet_unavailable');
    END IF;
  END IF;

  INSERT INTO public.wallet_reward_claims (reward_id, user_id)
  VALUES (v_reward.reward_id, p_user_id)
  ON CONFLICT (reward_id, user_id) DO NOTHING
  RETURNING claim_id INTO v_claim_id;

  IF v_claim_id IS NULL THEN
    -- Another request won the unique-key race. Return its committed result so
    -- a network retry is idempotent and never credits the wallet twice.
    SELECT claim_id
      INTO v_claim_id
      FROM public.wallet_reward_claims
     WHERE reward_id = v_reward.reward_id
       AND user_id = p_user_id;

    SELECT transaction_id
      INTO v_transaction_id
      FROM public.transactions
     WHERE metadata ->> 'claim_id' = v_claim_id::text
       AND transaction_type = 'reward'::public.transaction_type_v2
       AND direction = 'credit'
     LIMIT 1;

    RETURN jsonb_build_object(
      'claimed', true,
      'alreadyClaimed', true,
      'rewardId', v_reward.reward_id,
      'claimId', v_claim_id,
      'transactionId', v_transaction_id,
      'amountJod', v_reward.amount_jod
    );
  END IF;

  IF v_reward.amount_jod > 0 THEN
    v_transaction_id := public.wallet_post_transaction(
      v_wallet_id,
      v_reward.amount_jod,
      'reward'::public.transaction_type_v2,
      'wallet_balance'::public.payment_method_v2,
      'credit',
      'reward',
      NULL,
      jsonb_build_object(
        'reward_id', v_reward.reward_id,
        'claim_id', v_claim_id,
        'title', v_reward.title
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'claimed', true,
    'alreadyClaimed', false,
    'rewardId', v_reward.reward_id,
    'claimId', v_claim_id,
    'transactionId', v_transaction_id,
    'amountJod', v_reward.amount_jod
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.app_claim_wallet_reward(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_claim_wallet_reward(uuid, text) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
