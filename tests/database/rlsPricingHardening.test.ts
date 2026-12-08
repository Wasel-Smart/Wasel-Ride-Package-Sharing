/** @vitest-environment node */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const migrations = path.resolve(__dirname, '../../supabase/migrations');
const quarantine = path.resolve(__dirname, '../../supabase/migrations_quarantine');

const bookingRpc = fs.readFileSync(
  path.join(migrations, '20261126040000_wire_commission_into_booking_rpc.sql'),
  'utf8',
);
const bookingMoneyFlows = fs.readFileSync(
  path.join(migrations, '20261204120000_booking_money_flows.sql'),
  'utf8',
);
const bookingMoneyIntegrity = fs.readFileSync(
  path.join(migrations, '20261206130000_booking_money_integrity.sql'),
  'utf8',
);
const schemaHygiene = fs.readFileSync(
  path.join(migrations, '20261102000000_schema_hygiene_completeness.sql'),
  'utf8',
);

describe('canonical booking money and view hardening', () => {
  it('keeps the incompatible legacy pricing migration out of the active chain', () => {
    expect(fs.existsSync(path.join(migrations, '20261017000000_rls_price_and_view_hardening.sql'))).toBe(false);
    expect(fs.existsSync(path.join(quarantine, '20261017000000_rls_price_and_view_hardening.sql'))).toBe(true);
  });

  it('derives the fare from the locked canonical trip row', () => {
    expect(bookingRpc).toContain('WHERE trip_id = p_trip_id');
    expect(bookingRpc).toContain('FOR UPDATE');
    expect(bookingRpc).toContain('v_amount := ROUND(v_trip.price_per_seat * p_seats_requested, 2);');
    expect(bookingRpc).toContain('GRANT EXECUTE ON FUNCTION public.app_create_ride_booking');
    expect(bookingRpc).toContain('TO service_role');
  });

  it('keeps booking creation and settlement RPCs unavailable to client roles', () => {
    expect(bookingMoneyFlows).toContain('FROM PUBLIC, anon, authenticated');
    expect(bookingMoneyFlows).toContain('GRANT EXECUTE ON FUNCTION public.app_create_ride_booking');
    expect(bookingMoneyFlows).toContain('TO service_role');
    expect(bookingMoneyFlows).toContain('GRANT EXECUTE ON FUNCTION public.app_settle_booking_payment');
  });

  it('requires a provider reference before a non-wallet payment can be marked paid', () => {
    expect(bookingMoneyIntegrity).toContain('a provider payment reference is required');
    expect(bookingMoneyIntegrity).toContain('unsupported payment method');
    expect(bookingMoneyIntegrity).toContain('wallet_balance');
  });

  it('recreates per-user views as SECURITY INVOKER and uses canonical user identity', () => {
    expect(schemaHygiene).toContain('WITH (security_invoker = true)');
    expect(schemaHygiene).toContain('WHERE b.passenger_id = public.current_user_id()');
    expect(schemaHygiene).toContain('REVOKE ALL ON public.v_user_bookings FROM PUBLIC, anon');
  });
});
