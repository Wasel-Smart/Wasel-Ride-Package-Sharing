/** @vitest-environment node */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const readMigration = (name: string) =>
  fs.readFileSync(path.resolve(__dirname, `../../supabase/migrations/${name}`), 'utf8');

const legacyMigration = readMigration('20261017000000_rls_price_and_view_hardening.sql');
const bookingMigration = readMigration('20261201130000_secure_booking_creation_and_access.sql');
const viewMigration = readMigration('20261102000000_schema_hygiene_completeness.sql');
const tripSchemaMigration = readMigration('20261101000000_trips_column_normalization.sql');
const bookingHandler = fs.readFileSync(
  path.resolve(__dirname, '../../supabase/functions/booking-service/index.ts'),
  'utf8',
);

describe('canonical booking and RLS hardening', () => {
  it('does not replay the quarantined legacy pricing/view migration', () => {
    expect(legacyMigration).toContain('explicitly quarantined');
    expect(legacyMigration).not.toMatch(/CREATE\s+TRIGGER/i);
    expect(legacyMigration).not.toMatch(/CREATE\s+OR\s+REPLACE\s+VIEW/i);
  });

  it('derives booking price and commission from the locked trip, not client input', () => {
    expect(bookingMigration).toContain('FOR UPDATE');
    expect(bookingMigration).toContain('v_amount := ROUND(v_trip.price_per_seat * p_seats_requested, 2)');
    expect(bookingMigration).toContain('v_platform_fee := ROUND(v_amount * v_rate_pct / 100.0, 3)');
    expect(bookingMigration).toContain("'pending_driver'::booking_status_v2");
    expect(bookingMigration).not.toContain('p_total_price *');
    expect(bookingMigration).not.toContain('p_booking_status::booking_status_v2');
  });

  it('revalidates passenger identity, driver approval, and active vehicle at booking time', () => {
    expect(bookingMigration).toContain('u.phone_verified_at IS NOT NULL');
    expect(bookingMigration).toContain('au.email_confirmed_at IS NOT NULL');
    expect(bookingMigration).toContain("d.verification_level = 'level_3'");
    expect(bookingMigration).toContain("v.registration_status = 'active'");
    expect(bookingMigration).toContain('drivers cannot book their own trips');
  });

  it('keeps the booking RPC service-role-only and removes direct client writes', () => {
    expect(bookingMigration).toContain('REVOKE ALL ON FUNCTION public.app_create_ride_booking');
    expect(bookingMigration).toContain('TO service_role');
    expect(bookingMigration).toContain('REVOKE ALL ON TABLE public.bookings FROM PUBLIC, anon, authenticated');
    expect(bookingMigration).toContain('GRANT SELECT ON TABLE public.bookings TO authenticated');
    expect(bookingMigration).toContain("cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL')");
  });

  it('ignores client-supplied booking status and price in the Edge handler', () => {
    expect(bookingHandler).toContain("const status = 'pending_driver'");
    expect(bookingHandler).toContain('const totalPrice = 0');
    expect(bookingHandler).not.toContain('body.status ?? body.booking_status');
    expect(bookingHandler).not.toContain('toNumber(body.total_price');
  });

  it('restricts legacy shared KV storage to service_role', () => {
    expect(bookingMigration).toContain("to_regclass('public.kv_store_0b1f4071')");
    expect(bookingMigration).toContain('ALTER TABLE public.kv_store_0b1f4071 ENABLE ROW LEVEL SECURITY');
    expect(bookingMigration).toContain('REVOKE ALL ON TABLE public.kv_store_0b1f4071 FROM PUBLIC, anon, authenticated');
    expect(bookingMigration).toContain('GRANT ALL ON TABLE public.kv_store_0b1f4071 TO service_role');
  });

  it('retires legacy trip geography triggers and stale search cache safely', () => {
    expect(tripSchemaMigration).toContain('DROP TRIGGER IF EXISTS trg_sync_trip_geography');
    expect(tripSchemaMigration).toContain('DROP MATERIALIZED VIEW public.trip_search_cache CASCADE');
    expect(tripSchemaMigration).toContain('INCLUDE (type, title, is_read)');
    expect(tripSchemaMigration).not.toMatch(/CREATE\s+TRIGGER\s+trg_sync_trip_geography/i);
    expect(tripSchemaMigration).not.toContain('public.trip_search_cache TO authenticated');
  });

  it('removes legacy cross-user views rather than recreating incompatible columns', () => {
    expect(viewMigration).toContain('DROP VIEW public.v_user_bookings CASCADE');
    expect(viewMigration).toContain('DROP MATERIALIZED VIEW public.v_user_stats CASCADE');
    expect(viewMigration).not.toMatch(/CREATE\s+OR\s+REPLACE\s+VIEW\s+public\.v_user_bookings/i);
  });
});
