import { requestEdgeJson, runBackendWorkflow } from './backendWorkflow';
import {
  getDirectTripBookings,
  getDirectUserBookings,
} from './directSupabase';

export interface BookingRecord {
  booking_id: string;
  trip_id: string;
  status: string;
  seats_requested?: number;
  pickup?: string;
  dropoff?: string;
  [key: string]: unknown;
}

export interface BookingListResponse {
  bookings?: BookingRecord[];
  data?: BookingRecord[];
  [key: string]: unknown;
}

export function normalizeBookingRecord(value: unknown): BookingRecord {
  const record =
    value && typeof value === 'object' && 'booking' in value
      ? (value as { booking?: unknown }).booking
      : value;
  const raw = (record && typeof record === 'object' ? record : {}) as Record<string, unknown>;
  const bookingId = String(raw.booking_id ?? raw.id ?? '');
  const tripId = String(raw.trip_id ?? '');

  return {
    ...raw,
    booking_id: bookingId,
    trip_id: tripId,
    status: String(raw.status ?? raw.booking_status ?? 'pending'),
  };
}

export function normalizeBookingList(bookings: unknown): BookingListResponse {
  const list = Array.isArray(bookings) ? bookings : [];
  return {
    bookings: list.map(normalizeBookingRecord),
  };
}

export const bookingsAPI = {
  async createBooking(input: {
    tripId: string;
    seatsRequested: number;
    pickup?: string;
    dropoff?: string;
    metadata?: Record<string, unknown>;
  }): Promise<BookingRecord> {
    // Validate seat count before proceeding
    if (input.seatsRequested < 1) {
      throw new Error('seatsRequested must be at least 1');
    }
    return runBackendWorkflow({
      operation: 'Booking creation',
      authMode: 'required',
      fallbackPolicy: 'never',
      edge: context =>
        requestEdgeJson<BookingRecord>({
          path: '/bookings',
          method: 'POST',
          authMode: 'required',
          context,
          body: {
            trip_id: input.tripId,
            seats_requested: input.seatsRequested,
            pickup_stop: input.pickup,
            dropoff_stop: input.dropoff,
            ...input.metadata,
          },
          operation: 'Failed to create booking',
        }),
    });
  },

  async getUserBookings(): Promise<BookingListResponse> {
    return runBackendWorkflow({
      operation: 'User booking loading',
      authMode: 'required',
      fallback: async ({ userId }) =>
        normalizeBookingList(await getDirectUserBookings(userId ?? '')),
      edge: context =>
        requestEdgeJson<BookingListResponse>({
          path: `/bookings/user/${context.userId}`,
          authMode: 'required',
          context,
          operation: 'Failed to fetch bookings',
        }),
    });
  },

  async getTripBookings(tripId: string): Promise<BookingListResponse> {
    return runBackendWorkflow({
      operation: 'Trip booking loading',
      authMode: 'required',
      fallback: async () => normalizeBookingList(await getDirectTripBookings(tripId)),
      edge: context =>
        requestEdgeJson<BookingListResponse>({
          path: `/trips/${tripId}/bookings`,
          authMode: 'required',
          context,
          operation: 'Failed to fetch trip bookings',
        }),
    });
  },

  async updateBookingStatus(
    bookingId: string,
    status: 'accepted' | 'rejected' | 'cancelled' | 'confirmed' | 'completed',
  ): Promise<BookingRecord> {
    return runBackendWorkflow({
      operation: 'Booking update',
      authMode: 'required',
      fallbackPolicy: 'never',
      edge: context =>
        requestEdgeJson<BookingRecord>({
          path: `/bookings/${bookingId}`,
          method: 'PUT',
          authMode: 'required',
          context,
          body: { status },
          operation: 'Failed to update booking',
        }),
    });
  },

  /**
   * Canonical money path for ride bookings: debits the passenger wallet
   * server-side, marks the booking paid, and flips pending_payment →
   * confirmed. Drives the same RPC (app_settle_booking_payment) the
   * booking-service exposes, so the driver payout chain has a paid booking
   * to complete against.
   */
  async settlePayment(
    bookingId: string,
    options: { paymentMethod?: 'wallet_balance' | 'card_payment' | 'local_gateway'; debitWallet?: boolean; paymentReference?: string } = {},
  ): Promise<{
    booking_id: string;
    payment_status: string;
    amount?: number;
    wallet_debit_transaction_id?: string | null;
    already_settled?: boolean;
  }> {
    const { paymentMethod = 'wallet_balance', debitWallet = true, paymentReference } = options;
    return runBackendWorkflow({
      operation: 'Booking payment settlement',
      authMode: 'required',
      fallbackPolicy: 'never',
      edge: context =>
        requestEdgeJson({
          path: `/bookings/${bookingId}/settle-payment`,
          method: 'POST',
          authMode: 'required',
          context,
          body: {
            payment_method: paymentMethod,
            debit_wallet: debitWallet,
            ...(paymentReference ? { payment_reference: paymentReference } : {}),
          },
          operation: 'Failed to settle booking payment',
        }),
    });
  },
};

// ── Return-trip helpers ───────────────────────────────────────────────────────

/**
 * Creates a return booking for an existing outbound booking.
 * Swaps from/to and uses a new departure date supplied by the caller.
 */
export async function createReturnBooking(input: {
  outboundBookingId: string;
  tripId: string;
  from: string;
  to: string;
  returnDate: string;
  seatsRequested: number;
}): Promise<BookingRecord> {
  return bookingsAPI.createBooking({
    tripId: input.tripId,
    seatsRequested: input.seatsRequested,
    pickup: input.to,    // return direction: original destination is new pickup
    dropoff: input.from, // original origin is new dropoff
    metadata: {
      is_return: true,
      outbound_booking_id: input.outboundBookingId,
      departure_date: input.returnDate,
    },
  });
}