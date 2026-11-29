-- =====================================================
-- W Mobility Platform - Complete Database Schema
-- =====================================================
-- Version: 4.0 (Unified Mobility OS - Hybrid Model)
-- Date: March 20, 2026
-- Description: Production-ready schema for carpooling + on-demand + package delivery
-- =====================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "postgis";
CREATE EXTENSION IF NOT EXISTS "pg_trgm";
-- For fuzzy text search
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
-- For encryption

-- =====================================================
-- ENUMS
-- =====================================================

-- Enum types are created only when absent. The canonical baseline owns shared
-- enums such as trip_status, payment_status, payment_method and notification_type.
DO $types$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='user_role') THEN
    EXECUTE 'CREATE TYPE public.user_role AS ENUM (''passenger'', ''driver'', ''both'', ''admin'')';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='trip_mode') THEN
    EXECUTE 'CREATE TYPE public.trip_mode AS ENUM (''carpooling'', ''on_demand'', ''scheduled'', ''package'', ''return'')';
  END IF;
  -- Keep mobility lifecycle values separate from the canonical trip_status enum
  -- owned by the baseline migration. The latter intentionally has a smaller set.
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='mobility_workflow_status') THEN
    EXECUTE 'CREATE TYPE public.mobility_workflow_status AS ENUM (''posted'', ''requested'', ''matched'', ''accepted'', ''booked'', ''confirmed'', ''pickup'', ''in_progress'', ''completed'', ''cancelled'', ''disputed'')';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='gender') THEN
    EXECUTE 'CREATE TYPE public.gender AS ENUM (''male'', ''female'', ''unspecified'')';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='gender_preference') THEN
    EXECUTE 'CREATE TYPE public.gender_preference AS ENUM (''mixed'', ''women_only'', ''men_only'', ''family_only'')';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='vehicle_type') THEN
    EXECUTE 'CREATE TYPE public.vehicle_type AS ENUM (''economy'', ''comfort'', ''premium'', ''van'', ''suv'')';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='package_size') THEN
    EXECUTE 'CREATE TYPE public.package_size AS ENUM (''small'', ''medium'', ''large'', ''extra_large'')';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='payment_status') THEN
    EXECUTE 'CREATE TYPE public.payment_status AS ENUM (''pending'', ''processing'', ''completed'', ''failed'', ''refunded'')';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='payment_method') THEN
    EXECUTE 'CREATE TYPE public.payment_method AS ENUM (''cash'', ''card'', ''wallet'', ''apple_pay'', ''google_pay'', ''split'')';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='verification_status') THEN
    EXECUTE 'CREATE TYPE public.verification_status AS ENUM (''unverified'', ''pending'', ''verified'', ''rejected'')';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='driver_status') THEN
    EXECUTE 'CREATE TYPE public.driver_status AS ENUM (''offline'', ''online'', ''busy'', ''in_trip'')';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname='public' AND t.typname='notification_type') THEN
    EXECUTE 'CREATE TYPE public.notification_type AS ENUM (''trip_request'', ''trip_matched'', ''trip_accepted'', ''trip_cancelled'', ''payment_received'', ''rating_received'', ''message_received'', ''safety_alert'', ''promotion'', ''system'')';
  END IF;
END
$types$;
-- Keep the mobility workflow lifecycle enum separate from the canonical trip_status
-- enum in 20260210000000_baseline_schema.sql. Do not merge the two vocabularies:
-- baseline trip rows and mobility booking/package rows have different states.
-- CORE TABLES
-- =====================================================

