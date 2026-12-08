-- ============================================================================
-- PUBLIC API LEAST-PRIVILEGE HARDENING
-- Migration: 20261204080000_public_api_least_privilege_hardening.sql
--
-- Records the application-owned database hardening applied to the live Wasel
-- Supabase project. This migration deliberately does not modify Supabase-owned
-- PostGIS objects; those require a supported owner-level Supabase operation.
--
-- Changes:
--   1. Restrict selected public lookup/discovery tables to read-only anon access.
--   2. Remove anonymous access to configuration, subscription, transaction,
--      regional-preference, and wallet-transaction tables.
--   3. Make user_dashboard_stats an invoker-security, caller-scoped view.
--   4. Revoke API-role access to legacy views that are not approved API surfaces.
--
-- This migration is safe to re-run. It does not grant authenticated write
-- permissions or alter application table RLS policies.
-- ============================================================================

BEGIN;

-- Public lookup and discovery surfaces: anonymous users may read only.
REVOKE ALL PRIVILEGES ON TABLE
  public.countries,
  public.currencies,
  public.exchange_rates,
  public.ratings,
  public.reviews,
  public.trips
FROM PUBLIC, anon;

GRANT SELECT ON TABLE
  public.countries,
  public.currencies,
  public.exchange_rates,
  public.ratings,
  public.reviews,
  public.trips
TO anon, authenticated;

-- These application tables must not be directly exposed to anonymous clients.
REVOKE ALL PRIVILEGES ON TABLE
  public.country_configs,
  public.service_zones,
  public.subscriptions,
  public.transactions,
  public.user_regional_preferences,
  public.wallet_transactions
FROM PUBLIC, anon;

-- Caller-scoped dashboard view. SECURITY INVOKER ensures underlying table
-- privileges and RLS are evaluated as the requesting authenticated user.
CREATE OR REPLACE VIEW public.user_dashboard_stats AS
SELECT
  p.id AS user_id,
  p.total_trips,
  p.wallet_balance,
  p.rating_as_driver,
  p.rating_as_passenger,
  count(DISTINCT t.id) FILTER (WHERE t.status = 'active'::text) AS active_trips,
  count(DISTINCT b.id) FILTER (WHERE b.status = 'pending'::text) AS pending_bookings,
  count(DISTINCT n.id) FILTER (WHERE n.is_read = false) AS unread_notifications
FROM public.profiles p
LEFT JOIN public.trips t ON t.user_id = p.id
LEFT JOIN public.bookings b ON b.passenger_id = p.id OR b.driver_id = p.id
LEFT JOIN public.notifications n ON n.user_id = p.id
WHERE p.id = auth.uid()
GROUP BY p.id;

ALTER VIEW public.user_dashboard_stats SET (security_invoker = true);
REVOKE ALL PRIVILEGES ON TABLE public.user_dashboard_stats FROM PUBLIC, anon;
GRANT SELECT ON TABLE public.user_dashboard_stats TO authenticated;

-- Legacy views are not approved client API surfaces.
REVOKE ALL PRIVILEGES ON TABLE
  public.active_trips_with_driver,
  public.user_statistics,
  public.v_trips_with_driver
FROM PUBLIC, anon, authenticated;

COMMIT;
