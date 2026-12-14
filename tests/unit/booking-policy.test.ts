import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  decideBookingTransition,
  decidePassengerSettlement,
  isCashBooking,
  isStaffRole,
  isTerminalBookingStatus,
  parseEntityRoute,
} from '../../supabase/functions/booking-service/policy';

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

describe('passenger settlement (payment bypass)', () => {
  const open = { bookingStatus: 'pending_payment', paymentStatus: 'unpaid' };

  it('allows wallet payment and always forces a server-side wallet debit', () => {
    const result = decidePassengerSettlement({ paymentMethod: 'wallet_balance', ...open });
    expect(result).toEqual({ ok: true, debitWallet: true, paymentMethod: 'wallet_balance' });
  });

  it.each(['card_payment', 'local_gateway', 'government_api', 'anything_else'])(
    'rejects %s from a passenger (settled only by verified provider webhooks)',
    method => {
      const result = decidePassengerSettlement({ paymentMethod: method, ...open });
      expect(result.ok).toBe(false);
      if (!result.ok) { expect(result.status).toBe(403); }
    },
  );

  it.each(['completed', 'cancelled', 'refunded', 'rejected'])('refuses to pay a %s booking', status => {
    const result = decidePassengerSettlement({
      paymentMethod: 'wallet_balance', bookingStatus: status, paymentStatus: 'unpaid',
    });
    expect(result.ok).toBe(false);
  });

  it('refuses to pay a refunded booking', () => {
    const result = decidePassengerSettlement({
      paymentMethod: 'wallet_balance', bookingStatus: 'confirmed', paymentStatus: 'refunded',
    });
    expect(result.ok).toBe(false);
  });
});

describe('booking state machine', () => {
  const base = {
    paymentStatus: 'unpaid',
    paymentMethod: 'wallet_balance',
    isPassenger: false,
    isDriverOrStaff: true,
  };

  it('never lets a driver set refunded', () => {
    const result = decideBookingTransition({ ...base, requestedStatus: 'refunded', currentStatus: 'confirmed' });
    expect(result.ok).toBe(false);
  });

  it('blocks a driver from confirming an unpaid pending_payment booking', () => {
    const result = decideBookingTransition({ ...base, requestedStatus: 'confirmed', currentStatus: 'pending_payment' });
    expect(result).toMatchObject({ ok: false, status: 409 });
  });

  it('lets a driver confirm once the booking is paid', () => {
    const result = decideBookingTransition({
      ...base, paymentStatus: 'paid', requestedStatus: 'accepted', currentStatus: 'pending_payment',
    });
    expect(result).toEqual({ ok: true, next: 'confirmed' });
  });

  it('lets a driver confirm a cash booking', () => {
    const result = decideBookingTransition({
      ...base, paymentMethod: 'cash', requestedStatus: 'confirmed', currentStatus: 'pending_payment',
    });
    expect(result.ok).toBe(true);
  });

  it('lets a driver confirm a pending_driver booking (live API flow)', () => {
    const result = decideBookingTransition({ ...base, requestedStatus: 'confirmed', currentStatus: 'pending_driver' });
    expect(result.ok).toBe(true);
  });

  it.each(['completed', 'cancelled', 'refunded', 'rejected'])(
    'a passenger cannot cancel an already %s booking (no double refund)',
    current => {
      const result = decideBookingTransition({
        ...base, isPassenger: true, isDriverOrStaff: false, requestedStatus: 'cancelled', currentStatus: current,
      });
      expect(result).toMatchObject({ ok: false, status: 409 });
    },
  );

  it('lets a passenger cancel but nothing else', () => {
    const cancel = decideBookingTransition({
      ...base, isPassenger: true, isDriverOrStaff: false, requestedStatus: 'cancelled', currentStatus: 'confirmed',
    });
    const confirm = decideBookingTransition({
      ...base, isPassenger: true, isDriverOrStaff: false, requestedStatus: 'confirmed', currentStatus: 'pending_driver',
    });
    expect(cancel.ok).toBe(true);
    expect(confirm).toMatchObject({ ok: false, status: 403 });
  });

  it('only allows completing a confirmed or checked-in booking', () => {
    expect(decideBookingTransition({ ...base, requestedStatus: 'completed', currentStatus: 'confirmed' }).ok).toBe(true);
    expect(decideBookingTransition({ ...base, requestedStatus: 'completed', currentStatus: 'checked_in' }).ok).toBe(true);
    expect(decideBookingTransition({ ...base, requestedStatus: 'completed', currentStatus: 'pending_payment' }).ok).toBe(false);
  });

  it('rejects unknown statuses', () => {
    expect(decideBookingTransition({ ...base, requestedStatus: 'teleported', currentStatus: 'confirmed' }).ok).toBe(false);
  });

  it('knows the terminal statuses', () => {
    expect(isTerminalBookingStatus('Completed')).toBe(true);
    expect(isTerminalBookingStatus('confirmed')).toBe(false);
    expect(isTerminalBookingStatus(undefined)).toBe(false);
  });
});