-- Users table (both passengers and drivers)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  email TEXT UNIQUE NOT NULL,
  phone TEXT UNIQUE,
  full_name TEXT NOT NULL,
  avatar_url TEXT,
  role user_role DEFAULT 'passenger',
  gender gender DEFAULT 'unspecified',
  date_of_birth DATE,
  language TEXT DEFAULT 'ar', -- 'ar' or 'en'
  
  -- Verification
  email_verified BOOLEAN DEFAULT false,
  phone_verified BOOLEAN DEFAULT false,
  identity_verified verification_status DEFAULT 'unverified',
  
  -- Trust & Safety
  trust_score DECIMAL(3,2) DEFAULT 0.0 CHECK (trust_score >= 0 AND trust_score <= 5.0),
  total_trips INTEGER DEFAULT 0,
  total_trips_as_driver INTEGER DEFAULT 0,
  total_trips_as_passenger INTEGER DEFAULT 0,
  
  -- Preferences
  gender_preference gender_preference DEFAULT 'mixed',
  prayer_stops_enabled BOOLEAN DEFAULT true,
  ramadan_mode_enabled BOOLEAN DEFAULT false,
  hijab_privacy_enabled BOOLEAN DEFAULT false,
  
  -- Wallet & Earnings
  wallet_balance DECIMAL(10,2) DEFAULT 0.00,
  lifetime_earnings DECIMAL(10,2) DEFAULT 0.00,
  referral_code TEXT UNIQUE,
  referred_by UUID REFERENCES users(id),
  
  -- Status
  is_active BOOLEAN DEFAULT true,
  is_banned BOOLEAN DEFAULT false,
  last_active_at TIMESTAMPTZ,
  
  -- Metadata
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
-- Driver profiles (extended info for drivers)
CREATE TABLE IF NOT EXISTS driver_profiles (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  
  -- Vehicle information
  vehicle_make TEXT,
  vehicle_model TEXT,
  vehicle_year INTEGER,
  vehicle_color TEXT,
  vehicle_plate TEXT UNIQUE,
  vehicle_type vehicle_type DEFAULT 'economy',
  seats_available INTEGER CHECK (seats_available >= 1 AND seats_available <= 8),
  
  -- Documents
  license_number TEXT,
  license_expiry DATE,
  license_verified BOOLEAN DEFAULT false,
  insurance_number TEXT,
  insurance_expiry DATE,
  insurance_verified BOOLEAN DEFAULT false,
  vehicle_registration_verified BOOLEAN DEFAULT false,
  
  -- Driver status
  status driver_status DEFAULT 'offline',
  current_location GEOGRAPHY(Point, 4326),
  heading DECIMAL(5,2), -- 0-360 degrees
  
  -- Performance metrics
  acceptance_rate DECIMAL(5,2) DEFAULT 100.00,
  cancellation_rate DECIMAL(5,2) DEFAULT 0.00,
  average_rating DECIMAL(3,2) DEFAULT 0.0,
  total_ratings INTEGER DEFAULT 0,
  
  -- Earnings
  total_earnings DECIMAL(10,2) DEFAULT 0.00,
  this_month_earnings DECIMAL(10,2) DEFAULT 0.00,
  last_payout_at TIMESTAMPTZ,
  
  -- Settings
  auto_accept_enabled BOOLEAN DEFAULT false,
  max_pickup_distance_km INTEGER DEFAULT 5,
  preferred_corridors TEXT[], -- Array of route IDs
  
  -- Metadata
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
-- Trips table (unified for carpooling + on-demand)
CREATE TABLE IF NOT EXISTS trips (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  
  -- Trip type
  mode trip_mode NOT NULL,
  status mobility_workflow_status DEFAULT 'posted',
  
  -- Participants
  driver_id UUID REFERENCES users(id) ON DELETE SET NULL,
  created_by UUID REFERENCES users(id) NOT NULL,
  
  -- Route information
  origin_name TEXT NOT NULL,
  origin_location GEOGRAPHY(Point, 4326) NOT NULL,
  destination_name TEXT NOT NULL,
  destination_location GEOGRAPHY(Point, 4326) NOT NULL,
  distance_km DECIMAL(10,2),
  duration_minutes INTEGER,
  route_polyline TEXT, -- Encoded polyline
  
  -- Timing
  departure_time TIMESTAMPTZ,
  scheduled_pickup_time TIMESTAMPTZ,
  actual_pickup_time TIMESTAMPTZ,
  actual_dropoff_time TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  
  -- Capacity & Pricing
  total_seats INTEGER DEFAULT 1,
  available_seats INTEGER DEFAULT 1,
  price_per_seat DECIMAL(10,2),
  total_price DECIMAL(10,2),
  surge_multiplier DECIMAL(3,2) DEFAULT 1.0,
  
  -- Cultural features
  gender_preference gender_preference DEFAULT 'mixed',
  prayer_stop_enabled BOOLEAN DEFAULT false,
  prayer_stop_location GEOGRAPHY(Point, 4326),
  prayer_stop_duration_min INTEGER DEFAULT 20,
  
  -- Package delivery
  allows_packages BOOLEAN DEFAULT false,
  package_capacity_kg DECIMAL(5,2),
  
  -- AI & Optimization
  predicted_demand DECIMAL(5,2),
  corridor_id TEXT, -- e.g., 'amman-aqaba'
  cluster_id UUID, -- For multi-service clustering
  
  -- Metadata
  notes TEXT,
  cancelled_by UUID REFERENCES users(id),
  cancellation_reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
-- Trip bookings (passenger reservations)
CREATE TABLE IF NOT EXISTS trip_bookings (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  trip_id UUID REFERENCES trips(id) ON DELETE CASCADE,
  passenger_id UUID REFERENCES users(id) ON DELETE CASCADE,
  
  -- Booking details
  seats_booked INTEGER DEFAULT 1,
  price_paid DECIMAL(10,2) NOT NULL,
  
  -- Pickup/Dropoff (may differ from trip origin/destination)
  pickup_location GEOGRAPHY(Point, 4326),
  pickup_name TEXT,
  dropoff_location GEOGRAPHY(Point, 4326),
  dropoff_name TEXT,
  
  -- Status
  status mobility_workflow_status DEFAULT 'booked',
  confirmed_by_driver BOOLEAN DEFAULT false,
  
  -- Ratings & Reviews
  driver_rating DECIMAL(3,2) CHECK (driver_rating >= 0 AND driver_rating <= 5),
  passenger_rating DECIMAL(3,2) CHECK (passenger_rating >= 0 AND passenger_rating <= 5),
  driver_review TEXT,
  passenger_review TEXT,
  
  -- Metadata
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  
  UNIQUE(trip_id, passenger_id)
);
-- Package deliveries
CREATE TABLE IF NOT EXISTS packages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  
  -- Package details
  tracking_number TEXT UNIQUE NOT NULL,
  qr_code TEXT UNIQUE NOT NULL,
  
  -- Sender & Receiver
  sender_id UUID REFERENCES users(id) ON DELETE CASCADE,
  receiver_name TEXT NOT NULL,
  receiver_phone TEXT NOT NULL,
  
  -- Route
  origin_name TEXT NOT NULL,
  origin_location GEOGRAPHY(Point, 4326) NOT NULL,
  destination_name TEXT NOT NULL,
  destination_location GEOGRAPHY(Point, 4326) NOT NULL,
  
  -- Package info
  size package_size NOT NULL,
  weight_kg DECIMAL(5,2),
  description TEXT,
  declared_value DECIMAL(10,2),
  fragile BOOLEAN DEFAULT false,
  
  -- Trip assignment
  trip_id UUID REFERENCES trips(id) ON DELETE SET NULL,
  carrier_id UUID REFERENCES users(id), -- Driver carrying the package
  
  -- Pricing
  delivery_fee DECIMAL(10,2) NOT NULL,
  insurance_fee DECIMAL(10,2) DEFAULT 0.50,
  
  -- Status
  status mobility_workflow_status DEFAULT 'posted',
  picked_up_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  
  -- Verification
  pickup_verified BOOLEAN DEFAULT false,
  dropoff_verified BOOLEAN DEFAULT false,
  pickup_signature TEXT,
  dropoff_signature TEXT,
  
  -- Raje3 (e-commerce returns)
  is_return BOOLEAN DEFAULT false,
  ecommerce_order_id TEXT,
  return_reason TEXT,
  
  -- Metadata
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
-- Real-time driver locations (for on-demand matching)
CREATE TABLE IF NOT EXISTS driver_locations (
  driver_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  location GEOGRAPHY(Point, 4326) NOT NULL,
  heading DECIMAL(5,2), -- Direction in degrees
  speed_kmh DECIMAL(5,2),
  accuracy_meters DECIMAL(6,2),
  status driver_status DEFAULT 'online',
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
-- Payments
CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  
  -- Related entities
  trip_id UUID REFERENCES trips(id),
  package_id UUID REFERENCES packages(id),
  user_id UUID REFERENCES users(id) NOT NULL,
  
  -- Payment details
  amount DECIMAL(10,2) NOT NULL,
  currency TEXT DEFAULT 'JOD',
  method payment_method NOT NULL,
  status payment_status DEFAULT 'pending',
  
  -- Platform fees
  platform_commission DECIMAL(10,2),
  commission_rate DECIMAL(5,2), -- Percentage
  
  -- Gateway info
  gateway_transaction_id TEXT,
  gateway_name TEXT, -- 'stripe', 'cliq', 'cash'
  
  -- Refunds
  refunded_amount DECIMAL(10,2) DEFAULT 0.00,
  refund_reason TEXT,
  
  -- Metadata
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
-- Pricing rules (dynamic pricing configuration)
CREATE TABLE IF NOT EXISTS pricing_rules (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  
  -- Rule details
  name TEXT NOT NULL,
  mode trip_mode NOT NULL,
  
  -- Base pricing
  base_fare_jod DECIMAL(10,2) DEFAULT 0.00,
  per_km_jod DECIMAL(10,2) DEFAULT 0.50,
  per_minute_jod DECIMAL(10,2) DEFAULT 0.10,
  
  -- Surge pricing
  surge_enabled BOOLEAN DEFAULT true,
  min_surge DECIMAL(3,2) DEFAULT 1.0,
  max_surge DECIMAL(3,2) DEFAULT 3.0,
  
  -- Conditions
  corridor TEXT, -- Specific route (e.g., 'amman-aqaba')
  day_of_week INTEGER[], -- 0=Sunday, 6=Saturday
  time_of_day_start TIME,
  time_of_day_end TIME,
  
  -- Weather & Events
  weather_multiplier DECIMAL(3,2) DEFAULT 1.0,
  event_multiplier DECIMAL(3,2) DEFAULT 1.0,
  
  -- Active status
  is_active BOOLEAN DEFAULT true,
  priority INTEGER DEFAULT 0, -- Higher priority = applied first
  
  -- Metadata
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
-- Demand forecasting (AI predictions)
CREATE TABLE IF NOT EXISTS demand_forecasts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  
  -- Forecast details
  corridor TEXT NOT NULL,
  forecast_date DATE NOT NULL,
  forecast_hour INTEGER CHECK (forecast_hour >= 0 AND forecast_hour <= 23),
  
  -- Predictions
  predicted_demand INTEGER NOT NULL,
  predicted_supply INTEGER NOT NULL,
  predicted_surge DECIMAL(3,2) DEFAULT 1.0,
  confidence_score DECIMAL(5,2), -- 0-100%
  
  -- Recommendations
  recommended_drivers_needed INTEGER,
  recommended_incentive_jod DECIMAL(10,2),
  
  -- Metadata
  model_version TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  
  UNIQUE(corridor, forecast_date, forecast_hour)
);
-- Corridor analytics (route performance tracking)
CREATE TABLE IF NOT EXISTS corridor_analytics (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  
  -- Corridor info
  corridor TEXT NOT NULL,
  date DATE NOT NULL,
  
  -- Trip metrics
  total_trips INTEGER DEFAULT 0,
  carpooling_trips INTEGER DEFAULT 0,
  on_demand_trips INTEGER DEFAULT 0,
  package_deliveries INTEGER DEFAULT 0,
  
  -- Revenue
  total_revenue DECIMAL(10,2) DEFAULT 0.00,
  average_price_per_trip DECIMAL(10,2),
  
  -- Supply & Demand
  average_demand INTEGER,
  average_supply INTEGER,
  average_surge DECIMAL(3,2),
  
  -- Performance
  average_wait_time_min INTEGER,
  match_success_rate DECIMAL(5,2),
  
  -- Metadata
  created_at TIMESTAMPTZ DEFAULT NOW(),
  
  UNIQUE(corridor, date)
);
-- Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  
  -- Notification details
  type notification_type NOT NULL,
  title TEXT NOT NULL,
  title_ar TEXT,
  message TEXT NOT NULL,
  message_ar TEXT,
  
  -- Related entities
  trip_id UUID REFERENCES trips(id) ON DELETE SET NULL,
  package_id UUID REFERENCES packages(id) ON DELETE SET NULL,
  
  -- Status
  read BOOLEAN DEFAULT false,
  read_at TIMESTAMPTZ,
  
  -- Delivery
  push_sent BOOLEAN DEFAULT false,
  sms_sent BOOLEAN DEFAULT false,
  email_sent BOOLEAN DEFAULT false,
  
  -- Metadata
  metadata JSONB,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
-- Messages (chat between users)
CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  
  -- Participants
  sender_id UUID REFERENCES users(id) ON DELETE CASCADE,
  receiver_id UUID REFERENCES users(id) ON DELETE CASCADE,
  trip_id UUID REFERENCES trips(id) ON DELETE SET NULL,
  
  -- Message content
  message TEXT NOT NULL,
  
  -- Status
  read BOOLEAN DEFAULT false,
  read_at TIMESTAMPTZ,
  
  -- Metadata
  created_at TIMESTAMPTZ DEFAULT NOW()
);
-- Reviews & Ratings
CREATE TABLE IF NOT EXISTS reviews (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  trip_id UUID REFERENCES trips(id) ON DELETE CASCADE,
  
  -- Reviewer & Reviewee
  reviewer_id UUID REFERENCES users(id) ON DELETE CASCADE,
  reviewee_id UUID REFERENCES users(id) ON DELETE CASCADE,
  
  -- Rating & Review
  rating DECIMAL(3,2) NOT NULL CHECK (rating >= 0 AND rating <= 5),
  review TEXT,
  
  -- Categories (optional detailed ratings)
  punctuality_rating DECIMAL(3,2) CHECK (punctuality_rating >= 0 AND punctuality_rating <= 5),
  cleanliness_rating DECIMAL(3,2) CHECK (cleanliness_rating >= 0 AND cleanliness_rating <= 5),
  communication_rating DECIMAL(3,2) CHECK (communication_rating >= 0 AND communication_rating <= 5),
  safety_rating DECIMAL(3,2) CHECK (safety_rating >= 0 AND safety_rating <= 5),
  
  -- Metadata
  created_at TIMESTAMPTZ DEFAULT NOW(),
  
  UNIQUE(trip_id, reviewer_id, reviewee_id)
);
-- Safety incidents
CREATE TABLE IF NOT EXISTS safety_incidents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  
  -- Incident details
  trip_id UUID REFERENCES trips(id),
  reported_by UUID REFERENCES users(id) NOT NULL,
  reported_against UUID REFERENCES users(id),
  
  -- Incident info
  type TEXT NOT NULL, -- 'harassment', 'unsafe_driving', 'fraud', etc.
  severity TEXT NOT NULL, -- 'low', 'medium', 'high', 'critical'
  description TEXT NOT NULL,
  location GEOGRAPHY(Point, 4326),
  
  -- Status
  status TEXT DEFAULT 'pending', -- 'pending', 'investigating', 'resolved', 'dismissed'
  resolution TEXT,
  resolved_at TIMESTAMPTZ,
  resolved_by UUID REFERENCES users(id),
  
  -- Actions taken
  user_warned BOOLEAN DEFAULT false,
  user_suspended BOOLEAN DEFAULT false,
  user_banned BOOLEAN DEFAULT false,
  
  -- Metadata
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
-- Referrals
CREATE TABLE IF NOT EXISTS referrals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  referrer_id UUID REFERENCES users(id) ON DELETE CASCADE,
  referee_id UUID REFERENCES users(id) ON DELETE CASCADE,
  
  -- Reward tracking
  referrer_reward_jod DECIMAL(10,2) DEFAULT 10.00,
  referee_reward_jod DECIMAL(10,2) DEFAULT 10.00,
  referrer_rewarded BOOLEAN DEFAULT false,
  referee_rewarded BOOLEAN DEFAULT false,
  
  -- Conditions
  referee_completed_first_trip BOOLEAN DEFAULT false,
  
  -- Metadata
  created_at TIMESTAMPTZ DEFAULT NOW(),
  
  UNIQUE(referrer_id, referee_id)
);
-- Promo codes
CREATE TABLE IF NOT EXISTS promo_codes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  code TEXT UNIQUE NOT NULL,
  
  -- Discount details
  discount_type TEXT NOT NULL, -- 'percentage', 'fixed'
  discount_value DECIMAL(10,2) NOT NULL,
  max_discount_jod DECIMAL(10,2),
  
  -- Usage limits
  max_uses INTEGER,
  max_uses_per_user INTEGER DEFAULT 1,
  current_uses INTEGER DEFAULT 0,
  
  -- Validity
  valid_from TIMESTAMPTZ DEFAULT NOW(),
  valid_until TIMESTAMPTZ,
  is_active BOOLEAN DEFAULT true,
  
  -- Restrictions
  min_trip_amount DECIMAL(10,2),
  mode trip_mode, -- NULL = all modes
  first_trip_only BOOLEAN DEFAULT false,
  
  -- Metadata
  created_at TIMESTAMPTZ DEFAULT NOW()
);
-- Promo code usage
CREATE TABLE IF NOT EXISTS promo_code_usage (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  promo_code_id UUID REFERENCES promo_codes(id) ON DELETE CASCADE,
  user_id UUID REFERENCES users(id) ON DELETE CASCADE,
  trip_id UUID REFERENCES trips(id) ON DELETE CASCADE,
  
  discount_applied DECIMAL(10,2) NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  
  UNIQUE(promo_code_id, trip_id)
);
-- =====================================================
-- Canonical tables retain their baseline indexes. Add indexes only for
-- legacy-only tables introduced by this migration.
CREATE INDEX IF NOT EXISTS idx_legacy_driver_profiles_status ON public.driver_profiles(status);
CREATE INDEX IF NOT EXISTS idx_legacy_driver_profiles_location ON public.driver_profiles USING GIST(current_location);
CREATE INDEX IF NOT EXISTS idx_legacy_trip_bookings_trip ON public.trip_bookings(trip_id);
CREATE INDEX IF NOT EXISTS idx_legacy_trip_bookings_passenger ON public.trip_bookings(passenger_id);
CREATE INDEX IF NOT EXISTS idx_legacy_trip_bookings_status ON public.trip_bookings(status);
CREATE INDEX IF NOT EXISTS idx_legacy_pricing_rules_mode ON public.pricing_rules(mode);
CREATE INDEX IF NOT EXISTS idx_legacy_demand_forecasts_corridor_date ON public.demand_forecasts(corridor, forecast_date);
CREATE INDEX IF NOT EXISTS idx_legacy_referrals_referrer ON public.referrals(referrer_id);
CREATE INDEX IF NOT EXISTS idx_legacy_referrals_referee ON public.referrals(referee_id);

