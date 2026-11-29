import { supabase } from '../utils/supabase/client';
import type { PostedRide } from './journeyLogistics';
import { hydrateRideBookings, type RideBookingRecord } from './rideLifecycle';

interface RideBookingRealtimeOptions {
  userId: string;
  rides?: PostedRide[];
  onBookingsChange?: (bookings: RideBookingRecord[]) => void;
}

export function subscribeToRideBookingRealtime({
  userId,
  rides = [],
  onBookingsChange,
}: RideBookingRealtimeOptions): () => void {
  if (!supabase || !userId) {
    return () => {};
  }

  let active = true;
  let queued = false;
  let refreshing: Promise<void> | null = null;

  const refresh = () => {
    if (!active) {
      return;
    }

    if (refreshing) {
      queued = true;
      return;
    }

    refreshing = hydrateRideBookings(userId, rides)
      .then(bookings => {
        if (active) {
          onBookingsChange?.(bookings);
        }
      })
      .catch(() => undefined)
      .finally(() => {
        refreshing = null;

        if (queued) {
          queued = false;
          refresh();
        }
      });
  };

  refresh();

  const channel = supabase
    .channel(`ride-bookings-live-${userId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, refresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'trips' }, refresh)
    .subscribe();

  return () => {
    active = false;
    void supabase?.removeChannel(channel);
  };
}

// ── Driver decision realtime push ─────────────────────────────────────────────

export type DriverDecision = 'confirmed' | 'rejected';

export interface DriverDecisionEvent {
  bookingId: string;
  tripId: string;
  decision: DriverDecision;
}

/**
 * Subscribes to driver accept/reject decisions for a specific passenger booking.
 * Fires `onDecision` immediately when the booking row changes to confirmed or rejected.
 * This gives passengers a real-time push on web without polling.
 */
export function subscribeToDriverDecision(
  bookingId: string,
  onDecision: (event: DriverDecisionEvent) => void,
): () => void {
  if (!supabase || !bookingId) { return () => {}; }

  const channel = supabase
    .channel(`driver-decision-${bookingId}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'bookings', filter: `id=eq.${bookingId}` },
      (payload: { new: Record<string, unknown> }) => {
        const newStatus = String(payload.new?.status ?? payload.new?.booking_status ?? '');
        if (newStatus === 'confirmed' || newStatus === 'rejected') {
          onDecision({
            bookingId: String(payload.new?.id ?? bookingId),
            tripId: String(payload.new?.trip_id ?? ''),
            decision: newStatus as DriverDecision,
          });
        }
      },
    )
    .subscribe();

  return () => {
    void supabase?.removeChannel(channel);
  };
}