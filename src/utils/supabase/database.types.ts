/**
 * Canonical Supabase database types for the current Wasel app.
 *
 * This file intentionally merges:
 * - the latest production operating model migration family
 * - legacy compatibility tables still referenced by the web app
 *
 * The goal is to keep createClient<Database>() aligned with both the real
 * production schema direction and the tables the app currently queries.
 */

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type RowSet<Row, Insert = Record<string, unknown>, Update = Record<string, unknown>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: Array<{
    foreignKeyName: string;
    columns: string[];
    isOneToOne?: boolean;
    referencedRelation: string;
    referencedColumns: string[];
  }>;
};

export interface Database {
  public: {
    Tables: {
      bus_routes: RowSet<{
        route_id: string;
        from_city: string;
        to_city: string;
        price: number;
        seats: number;
        company: string;
        departs: string;
        arrives: string;
        payload: Record<string, unknown>;
        is_active: boolean;
        created_at: string;
        updated_at: string;
      }>;
      bookings: RowSet<{
        id: string;
        booking_id: string;
        trip_id: string;
        passenger_id: string;
        seats_requested: number | null;
        seats_booked: number | null;
        seat_number: number | null;
        pickup_location: string | null;
        pickup_name: string | null;
        dropoff_location: string | null;
        dropoff_name: string | null;
        price_per_seat: number | null;
        total_price: number | null;
        amount: number | null;
        payment_transaction_id: string | null;
        payment_intent_id: string | null;
        payment_status: string | null;
        status: string | null;
        booking_status: string | null;
        confirmed_by_driver: boolean | null;
        driver_rating: number | null;
        passenger_rating: number | null;
        driver_review: string | null;
        passenger_review: string | null;
        created_at: string;
        updated_at: string | null;
      }>;

      communication_deliveries: RowSet<{
        delivery_id: string;
        user_id: string;
        notification_id: string | null;
        channel: 'email' | 'sms' | 'whatsapp' | 'push' | 'in_app' | string;
        delivery_status:
          'queued' | 'processing' | 'sent' | 'delivered' | 'failed' | 'cancelled' | string;
        destination: string | null;
        subject: string | null;
        payload: Json | null;
        provider_name: string | null;
        external_reference: string | null;
        idempotency_key: string | null;
        provider_response: Json | null;
        error_message: string | null;
        attempts_count: number | null;
        last_attempt_at: string | null;
        next_attempt_at: string | null;
        locked_at: string | null;
        processed_by: string | null;
        queued_at: string | null;
        sent_at: string | null;
        delivered_at: string | null;
        failed_at: string | null;
        created_at: string;
        updated_at: string;
      }>;

      communication_preferences: RowSet<{
        user_id: string;
        in_app_enabled: boolean | null;
        push_enabled: boolean | null;
        email_enabled: boolean | null;
        sms_enabled: boolean | null;
        whatsapp_enabled: boolean | null;
        trip_updates_enabled: boolean | null;
        booking_requests_enabled: boolean | null;
        messages_enabled: boolean | null;
        promotions_enabled: boolean | null;
        prayer_reminders_enabled: boolean | null;
        critical_alerts_enabled: boolean | null;
        preferred_language: 'en' | 'ar' | null;
        created_at: string;
        updated_at: string;
      }>;

      drivers: RowSet<{
        driver_id: string;
        user_id: string;
        license_number: string;
        vehicle_id: string | null;
        driver_status:
          | 'draft'
          | 'pending_approval'
          | 'approved'
          | 'rejected'
          | 'suspended'
          | 'offline'
          | 'online'
          | 'busy';
        verification_level: 'level_0' | 'level_1' | 'level_2' | 'level_3';
        background_check_status: 'unverified' | 'pending' | 'verified' | 'rejected' | 'expired';
        created_at: string;
        updated_at: string;
      }>;

      notifications: RowSet<{
        id: string;
        user_id: string;
        type: string;
        title: string;
        title_ar: string | null;
        message: string;
        message_ar: string | null;
        read: boolean | null;
        is_read: boolean | null;
        read_at: string | null;
        metadata: Json | null;
        created_at: string;
      }>;

      otp_sessions: RowSet<{
        otp_session_id: string;
        user_id: string;
        phone_number: string;
        purpose: string;
        otp_hash: string;
        attempts: number;
        max_attempts: number;
        expires_at: string;
        consumed_at: string | null;
        created_at: string;
      }>;

      package_events: RowSet<{
        package_event_id: string;
        package_id: string;
        event_type: string;
        event_status: string;
        notes: string | null;
        created_by: string | null;
        created_at: string;
      }>;

      packages: RowSet<{
        id: string;
        package_id: string | null;
        tracking_number: string;
        qr_code: string;
        sender_id: string;
        receiver_id: string | null;
        receiver_name: string;
        receiver_phone: string;
        origin_name: string;
        origin_location: string;
        destination_name: string;
        destination_location: string;
        size: 'small' | 'medium' | 'large' | 'extra_large';
        weight_kg: number | null;
        description: string | null;
        declared_value: number | null;
        fragile: boolean | null;
        fee_amount: number | null;
        delivery_fee: number | null;
        insurance_fee: number | null;
        trip_id: string | null;
        carrier_id: string | null;
        payment_transaction_id: string | null;
        package_status:
          'created' | 'assigned' | 'in_transit' | 'delivered' | 'cancelled' | 'disputed' | null;
        status: string | null;
        delivered_at: string | null;
        picked_up_at: string | null;
        pickup_verified: boolean | null;
        dropoff_verified: boolean | null;
        pickup_signature: string | null;
        dropoff_signature: string | null;
        is_return: boolean | null;
        ecommerce_order_id: string | null;
        return_reason: string | null;
        created_at: string;
        updated_at: string;
      }>;

      payment_methods: RowSet<{
        payment_method_id: string;
        user_id: string;
        provider: string;
        method_type:
          'wallet_balance' | 'card_payment' | 'local_gateway' | 'government_api' | string;
        token_reference: string;
        is_default: boolean;
        status: string;
        created_at: string;
        updated_at: string;
      }>;

      profiles: RowSet<{
        id: string;
        email: string | null;
        full_name: string | null;
        phone: string | null;
        phone_number: string | null;
        role: 'rider' | 'driver' | 'both' | 'passenger' | 'admin' | 'support' | null;
        wallet_balance: number | null;
        balance: number | null;
        rating: number | null;
        rating_as_driver: number | null;
        trip_count: number | null;
        trips: number | null;
        verified: boolean | null;
        id_verified: boolean | null;
        is_verified: boolean | null;
        phone_verified: boolean | null;
        verification_level: string | null;
        wallet_status: string | null;
        avatar_url: string | null;
        created_at: string | null;
        updated_at: string | null;
      }>;

      transactions: RowSet<{
        transaction_id: string;
        wallet_id: string;
        amount: number;
        transaction_type:
          | 'add_funds'
          | 'withdraw_funds'
          | 'transfer_funds'
          | 'ride_payment'
          | 'package_payment'
          | 'driver_earning'
          | 'refund'
          | 'adjustment'
          | 'hold'
          | 'release'
          | string;
        payment_method:
          'wallet_balance' | 'card_payment' | 'local_gateway' | 'government_api' | string;
        transaction_status:
          'pending' | 'authorized' | 'posted' | 'failed' | 'reversed' | 'refunded' | string;
        direction: 'debit' | 'credit';
        reference_type: string | null;
        reference_id: string | null;
        metadata: Json;
        created_at: string;
        updated_at: string;
      }>;

      trip_presence: RowSet<{
        trip_presence_id: string;
        trip_id: string;
        driver_id: string;
        active_passengers: number;
        active_packages: number;
        last_location: Json;
        last_heartbeat_at: string;
        created_at: string;
        updated_at: string;
      }>;

      trips: RowSet<{
        id: string;
        trip_id: string | null;
        mode: 'carpooling' | 'on_demand' | 'scheduled' | 'package' | 'return' | null;
        status: string | null;
        trip_status: 'draft' | 'open' | 'booked' | 'in_progress' | 'completed' | 'cancelled' | null;
        driver_id: string | null;
        created_by: string | null;
        origin_name: string | null;
        origin_location: string | null;
        destination_name: string | null;
        destination_location: string | null;
        origin_city: string | null;
        destination_city: string | null;
        from_location: string | null;
        to_location: string | null;
        departure_time: string | null;
        departure_date: string | null;
        total_seats: number | null;
        available_seats: number | null;
        price_per_seat: number | null;
        total_price: number | null;
        gender_preference: 'mixed' | 'women_only' | 'men_only' | 'family_only' | null;
        prayer_stop_enabled: boolean | null;
        prayer_stop_location: string | null;
        prayer_stop_duration_min: number | null;
        allow_packages: boolean | null;
        allows_packages: boolean | null;
        package_capacity: number | null;
        package_capacity_kg: number | null;
        package_slots_remaining: number | null;
        corridor_id: string | null;
        cluster_id: string | null;
        vehicle_make: string | null;
        vehicle_model: string | null;
        notes: string | null;
        deleted_at: string | null;
        created_at: string;
        updated_at: string;
      }>;

      users: RowSet<{
        id: string;
        auth_user_id: string | null;
        full_name: string;
        phone_number: string | null;
        email: string | null;
        email_verified_at: string | null;
        national_id: string | null;
        national_id_hash: string | null;
        national_id_last4: string | null;
        profile_status: 'pending' | 'active' | 'suspended' | 'blocked';
        role: 'passenger' | 'driver' | 'both' | 'admin' | 'support' | 'operator' | 'finance' | 'trust';
        verification_level: 'level_0' | 'level_1' | 'level_2' | 'level_3';
        phone_verified_at: string | null;
        avatar_url: string | null;
        two_factor_enabled: boolean | null;
        two_factor_secret: string | null;
        two_factor_backup_codes: string[] | null;
        referral_code: string | null;
        average_rating: number | null;
        total_ratings: number | null;
        created_at: string;
        updated_at: string;
      }>;

      vehicles: RowSet<{
        vehicle_id: string;
        driver_id: string;
        vehicle_type: string;
        plate_number: string;
        capacity: number;
        registration_status: 'pending' | 'active' | 'expired' | 'rejected' | 'suspended';
        created_at: string;
        updated_at: string;
      }>;

      verification_records: RowSet<{
        verification_id: string;
        user_id: string;
        document_status: 'unverified' | 'pending' | 'verified' | 'rejected' | 'expired';
        verification_level: 'level_0' | 'level_1' | 'level_2' | 'level_3';
        verification_timestamp: string;
        provider_reference: string | null;
        document_reference: string | null;
        reviewer_admin_id: string | null;
        failure_reason: string | null;
        created_at: string;
        updated_at: string;
      }>;

      wallets: RowSet<{
        wallet_id: string;
        user_id: string;
        balance: number;
        pending_balance: number;
        wallet_status: 'active' | 'limited' | 'frozen' | 'closed';
        currency_code: string;
        auto_top_up_enabled: boolean | null;
        auto_top_up_amount: number | null;
        auto_top_up_threshold: number | null;
        pin_hash: string | null;
        created_at: string;
        updated_at: string;
      }>;

      referrals: RowSet<{
        id: string;
        referrer_id: string;
        referee_id: string;
        referral_code: string;
        credits_awarded: number;
        referrer_reward_jod: number | null;
        referee_reward_jod: number | null;
        referee_completed_first_trip: boolean;
        referrer_rewarded: boolean;
        redeemed_at: string;
        completed_at: string | null;
        rewarded_at: string | null;
        created_at: string;
      }>;

      corridor_metrics: RowSet<{
        route_id: string;
        stage: 'narrow' | 'prove' | 'expand';
        weekly_rides: number;
        weekly_ride_goal: number;
        repeat_ride_rate: number;
        repeat_ride_goal: number;
        supply_reliability: number;
        savings_percent: number;
        updated_at: string;
      }>;

      movement_membership: RowSet<{
        user_id: string;
        plus_active: boolean;
        plus_activated_at: string | null;
        plus_cancelled_at: string | null;
        commuter_pass_route_id: string | null;
        movement_credits: number;
        streak_days: number;
        daily_route_id: string | null;
        loyalty_tier: 'starter' | 'dense' | 'network' | 'infrastructure';
        last_activity_date: string | null;
        created_at: string;
        updated_at: string;
      }>;

      growth_events: RowSet<{
        id?: string;
        user_id?: string | null;
        event_name?: string | null;
        funnel_stage?: string | null;
        service_type?: string | null;
        route_from?: string | null;
        route_to?: string | null;
        monetary_value_jod?: number | string | null;
        metadata?: Json | null;
        created_at?: string | null;
      }>;

      demand_alerts: RowSet<{
        id?: string;
        user_id?: string | null;
        origin_city?: string | null;
        destination_city?: string | null;
        service_type?: string | null;
        requested_date?: string | null;
        seats_or_slots?: number | string | null;
        status?: string | null;
        created_at?: string | null;
      }>;

      support_tickets: RowSet<{
        id?: string;
        user_id?: string;
        topic?: string | null;
        subject?: string | null;
        detail?: string | null;
        related_id?: string | null;
        route_label?: string | null;
        status?: string | null;
        priority?: string | null;
        channel?: string | null;
        resolution_summary?: string | null;
        created_at?: string | null;
        updated_at?: string | null;
      }>;

      support_ticket_events: RowSet<{
        id?: string;
        ticket_id?: string;
        status?: string | null;
        note?: string | null;
        created_at?: string | null;
      }>;

      user_settings: RowSet<{
        user_id?: string;
        locale?: string | null;
        currency?: string | null;
        theme?: string | null;
        profile_visible?: boolean | null;
        photo_hidden?: boolean | null;
        location_sharing_enabled?: boolean | null;
        analytics_enabled?: boolean | null;
        created_at?: string | null;
        updated_at?: string | null;
      }>;

      profile_change_history: RowSet<{
        id?: string;
        user_id?: string;
        field_name?: string | null;
        old_value?: string | null;
        new_value?: string | null;
        changed_at?: string | null;
        changed_by?: string | null;
        ip_address?: string | null;
        user_agent?: string | null;
      }>;

      wallet_transactions: RowSet<{
        id: string;
        user_id: string;
        amount: number;
        transaction_type: string | null;
        status: string | null;
        reference_id: string | null;
        deleted_at: string | null;
        created_at: string;
        updated_at: string | null;
      }>;

      ride_bookings: RowSet<{
        id: string;
        passenger_id: string;
        trip_id: string | null;
        status: string | null;
        deleted_at: string | null;
        created_at: string;
        updated_at: string | null;
      }>;

      user_consents: RowSet<{
        id: string;
        user_id: string;
        consent_type: string;
        granted: boolean;
        ip_address: string | null;
        user_agent: string | null;
        created_at: string;
      }>;

      data_export_requests: RowSet<{
        id: string;
        user_id: string;
        status: string;
        download_url: string | null;
        requested_at: string;
        completed_at: string | null;
        expires_at: string | null;
      }>;

      data_deletion_requests: RowSet<{
        id: string;
        user_id: string;
        status: string;
        reason: string | null;
        requested_at: string;
        scheduled_for: string;
        completed_at: string | null;
      }>;

      scheduled_pickups: RowSet<{
        id: string;
        user_id: string;
        item_type: 'ride' | 'package_delivery' | 'package_return';
        status: 'scheduled' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled' | 'missed';
        pickup_location: string;
        pickup_lat: number;
        pickup_lng: number;
        dropoff_location?: string | null;
        dropoff_lat?: number | null;
        dropoff_lng?: number | null;
        pickup_location_geom?: unknown | null;
        dropoff_location_geom?: unknown | null;
        scheduled_at: string;
        recurring_pattern?: string | null;
        recurring_until?: string | null;
        trip_id?: string | null;
        booking_id?: string | null;
        package_id?: string | null;
        notes?: string | null;
        contact_name?: string | null;
        contact_phone?: string | null;
        estimated_price?: number | null;
        reminder_24h_sent?: boolean;
        reminder_1h_sent?: boolean;
        created_at: string;
        updated_at?: string | null;
        cancelled_at?: string | null;
        cancellation_reason?: string | null;
      }>;

      messages: RowSet<{
        id: string;
        trip_id: string;
        sender_id: string;
        content: string;
        type: 'text' | 'location' | 'system';
        metadata: Json | null;
        read_by: string[] | null;
        created_at: string;
      }>;

      ratings: RowSet<{
        id: string;
        booking_id: string;
        trip_id: string;
        rider_id: string;
        driver_id: string;
        rating: number;
        review: string | null;
        tags: string[] | null;
        created_at: string;
      }>;

      event_outbox: RowSet<{
        id: string;
        topic: string;
        payload: Json | null;
        producer: string | null;
        trace_id: string | null;
        status: string | null;
        error: string | null;
        processed_at: string | null;
        created_at: string;
      }>;

      dead_letter_messages: RowSet<{
        id: string;
        original_topic: string | null;
        original_id: string | null;
        payload: Json | null;
        error: string | null;
        error_stack: string | null;
        retry_count: number | null;
        trace_id: string | null;
        worker: string | null;
        created_at: string;
      }>;

      ops_aggregates: RowSet<{
        id: string;
        metric_date: string | null;
        metric_name: string | null;
        dimension: string | null;
        value: number | null;
        sample_count: number | null;
        updated_at: string | null;
      }>;
    };

    Views: {
      [_ in never]: never;
    };

    Functions: {
      auth_owns_canonical_user: {
        Args: { p_user_id: string };
        Returns: boolean;
      };

      redeem_referral_code: {
        Args: {
          p_user_id: string;
          p_referral_code: string;
        };
        Returns: number;
      };

      app_enable_driver_mode: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      app_ensure_canonical_user: {
        Args: { p_full_name?: string | null };
        Returns: Json;
      };

      match_alert_atomic: {
        Args: {
          p_alert_id: string;
          p_origin_lat: number;
          p_origin_lng: number;
          p_destination_lat: number;
          p_destination_lng: number;
          p_requested_date: string;
          p_seats_needed: number;
        };
        Returns: {
          matched: boolean;
          reason?: 'lock_not_acquired' | 'already_processed' | 'no_trip_found';
          trip_id?: string;
        };
      };

      check_rate_limit: {
        Args: {
          p_user_id: string;
          p_operation: string;
          p_max_attempts: number;
          p_window_minutes: number;
        };
        Returns: boolean;
      };

      app_add_wallet_funds: {
        Args: {
          p_user_id: string;
          p_amount: number;
          p_payment_method: string;
          p_external_reference?: string | null;
        };
        Returns: string;
      };

      app_withdraw_wallet_funds: {
        Args: {
          p_user_id: string;
          p_amount: number;
          p_bank_account: string;
          p_method: string;
        };
        Returns: string;
      };

      app_pay_with_wallet: {
        Args: {
          p_user_id: string;
          p_amount: number;
          p_transaction_type: string;
          p_payment_method: string;
          p_reference_type: string;
          p_reference_id?: string | null;
          p_metadata?: Record<string, unknown> | null;
        };
        Returns: string;
      };

      app_transfer_wallet_funds: {
        Args: {
          p_from_user_id: string;
          p_to_user_id: string;
          p_amount: number;
          p_payment_method?: string;
        };
        Returns: {
          debit_transaction_id: string;
          credit_transaction_id: string;
        }[];
      };

      request_data_export: {
        Args: {
          p_user_id: string;
        };
        Returns: void;
      };

      request_account_deletion: {
        Args: {
          p_user_id: string;
        };
        Returns: void;
      };
    };

    Enums: {
      booking_status_v2:
        'pending_payment' | 'confirmed' | 'checked_in' | 'completed' | 'cancelled' | 'refunded';
      driver_status_v2:
        | 'draft'
        | 'pending_approval'
        | 'approved'
        | 'rejected'
        | 'suspended'
        | 'offline'
        | 'online'
        | 'busy';
      otp_purpose_v2:
        'login' | 'wallet_transfer' | 'wallet_withdrawal' | 'driver_action' | 'admin_action';
      package_status_v2:
        'created' | 'assigned' | 'in_transit' | 'delivered' | 'cancelled' | 'disputed';
      payment_method_v2: 'wallet_balance' | 'card_payment' | 'local_gateway' | 'government_api';
      profile_status_v2: 'pending' | 'active' | 'suspended' | 'blocked';
      transaction_status_v2:
        'pending' | 'authorized' | 'posted' | 'failed' | 'reversed' | 'refunded';
      transaction_type_v2:
        | 'add_funds'
        | 'withdraw_funds'
        | 'transfer_funds'
        | 'ride_payment'
        | 'package_payment'
        | 'driver_earning'
        | 'refund'
        | 'adjustment'
        | 'hold'
        | 'release';
      trip_status_v2: 'draft' | 'open' | 'booked' | 'in_progress' | 'completed' | 'cancelled';
      user_role_v2: 'passenger' | 'driver' | 'both' | 'admin' | 'support' | 'operator' | 'finance' | 'trust';
      verification_level_v2: 'level_0' | 'level_1' | 'level_2' | 'level_3';
      verification_status_v2: 'unverified' | 'pending' | 'verified' | 'rejected' | 'expired';
      wallet_status_v2: 'active' | 'limited' | 'frozen' | 'closed';
    };
  };
}