-- FUNCTIONS
-- =====================================================

-- Update updated_at timestamp
CREATE OR REPLACE FUNCTION update_updated_at_column()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
-- Calculate distance between two points
CREATE OR REPLACE FUNCTION calculate_distance_km(
  lat1 DECIMAL, lon1 DECIMAL,
  lat2 DECIMAL, lon2 DECIMAL
)
RETURNS DECIMAL AS $$
BEGIN
  RETURN ST_Distance(
    ST_MakePoint(lon1, lat1)::geography,
    ST_MakePoint(lon2, lat2)::geography
  ) / 1000.0;
END;
$$ LANGUAGE plpgsql;
-- Find nearby drivers
CREATE OR REPLACE FUNCTION find_nearby_drivers(
  user_lat DECIMAL,
  user_lon DECIMAL,
  max_distance_km INTEGER DEFAULT 10,
  max_results INTEGER DEFAULT 10
)
RETURNS TABLE(
  driver_id UUID,
  distance_km DECIMAL,
  driver_name TEXT,
  vehicle_type vehicle_type,
  rating DECIMAL
) AS $$
BEGIN
  RETURN QUERY
  SELECT
    dl.driver_id,
    (ST_Distance(
      dl.location,
      ST_MakePoint(user_lon, user_lat)::geography
    ) / 1000.0)::DECIMAL AS distance_km,
    u.full_name,
    dp.vehicle_type,
    dp.average_rating
  FROM driver_locations dl
  JOIN users u ON dl.driver_id = u.id
  JOIN driver_profiles dp ON dl.driver_id = dp.user_id
  WHERE
    dl.status = 'online'
    AND ST_DWithin(
      dl.location,
      ST_MakePoint(user_lon, user_lat)::geography,
      max_distance_km * 1000
    )
  ORDER BY distance_km ASC
  LIMIT max_results;
