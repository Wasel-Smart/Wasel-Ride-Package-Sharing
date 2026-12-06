-- =============================================================================
-- Migration: Remediation runtime tables & columns for Vehicles, Bus Bookings,
--            Scheduled Pickups, Emergency Contacts, and Wallet Rewards.
-- Date:      2026-12-06
-- Purpose:
--   Aligns Postgres schema with canonical edge API handlers and Web/Mobile UI
--   so no feature falls back to client-only localStorage or missing tables.
-- =============================================================================

BEGIN;

-- ── 1. Vehicles optional metadata columns ─────────────────────────────────────
ALTER TABLE public.vehicles
  ADD COLUMN IF NOT EXISTS make text,
  ADD COLUMN IF NOT EXISTS model text,
  ADD COLUMN IF NOT EXISTS year integer,
  ADD COLUMN IF NOT EXISTS color text,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS insurance_expiry date,
  ADD COLUMN IF NOT EXISTS registration_document_url text;

-- ── 2. Bus Bookings (route-level tickets backed by public.bus_routes) ─────────
CREATE TABLE IF NOT EXISTS public.bus_bookings (
  booking_id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  route_id         text NOT NULL REFERENCES public.bus_routes(route_id) ON DELETE RESTRICT,
  from_city        text NOT NULL,
  to_city          text NOT NULL,
  schedule_date    date NOT NULL,
  departure_time   text NOT NULL,
  seats            integer NOT NULL DEFAULT 1 CHECK (seats BETWEEN 1 AND 8),
  seat_preference  text NOT NULL DEFAULT 'window' CHECK (seat_preference IN ('window', 'aisle', 'front-zone')),
  schedule_mode    text NOT NULL DEFAULT 'schedule-later' CHECK (schedule_mode IN ('depart-now', 'schedule-later')),
  total_price      numeric(14,2) NOT NULL DEFAULT 0 CHECK (total_price >= 0),
  ticket_code      text NOT NULL UNIQUE,
  status           text NOT NULL DEFAULT 'confirmed' CHECK (status IN ('pending_payment', 'confirmed', 'cancelled', 'completed')),
  payment_status   text NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid', 'refunded')),
  pickup_stop      text,
  dropoff_stop     text,
  created_at       timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at       timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_bus_bookings_user_created
  ON public.bus_bookings (user_id, created_at DESC);

ALTER TABLE public.bus_bookings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS bus_bookings_select_own ON public.bus_bookings;
CREATE POLICY bus_bookings_select_own ON public.bus_bookings
  FOR SELECT TO authenticated
  USING (user_id = (SELECT public.current_user_id()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS bus_bookings_insert_own ON public.bus_bookings;
CREATE POLICY bus_bookings_insert_own ON public.bus_bookings
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT public.current_user_id()));

DROP POLICY IF EXISTS bus_bookings_update_own ON public.bus_bookings;
CREATE POLICY bus_bookings_update_own ON public.bus_bookings
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT public.current_user_id()) OR (SELECT public.is_admin()))
  WITH CHECK (user_id = (SELECT public.current_user_id()) OR (SELECT public.is_admin()));

GRANT SELECT, INSERT, UPDATE ON public.bus_bookings TO authenticated;

-- ── 3. Scheduled Pickups (ride & package recurring scheduling) ──────────────
CREATE TABLE IF NOT EXISTS public.scheduled_pickups (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  item_type         text NOT NULL DEFAULT 'ride' CHECK (item_type IN ('ride', 'package')),
  status            text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'active', 'matched', 'completed', 'cancelled')),
  pickup_location   text NOT NULL,
  pickup_lat        double precision,
  pickup_lng        double precision,
  dropoff_location  text,
  dropoff_lat       double precision,
  dropoff_lng       double precision,
  scheduled_at      timestamptz NOT NULL,
  recurring_pattern text NOT NULL DEFAULT 'once' CHECK (recurring_pattern IN ('once', 'daily', 'weekdays', 'weekly')),
  notes             text,
  contact_name      text,
  contact_phone     text,
  estimated_price   numeric(14,2),
  created_at        timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at        timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_scheduled_pickups_user_scheduled
  ON public.scheduled_pickups (user_id, scheduled_at ASC);

ALTER TABLE public.scheduled_pickups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS scheduled_pickups_select_own ON public.scheduled_pickups;
CREATE POLICY scheduled_pickups_select_own ON public.scheduled_pickups
  FOR SELECT TO authenticated
  USING (user_id = (SELECT public.current_user_id()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS scheduled_pickups_insert_own ON public.scheduled_pickups;
CREATE POLICY scheduled_pickups_insert_own ON public.scheduled_pickups
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT public.current_user_id()));