describe('cash bookings and roles', () => {
  it('recognises cash bookings', () => {
    expect(isCashBooking({ payment_method: 'cash' })).toBe(true);
    expect(isCashBooking({ payment_method: 'wallet_balance' })).toBe(false);
    expect(isCashBooking({})).toBe(false);
  });

  it('limits whole-trip booking access to staff roles', () => {
    expect(isStaffRole('admin')).toBe(true);
    expect(isStaffRole('passenger')).toBe(false);
    expect(isStaffRole(null)).toBe(false);
  });
});

describe('route parsing', () => {
  it('returns a null action (not the string "undefined") when there is none', () => {
    expect(parseEntityRoute('/bookings/abc', 'bookings')).toEqual({ id: 'abc', action: null });
  });

  it('parses id and action', () => {
    expect(parseEntityRoute('/bookings/abc/settle-payment', 'bookings')).toEqual({ id: 'abc', action: 'settle-payment' });
  });

  it('returns null for malformed encodings and non-matching paths', () => {
    expect(parseEntityRoute('/bookings/%E0%A4%A', 'bookings')).toBeNull();
    expect(parseEntityRoute('/other/abc', 'bookings')).toBeNull();
  });
});

describe('policy copies and money migration', () => {
  it('keeps the make-server copy of the rules identical to booking-service', () => {
    const a = read('../../supabase/functions/booking-service/policy.ts');
    const b = read('../../supabase/functions/make-server-0b1f4071/_shared/booking-policy.ts');
    expect(b).toBe(a);
  });

  it('the money migration enforces wallet debit, seat restore and cash completion', () => {
    const sql = read('../../supabase/migrations/20261206130000_booking_money_integrity.sql');
    expect(sql).toContain("v_debit  := p_debit_wallet OR p_payment_method = 'wallet_balance'");
    expect(sql).toContain('a provider payment reference is required');
    expect(sql).toContain('SET available_seats = available_seats + GREATEST');
    expect(sql).toContain("booking_status::text = 'completed'");
    expect(sql).toContain('app_complete_cash_booking');
    expect(sql).toContain('cash_commission_due');
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.app_complete_cash_booking\(uuid, uuid\)\s+FROM PUBLIC, anon, authenticated/);
  });

  it('the live API exposes a settle-payment route that uses the policy', () => {
    const handler = read('../../supabase/functions/make-server-0b1f4071/_handlers/bookings.ts');
    expect(handler).toContain("bookingRoute.action === 'settle-payment'");
    expect(handler).toContain('decidePassengerSettlement');
    expect(handler).toContain('p_payment_reference: null');
  });

  it('booking-service never forwards a client payment reference or debit flag', () => {
    const service = read('../../supabase/functions/booking-service/index.ts');
    expect(service).toContain('p_payment_reference: null');
    expect(service).not.toContain('body.payment_reference');
    expect(service).not.toContain('body.debit_wallet');
  });
});