END;
$$ LANGUAGE plpgsql;
-- Calculate dynamic price
CREATE OR REPLACE FUNCTION calculate_dynamic_price(
  p_mode trip_mode,
  p_distance_km DECIMAL,
  p_duration_min INTEGER,
  p_corridor TEXT,
  p_timestamp TIMESTAMPTZ DEFAULT NOW()
)
RETURNS JSONB AS $$
DECLARE
  v_base_fare DECIMAL := 0.00;
  v_per_km DECIMAL := 0.50;
  v_per_min DECIMAL := 0.10;
  v_surge DECIMAL := 1.0;
  v_total DECIMAL;
BEGIN
  -- Get pricing rule
  SELECT
    COALESCE(pr.base_fare_jod, 0.00),
    COALESCE(pr.per_km_jod, 0.50),
    COALESCE(pr.per_minute_jod, 0.10)
  INTO v_base_fare, v_per_km, v_per_min
  FROM pricing_rules pr
  WHERE
    pr.mode = p_mode
    AND pr.is_active = true
    AND (pr.corridor IS NULL OR pr.corridor = p_corridor)
  ORDER BY pr.priority DESC
  LIMIT 1;
  
  -- Calculate base price
  v_total := v_base_fare + (p_distance_km * v_per_km) + (p_duration_min * v_per_min);
  
  -- Apply surge (simplified - would use real demand data in production)
  v_surge := 1.0; -- TODO: Calculate from demand_forecasts table
  
  RETURN jsonb_build_object(
    'base_price', v_total,
    'surge_multiplier', v_surge,
    'final_price', v_total * v_surge,
    'breakdown', jsonb_build_object(
      'base_fare', v_base_fare,
      'distance_charge', p_distance_km * v_per_km,
      'time_charge', p_duration_min * v_per_min
    )
  );