DROP POLICY IF EXISTS scheduled_pickups_update_own ON public.scheduled_pickups;
CREATE POLICY scheduled_pickups_update_own ON public.scheduled_pickups
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT public.current_user_id()) OR (SELECT public.is_admin()))
  WITH CHECK (user_id = (SELECT public.current_user_id()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS scheduled_pickups_delete_own ON public.scheduled_pickups;
CREATE POLICY scheduled_pickups_delete_own ON public.scheduled_pickups
  FOR DELETE TO authenticated
  USING (user_id = (SELECT public.current_user_id()) OR (SELECT public.is_admin()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.scheduled_pickups TO authenticated;

-- ── 4. Emergency / Trusted Contacts ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.emergency_contacts (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  name         text NOT NULL,
  phone        text NOT NULL,
  relationship text NOT NULL DEFAULT 'Family',
  created_at   timestamptz NOT NULL DEFAULT timezone('utc', now()),
  updated_at   timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE INDEX IF NOT EXISTS idx_emergency_contacts_user
  ON public.emergency_contacts (user_id, created_at ASC);

ALTER TABLE public.emergency_contacts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS emergency_contacts_select_own ON public.emergency_contacts;
CREATE POLICY emergency_contacts_select_own ON public.emergency_contacts
  FOR SELECT TO authenticated
  USING (user_id = (SELECT public.current_user_id()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS emergency_contacts_insert_own ON public.emergency_contacts;
CREATE POLICY emergency_contacts_insert_own ON public.emergency_contacts
  FOR INSERT TO authenticated
  WITH CHECK (user_id = (SELECT public.current_user_id()));

DROP POLICY IF EXISTS emergency_contacts_update_own ON public.emergency_contacts;
CREATE POLICY emergency_contacts_update_own ON public.emergency_contacts
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT public.current_user_id()) OR (SELECT public.is_admin()))
  WITH CHECK (user_id = (SELECT public.current_user_id()) OR (SELECT public.is_admin()));

DROP POLICY IF EXISTS emergency_contacts_delete_own ON public.emergency_contacts;
CREATE POLICY emergency_contacts_delete_own ON public.emergency_contacts
  FOR DELETE TO authenticated
  USING (user_id = (SELECT public.current_user_id()) OR (SELECT public.is_admin()));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.emergency_contacts TO authenticated;

-- ── 5. Wallet Rewards & Claims ────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.wallet_rewards (
  reward_id       text PRIMARY KEY,
  title           text NOT NULL,
  description     text NOT NULL,
  reward_type     text NOT NULL DEFAULT 'credit' CHECK (reward_type IN ('credit', 'discount', 'badge')),
  amount_jod      numeric(14,2) NOT NULL DEFAULT 0 CHECK (amount_jod >= 0 AND amount_jod <= 50),
  required_trips  integer NOT NULL DEFAULT 1 CHECK (required_trips >= 0),
  is_active       boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT timezone('utc', now())
);

CREATE TABLE IF NOT EXISTS public.wallet_reward_claims (
  claim_id    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reward_id   text NOT NULL REFERENCES public.wallet_rewards(reward_id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  claimed_at  timestamptz NOT NULL DEFAULT timezone('utc', now()),
  UNIQUE (reward_id, user_id)
);

ALTER TABLE public.wallet_rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallet_reward_claims ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS wallet_rewards_read_all ON public.wallet_rewards;
CREATE POLICY wallet_rewards_read_all ON public.wallet_rewards
  FOR SELECT TO authenticated
  USING (is_active);

DROP POLICY IF EXISTS wallet_reward_claims_select_own ON public.wallet_reward_claims;
CREATE POLICY wallet_reward_claims_select_own ON public.wallet_reward_claims
  FOR SELECT TO authenticated
  USING (user_id = (SELECT public.current_user_id()) OR (SELECT public.is_admin()));

GRANT SELECT ON public.wallet_rewards TO authenticated;
GRANT SELECT ON public.wallet_reward_claims TO authenticated;

INSERT INTO public.wallet_rewards (reward_id, title, description, reward_type, amount_jod, required_trips, is_active)
VALUES
  ('first-ride-bonus', 'First Journey Credit', 'Complete your first verified ride or package trip on Wasel.', 'credit', 1.50, 1, true),
  ('commuter-streak-5', 'Corridor Commuter Milestone', 'Complete 5 confirmed trips across Jordan corridors.', 'credit', 3.00, 5, true),
  ('green-pioneer-10', 'Movement Green Pioneer', 'Reach 10 completed trips saving intercity CO2 emissions.', 'credit', 5.00, 10, true)
ON CONFLICT (reward_id) DO NOTHING;

COMMIT;
