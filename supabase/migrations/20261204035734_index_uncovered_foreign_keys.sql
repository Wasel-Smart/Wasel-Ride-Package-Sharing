-- Add B-tree indexes for foreign-key columns that were not covered by
-- an existing index. These small tables benefit from faster joins and FK
-- checks on parent-row updates/deletes.

CREATE INDEX IF NOT EXISTS idx_fk_bookings_cancelled_by ON public.bookings (cancelled_by);
CREATE INDEX IF NOT EXISTS idx_fk_business_accounts_owner_id ON public.business_accounts (owner_id);
CREATE INDEX IF NOT EXISTS idx_fk_config_audit_log_approved_by ON public.config_audit_log (approved_by);
CREATE INDEX IF NOT EXISTS idx_fk_conversations_trip_id ON public.conversations (trip_id);
CREATE INDEX IF NOT EXISTS idx_fk_conversations_user2_id ON public.conversations (user2_id);
CREATE INDEX IF NOT EXISTS idx_fk_country_configs_created_by ON public.country_configs (created_by);
CREATE INDEX IF NOT EXISTS idx_fk_country_configs_updated_by ON public.country_configs (updated_by);
CREATE INDEX IF NOT EXISTS idx_fk_disputes_complainant_id ON public.disputes (complainant_id);
CREATE INDEX IF NOT EXISTS idx_fk_disputes_resolved_by ON public.disputes (resolved_by);
CREATE INDEX IF NOT EXISTS idx_fk_disputes_respondent_id ON public.disputes (respondent_id);
CREATE INDEX IF NOT EXISTS idx_fk_disputes_trip_id ON public.disputes (trip_id);
CREATE INDEX IF NOT EXISTS idx_fk_driver_documents_user_id ON public.driver_documents (user_id);
CREATE INDEX IF NOT EXISTS idx_fk_driver_documents_verified_by ON public.driver_documents (verified_by);
CREATE INDEX IF NOT EXISTS idx_fk_driver_locations_trip_id ON public.driver_locations (trip_id);
CREATE INDEX IF NOT EXISTS idx_fk_drivers_vehicle_id ON public.drivers (vehicle_id);
CREATE INDEX IF NOT EXISTS idx_fk_exchange_rates_to_currency_code ON public.exchange_rates (to_currency_code);
CREATE INDEX IF NOT EXISTS idx_fk_loyalty_transactions_trip_id ON public.loyalty_transactions (trip_id);
CREATE INDEX IF NOT EXISTS idx_fk_loyalty_transactions_user_id ON public.loyalty_transactions (user_id);
CREATE INDEX IF NOT EXISTS idx_fk_notifications_booking_id ON public.notifications (booking_id);
CREATE INDEX IF NOT EXISTS idx_fk_notifications_message_id ON public.notifications (message_id);
CREATE INDEX IF NOT EXISTS idx_fk_notifications_trip_id ON public.notifications (trip_id);
CREATE INDEX IF NOT EXISTS idx_fk_payments_booking_id ON public.payments (booking_id);
CREATE INDEX IF NOT EXISTS idx_fk_profile_change_history_changed_by ON public.profile_change_history (changed_by);
CREATE INDEX IF NOT EXISTS idx_fk_promo_code_usage_trip_id ON public.promo_code_usage (trip_id);
CREATE INDEX IF NOT EXISTS idx_fk_ratings_rated_id ON public.ratings (rated_id);
CREATE INDEX IF NOT EXISTS idx_fk_ratings_rater_id ON public.ratings (rater_id);
CREATE INDEX IF NOT EXISTS idx_fk_reported_content_resolved_by ON public.reported_content (resolved_by);
CREATE INDEX IF NOT EXISTS idx_fk_safety_incidents_reporter_id ON public.safety_incidents (reporter_id);
CREATE INDEX IF NOT EXISTS idx_fk_safety_incidents_resolved_by ON public.safety_incidents (resolved_by);
CREATE INDEX IF NOT EXISTS idx_fk_trips_cancelled_by ON public.trips (cancelled_by);
CREATE INDEX IF NOT EXISTS idx_fk_trips_vehicle_id ON public.trips (vehicle_id);
CREATE INDEX IF NOT EXISTS idx_fk_typing_indicators_user_id ON public.typing_indicators (user_id);
CREATE INDEX IF NOT EXISTS idx_fk_vehicles_user_id ON public.vehicles (user_id);
CREATE INDEX IF NOT EXISTS idx_fk_wallet_transactions_related_subscription_id ON public.wallet_transactions (related_subscription_id);
CREATE INDEX IF NOT EXISTS idx_fk_wallet_transactions_related_trip_id ON public.wallet_transactions (related_trip_id);