END;
$$ LANGUAGE plpgsql;
-- =====================================================
-- Updated-at triggers are added only to legacy-only tables. Canonical tables
-- already have their own baseline triggers.
DROP TRIGGER IF EXISTS update_driver_profiles_updated_at ON public.driver_profiles;
CREATE TRIGGER update_driver_profiles_updated_at BEFORE UPDATE ON public.driver_profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DROP TRIGGER IF EXISTS update_trip_bookings_updated_at ON public.trip_bookings;
CREATE TRIGGER update_trip_bookings_updated_at BEFORE UPDATE ON public.trip_bookings
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Enable RLS on canonical and legacy tables. Existing canonical policies from
-- the baseline remain untouched. Legacy-only tables have no client policies and
-- are accessed only through trusted service-role handlers.
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trip_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.driver_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.safety_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pricing_rules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demand_forecasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.corridor_analytics ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referrals ENABLE ROW LEVEL SECURITY;

-- These two legacy compatibility tables are not exposed by the current API.
-- Keep them service-role-only rather than granting broad owner access to
-- historical driver-document and booking records.
DROP POLICY IF EXISTS driver_profiles_service_role_access ON public.driver_profiles;
CREATE POLICY driver_profiles_service_role_access ON public.driver_profiles
  FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS trip_bookings_service_role_access ON public.trip_bookings;
