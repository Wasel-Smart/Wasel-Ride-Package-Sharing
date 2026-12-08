// Pure booking rules for booking-service. No Deno globals, no I/O, so the same
// file is unit-tested by Vitest (tests/unit/booking-policy.test.ts) and bundled
// by the edge function without widening the module graph.

export const TERMINAL_BOOKING_STATUSES = ['completed', 'cancelled', 'rejected', 'refunded'] as const;

export function isTerminalBookingStatus(status: string | null | undefined): boolean {
  const value = String(status ?? '').trim().toLowerCase();
  return (TERMINAL_BOOKING_STATUSES as readonly string[]).includes(value);
}

/** Methods a passenger may settle themselves. Everything else needs a verified provider webhook. */
export const PASSENGER_SETTLEABLE_METHODS = ['wallet_balance'] as const;

export type SettlementDecision =
  | { ok: true; debitWallet: true; paymentMethod: 'wallet_balance' }
  | { ok: false; status: number; error: string };

/**
 * Decides whether a passenger-initiated settle-payment call may proceed.
 *
 * A passenger may only pay from their own wallet, and the wallet is ALWAYS
 * debited server-side. External methods (card, local gateway, government API)
 * and any client-supplied payment reference are never trusted: those bookings
 * are settled by the signature-verified Stripe / CliQ webhook, not by the
 * client claiming that money moved.
 */
export function decidePassengerSettlement(input: {
  paymentMethod: string;
  bookingStatus: string;
  paymentStatus: string;
}): SettlementDecision {
  if (!(PASSENGER_SETTLEABLE_METHODS as readonly string[]).includes(input.paymentMethod)) {
    return {
      ok: false,
      status: 403,
      error: 'This payment method is confirmed by the payment provider, not by the app.',
    };
  }
  if (isTerminalBookingStatus(input.bookingStatus)) {
    return { ok: false, status: 409, error: 'This booking can no longer be paid.' };
  }
  if (String(input.paymentStatus).toLowerCase() === 'refunded') {
    return { ok: false, status: 409, error: 'This booking was refunded.' };
  }
  return { ok: true, debitWallet: true, paymentMethod: 'wallet_balance' };
}

export type BookingTransition =
  | { ok: true; next: string }
  | { ok: false; status: number; error: string };

/**
 * Booking status state machine for PUT /bookings/:id.
 *
 *  - Terminal bookings never change again.
 *  - Passengers may only cancel.
 *  - 'refunded' is never a manual status: refunds happen only through
 *    cancellation, so a driver cannot push money back to a passenger.
 *  - A driver may confirm only when money has moved (paid) or the booking is a
 *    cash booking, so payment cannot be skipped.
 *  - completed requires a confirmed or checked-in booking.
 */
export function decideBookingTransition(input: {
  requestedStatus: string;
  currentStatus: string;
  paymentStatus: string;
  paymentMethod: string | null | undefined;
  isPassenger: boolean;
  isDriverOrStaff: boolean;
}): BookingTransition {
  const requested = String(input.requestedStatus ?? '').trim().toLowerCase();
  const next = requested === 'accepted' ? 'confirmed' : requested === 'rejected' ? 'cancelled' : requested;
  const current = String(input.currentStatus ?? '').trim().toLowerCase();
  const payment = String(input.paymentStatus ?? '').trim().toLowerCase();
  const method = String(input.paymentMethod ?? '').trim().toLowerCase();

  if (!next || next === 'refunded') {
    return { ok: false, status: 400, error: 'Refunds happen only through cancellation.' };
  }
  if (isTerminalBookingStatus(current)) {
    return { ok: false, status: 409, error: 'This booking is already in a terminal state.' };
  }
  if (next === 'cancelled') {
    return input.isPassenger || input.isDriverOrStaff
      ? { ok: true, next }
      : { ok: false, status: 403, error: 'Not authorized to update this booking.' };
  }
  if (!input.isDriverOrStaff) {
    return { ok: false, status: 403, error: 'Passengers may only cancel their own bookings.' };
  }
  if (next === 'confirmed') {
    if (current !== 'pending_payment' && current !== 'pending_driver') {
      return { ok: false, status: 409, error: 'Only pending bookings can be confirmed.' };
    }
    const moneyMoved = ['paid', 'settled', 'captured'].includes(payment);
    if (current === 'pending_payment' && !moneyMoved && method !== 'cash') {
      return { ok: false, status: 409, error: 'Payment must be settled before this booking is confirmed.' };
    }
    return { ok: true, next };
  }
  if (next === 'checked_in') {
    return current === 'confirmed'
      ? { ok: true, next }
      : { ok: false, status: 409, error: 'Only confirmed bookings can be checked in.' };
  }
  if (next === 'completed') {
    return current === 'confirmed' || current === 'checked_in'
      ? { ok: true, next }
      : { ok: false, status: 409, error: 'Only confirmed bookings can be completed.' };
  }
  return { ok: false, status: 400, error: 'Unsupported booking status.' };
}

/** Whether a completed booking is paid cash (collected by the driver) and needs the cash completion path. */
export function isCashBooking(booking: { payment_method?: unknown; payment_status?: unknown }): boolean {
  return String(booking.payment_method ?? '').trim().toLowerCase() === 'cash';
}

/**
 * Parses /<prefix>/<id>[/<action>]. Unlike the previous version, a missing
 * action is null (decodeURIComponent(undefined) used to yield the string "undefined").
 */
export function parseEntityRoute(
  path: string,
  prefix: string,
): { id: string; action: string | null } | null {
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = new RegExp(`^/${escapedPrefix}/([^/]+)(?:/([^/]+))?$`).exec(path);
  if (!match || !match[1]) { return null; }
  try {
    return {
      id: decodeURIComponent(match[1]),
      action: match[2] === undefined ? null : decodeURIComponent(match[2]),
    };
  } catch {
    return null;
  }
}

/** Roles that may read every booking on a trip besides the trip's own driver. */
export const STAFF_ROLES = ['admin', 'super_admin', 'operations', 'support'] as const;

export function isStaffRole(role: unknown): boolean {
  return (STAFF_ROLES as readonly string[]).includes(String(role ?? '').trim().toLowerCase());
}
