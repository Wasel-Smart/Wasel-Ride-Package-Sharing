-- =============================================================================
-- Migration: WaselPlus Membership & Commuter Pass
-- Date:      2026-11-29
-- Purpose:   Persist WaselPlus subscriptions and commuter passes in the DB
--            so membership state survives page reloads, device switches and
--            is auditable.
--
-- Tables
-- ------
--   wasel_plus_memberships   -- one row per user, tracks active/cancelled
--   commuter_passes          -- one row per active pass per user
--   movement_credits         -- append-only credit ledger per user
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. wasel_plus_memberships
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wasel_plus_memberships (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID        NOT NULL REFERENCES public.profiles ( id ) ON DELETE CASCADE,
  status          TEXT        NOT NULL DEFAULT 'active'
                              CHECK ( status IN ( 'active', 'cancelled', 'expired' ) ),
  price_jod       NUMERIC(8,3) NOT NULL DEFAULT 4.990,
  activated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancelled_at    TIMESTAMPTZ,
  expires_at      TIMESTAMPTZ,            -- NULL = indefinite (manual cancel only)
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS wasel_plus_memberships_active_user
  ON public.wasel_plus_memberships ( user_id )
  WHERE status = 'active';

COMMENT ON TABLE public.wasel_plus_memberships IS
  'One active WaselPlus subscription per user. '
  'Status transitions: active -> cancelled | expired.';

-- ---------------------------------------------------------------------------
-- 2. commuter_passes
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.commuter_passes (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID        NOT NULL REFERENCES public.profiles ( id ) ON DELETE CASCADE,
  corridor_id     TEXT        NOT NULL,
  corridor_label  TEXT        NOT NULL,
  price_jod       NUMERIC(8,3) NOT NULL,
  status          TEXT        NOT NULL DEFAULT 'active'
                              CHECK ( status IN ( 'active', 'cancelled' ) ),
  started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  cancelled_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS commuter_passes_active_user
  ON public.commuter_passes ( user_id )
  WHERE status = 'active';

COMMENT ON TABLE public.commuter_passes IS
  'One active commuter pass per user. corridor_id matches the client-side corridor catalogue.';

-- ---------------------------------------------------------------------------
-- 3. movement_credits  (append-only ledger)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.movement_credits (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID        NOT NULL REFERENCES public.profiles ( id ) ON DELETE CASCADE,
  delta           INTEGER     NOT NULL,   -- positive = earned, negative = spent
  reason          TEXT        NOT NULL,   -- e.g. 'ride_booked', 'pass_started', 'referral_unlocked'
  reference_id    UUID,                   -- optional FK to trips/bookings/etc
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS movement_credits_user_id ON public.movement_credits ( user_id );

COMMENT ON TABLE public.movement_credits IS
  'Append-only movement credit ledger. Balance = SUM(delta) per user.';

-- ---------------------------------------------------------------------------
-- 4. RLS
-- ---------------------------------------------------------------------------
ALTER TABLE public.wasel_plus_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commuter_passes        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movement_credits       ENABLE ROW LEVEL SECURITY;

-- Users can only see their own rows
CREATE POLICY "users_own_plus_membership"
  ON public.wasel_plus_memberships FOR ALL
  USING ( auth.uid() = user_id );

CREATE POLICY "users_own_commuter_pass"
  ON public.commuter_passes FOR ALL
  USING ( auth.uid() = user_id );

CREATE POLICY "users_own_movement_credits"
  ON public.movement_credits FOR SELECT
  USING ( auth.uid() = user_id );

-- Service role may insert credits on behalf of users (trip completion etc.)
CREATE POLICY "service_insert_movement_credits"
  ON public.movement_credits FOR INSERT
  WITH CHECK ( true );  -- caller must be service-role; enforced at edge layer

-- ---------------------------------------------------------------------------
-- 5. updated_at trigger helper (reuse pattern from existing tables)
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'set_updated_at_wasel_plus_memberships'
  ) THEN
    CREATE TRIGGER set_updated_at_wasel_plus_memberships
      BEFORE UPDATE ON public.wasel_plus_memberships
      FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
  END IF;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_trigger
    WHERE tgname = 'set_updated_at_commuter_passes'
  ) THEN
    CREATE TRIGGER set_updated_at_commuter_passes
      BEFORE UPDATE ON public.commuter_passes
      FOR EACH ROW EXECUTE FUNCTION public.handle_updated_at();
  END IF;
END $$;
