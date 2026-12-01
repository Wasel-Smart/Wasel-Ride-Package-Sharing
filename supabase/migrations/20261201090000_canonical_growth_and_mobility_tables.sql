-- Canonical service-owned growth and mobility support tables.
-- Created after 20260327090000 so all user references target public.users,
-- never the legacy tables renamed by the cutover migration.

CREATE TABLE IF NOT EXISTS public.pricing_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL UNIQUE,
  mode TEXT NOT NULL CHECK (mode IN ('carpooling', 'on_demand', 'scheduled', 'package', 'return')),
  base_fare_jod NUMERIC(10,2) NOT NULL DEFAULT 0,
  per_km_jod NUMERIC(10,2) NOT NULL DEFAULT 0,
  per_minute_jod NUMERIC(10,2) NOT NULL DEFAULT 0,
  surge_enabled BOOLEAN NOT NULL DEFAULT false,
  min_surge NUMERIC(3,2) NOT NULL DEFAULT 1.0,
  max_surge NUMERIC(3,2) NOT NULL DEFAULT 3.0,
  corridor TEXT,
  day_of_week INTEGER[],
  time_of_day_start TIME,
  time_of_day_end TIME,
  weather_multiplier NUMERIC(3,2) NOT NULL DEFAULT 1.0,
  event_multiplier NUMERIC(3,2) NOT NULL DEFAULT 1.0,
  is_active BOOLEAN NOT NULL DEFAULT true,
  priority INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT pricing_rules_surge_range CHECK (min_surge >= 0 AND max_surge >= min_surge)
);

CREATE TABLE IF NOT EXISTS public.demand_forecasts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  corridor TEXT NOT NULL,
  forecast_date DATE NOT NULL,
  forecast_hour INTEGER CHECK (forecast_hour >= 0 AND forecast_hour <= 23),
  predicted_demand INTEGER NOT NULL CHECK (predicted_demand >= 0),
  predicted_supply INTEGER NOT NULL CHECK (predicted_supply >= 0),
  predicted_surge NUMERIC(3,2) NOT NULL DEFAULT 1.0,
  confidence_score NUMERIC(5,2) CHECK (confidence_score BETWEEN 0 AND 100),
  recommended_drivers_needed INTEGER,
  recommended_incentive_jod NUMERIC(10,2),
  model_version TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT demand_forecasts_corridor_slot_key UNIQUE (corridor, forecast_date, forecast_hour)
);

CREATE TABLE IF NOT EXISTS public.corridor_analytics (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  corridor TEXT NOT NULL,
  date DATE NOT NULL,
  total_trips INTEGER NOT NULL DEFAULT 0,
  carpooling_trips INTEGER NOT NULL DEFAULT 0,
  on_demand_trips INTEGER NOT NULL DEFAULT 0,
  package_deliveries INTEGER NOT NULL DEFAULT 0,
  total_revenue NUMERIC(10,2) NOT NULL DEFAULT 0,
  average_price_per_trip NUMERIC(10,2),
  average_demand INTEGER,
  average_supply INTEGER,
  average_surge NUMERIC(3,2),
  average_wait_time_min INTEGER,
  match_success_rate NUMERIC(5,2),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT corridor_analytics_corridor_date_key UNIQUE (corridor, date)
);

CREATE TABLE IF NOT EXISTS public.referrals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  referee_id UUID REFERENCES public.users(id) ON DELETE CASCADE,
  referral_code TEXT,
  referrer_reward_jod NUMERIC(10,2) NOT NULL DEFAULT 2.00,
  referee_reward_jod NUMERIC(10,2) NOT NULL DEFAULT 0.00,
  referrer_rewarded BOOLEAN NOT NULL DEFAULT false,
  referee_rewarded BOOLEAN NOT NULL DEFAULT false,
  referee_completed_first_trip BOOLEAN NOT NULL DEFAULT false,
  redeemed_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  rewarded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT referrals_not_self_refer CHECK (referrer_id IS NULL OR referee_id IS NULL OR referrer_id <> referee_id)
);