CREATE POLICY trip_bookings_service_role_access ON public.trip_bookings
  FOR ALL TO service_role USING (true) WITH CHECK (true);

-- Seed default pricing rules idempotently.
INSERT INTO public.pricing_rules (name, mode, base_fare_jod, per_km_jod, per_minute_jod, surge_enabled)
SELECT 'Carpooling Default', 'carpooling', 0.00, 0.072, 0.00, false
WHERE NOT EXISTS (SELECT 1 FROM public.pricing_rules WHERE name='Carpooling Default');

INSERT INTO public.pricing_rules (name, mode, base_fare_jod, per_km_jod, per_minute_jod, surge_enabled, max_surge)
SELECT 'On-Demand Default', 'on_demand', 1.50, 0.50, 0.10, true, 3.0
WHERE NOT EXISTS (SELECT 1 FROM public.pricing_rules WHERE name='On-Demand Default');

INSERT INTO public.pricing_rules (name, mode, base_fare_jod, per_km_jod, per_minute_jod, surge_enabled)
SELECT seed.name, seed.mode::public.trip_mode, seed.base_fare_jod, seed.per_km_jod, seed.per_minute_jod, false
FROM (VALUES
  ('Package Small', 'package', 2.00, 0.012, 0.00),
  ('Package Medium', 'package', 3.00, 0.015, 0.00),
  ('Package Large', 'package', 5.00, 0.020, 0.00)
) AS seed(name, mode, base_fare_jod, per_km_jod, per_minute_jod)
WHERE NOT EXISTS (SELECT 1 FROM public.pricing_rules p WHERE p.name=seed.name);