-- Add columns used by current referral services to installations that still
-- have the earlier, incomplete referrals table.
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS referral_code TEXT;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS redeemed_at TIMESTAMPTZ;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS rewarded_at TIMESTAMPTZ;
ALTER TABLE public.referrals ADD COLUMN IF NOT EXISTS referee_rewarded BOOLEAN NOT NULL DEFAULT false;

-- Earlier schema versions attached referrals to the legacy users table.
-- Rebind the two user references to the canonical public.users table. Stop
-- rather than silently orphaning reward history if a deployment needs a
-- deliberate legacy-user reconciliation.
DO $referral_fk$
DECLARE
  fk RECORD;
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.referrals r
    LEFT JOIN public.users u_referrer ON u_referrer.id = r.referrer_id
    LEFT JOIN public.users u_referee ON u_referee.id = r.referee_id
    WHERE (r.referrer_id IS NOT NULL AND u_referrer.id IS NULL)
       OR (r.referee_id IS NOT NULL AND u_referee.id IS NULL)
  ) THEN
    RAISE EXCEPTION 'Referral records reference users absent from canonical public.users; reconcile legacy referral IDs before applying this migration';
  END IF;

  FOR fk IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.referrals'::regclass
      AND contype = 'f'
      AND (
        position('referrer_id' IN pg_get_constraintdef(oid)) > 0
        OR position('referee_id' IN pg_get_constraintdef(oid)) > 0
      )
  LOOP
    EXECUTE format('ALTER TABLE public.referrals DROP CONSTRAINT %I', fk.conname);
  END LOOP;

  ALTER TABLE public.referrals
    ADD CONSTRAINT referrals_referrer_id_fkey
    FOREIGN KEY (referrer_id) REFERENCES public.users(id) ON DELETE CASCADE NOT VALID;
  ALTER TABLE public.referrals
    ADD CONSTRAINT referrals_referee_id_fkey
    FOREIGN KEY (referee_id) REFERENCES public.users(id) ON DELETE CASCADE NOT VALID;
  ALTER TABLE public.referrals VALIDATE CONSTRAINT referrals_referrer_id_fkey;
  ALTER TABLE public.referrals VALIDATE CONSTRAINT referrals_referee_id_fkey;
END
$referral_fk$;

CREATE INDEX IF NOT EXISTS pricing_rules_active_priority_idx
  ON public.pricing_rules (is_active, priority DESC);
CREATE INDEX IF NOT EXISTS demand_forecasts_corridor_date_idx
  ON public.demand_forecasts (corridor, forecast_date DESC);
CREATE INDEX IF NOT EXISTS corridor_analytics_corridor_date_idx
  ON public.corridor_analytics (corridor, date DESC);
CREATE INDEX IF NOT EXISTS referrals_referrer_created_idx
  ON public.referrals (referrer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS referrals_referee_created_idx
  ON public.referrals (referee_id, created_at DESC);

-- These tables contain pricing controls, internal forecasts, and reward data.
-- No browser/mobile role may read or mutate them directly.
DO $rls$
DECLARE
  table_name TEXT;
  policy RECORD;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['pricing_rules', 'demand_forecasts', 'corridor_analytics', 'referrals']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    FOR policy IN
      SELECT policyname
      FROM pg_policies
      WHERE schemaname = 'public' AND tablename = table_name
    LOOP
      EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', policy.policyname, table_name);
    END LOOP;
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated', table_name);
    EXECUTE format('GRANT ALL ON TABLE public.%I TO service_role', table_name);
  END LOOP;
END
$rls$;

COMMENT ON TABLE public.pricing_rules IS 'Server-managed pricing rules; client roles have no direct access.';
COMMENT ON TABLE public.demand_forecasts IS 'Internal demand forecast outputs generated by trusted mobility services.';
COMMENT ON TABLE public.corridor_analytics IS 'Aggregated corridor metrics generated by trusted mobility services.';
COMMENT ON TABLE public.referrals IS 'Referral attribution and reward ledger bound to canonical public.users identities.';
