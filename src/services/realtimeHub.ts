/**
 * realtimeHub.ts — single place for filtered Supabase Realtime subscriptions.
 *
 * Replaces unfiltered table-wide listeners with per-user / per-trip filters and
 * adds the channels that were missing: notifications, package tracking, and
 * driver location (Supabase broadcast — no separate WebSocket server needed).
 */

import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../utils/supabase/client';

export type Unsubscribe = () => void;
export type RealtimeHealth = 'subscribed' | 'error' | 'closed';

const NOOP: Unsubscribe = () => undefined;

function teardown(channel: RealtimeChannel): Unsubscribe {
  return () => {
    void supabase?.removeChannel(channel);
  };
}

function reportHealth(status: string, onHealth?: (h: RealtimeHealth) => void) {
  if (!onHealth) {return;}
  if (status === 'SUBSCRIBED') {onHealth('subscribed');}
  else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {onHealth('error');}
  else if (status === 'CLOSED') {onHealth('closed');}
}

// ── Notifications ─────────────────────────────────────────────────────────────

export interface LiveNotification {
  id: string;
  title: string;
  message: string;
  type: string;
  read?: boolean;
  is_read?: boolean;
  created_at: string;
  metadata?: Record<string, unknown> | null;
}

/**
 * Subscribes to notification INSERTs. Rows are scoped by RLS, and notifications.user_id
 * is the canonical users.id (not always the auth id), so no client-side id filter is
 * applied. Callers must treat the payload as a signal only and refetch through the API.
 */
export function subscribeToNotifications(
  userId: string,
  onInsert: (n: LiveNotification) => void,
  onHealth?: (h: RealtimeHealth) => void,
): Unsubscribe {
  if (!supabase || !userId) {return NOOP;}
  const channel = supabase
    .channel(`notifications:${userId}`)
    .on(
      'postgres_changes',
      { event: 'INSERT', schema: 'public', table: 'notifications' },
      payload => onInsert(payload.new as LiveNotification),
    )
    .subscribe(status => reportHealth(status, onHealth));
  return teardown(channel);
}

// ── Trip status (filtered) ────────────────────────────────────────────────────

export function subscribeToTripStatus(
  tripId: string,
  onChange: (row: Record<string, unknown>) => void,
  onHealth?: (h: RealtimeHealth) => void,
): Unsubscribe {
  if (!supabase || !tripId) {return NOOP;}
  const channel = supabase
    .channel(`trip-status:${tripId}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'trips', filter: `trip_id=eq.${tripId}` },
      payload => onChange(payload.new as Record<string, unknown>),
    )
    .subscribe(status => reportHealth(status, onHealth));
  return teardown(channel);
}

// ── Package delivery ──────────────────────────────────────────────────────────

export function subscribeToPackage(
  trackingNumber: string,
  onChange: (row: Record<string, unknown>) => void,
  onHealth?: (h: RealtimeHealth) => void,
): Unsubscribe {
  if (!supabase || !trackingNumber) {return NOOP;}
  const channel = supabase
    .channel(`package:${trackingNumber}`)
    .on(
      'postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'packages', filter: `tracking_number=eq.${trackingNumber}` },
      payload => onChange(payload.new as Record<string, unknown>),
    )
    .subscribe(status => reportHealth(status, onHealth));
  return teardown(channel);
}

// ── Driver location (broadcast) ───────────────────────────────────────────────

export interface DriverFix {
  lat: number;
  lng: number;
  heading?: number;
  speed?: number;
  ts: number;
}

function isValidFix(v: unknown): v is DriverFix {
  const f = v as DriverFix;
  return (
    Boolean(f) &&
    typeof f.lat === 'number' && f.lat >= -90 && f.lat <= 90 &&
    typeof f.lng === 'number' && f.lng >= -180 && f.lng <= 180 &&
    typeof f.ts === 'number'
  );
}

/**
 * Private broadcast channels are enforced by RLS on realtime.messages
 * (migration 20261206120000). Enable with VITE_REALTIME_PRIVATE_CHANNELS=true ONLY after
 * that migration is applied; otherwise a private channel delivers nothing.
 */
const PRIVATE_CHANNELS = import.meta.env.VITE_REALTIME_PRIVATE_CHANNELS === 'true';

/** Rider side: receive the driver's position for one trip. */
export function subscribeToDriverLocation(
  tripId: string,
  onFix: (fix: DriverFix) => void,
  onHealth?: (h: RealtimeHealth) => void,
): Unsubscribe {
  if (!supabase || !tripId) {return NOOP;}
  const channel = supabase
    .channel(`driver-location:${tripId}`, {
      config: { broadcast: { self: false }, private: PRIVATE_CHANNELS },
    })
    .on('broadcast', { event: 'fix' }, ({ payload }) => {
      if (isValidFix(payload)) {onFix(payload);}
    })
    .subscribe(status => reportHealth(status, onHealth));
  return teardown(channel);
}

/**
 * Driver side: returns `publish` (throttled to one fix per `minIntervalMs`)
 * and a `stop` function that closes the channel.
 */
export function createDriverLocationPublisher(tripId: string, minIntervalMs = 3000) {
  if (!supabase || !tripId) {
    return { publish: (_fix: DriverFix) => undefined, stop: NOOP };
  }
  const channel = supabase.channel(`driver-location:${tripId}`, {
    config: { private: PRIVATE_CHANNELS },
  });
  let ready = false;
  let last = 0;
  channel.subscribe(status => {
    ready = status === 'SUBSCRIBED';
  });
  return {
    publish(fix: DriverFix) {
      const now = Date.now();
      if (!ready || now - last < minIntervalMs || !isValidFix(fix)) {return;}
      last = now;
      void channel.send({ type: 'broadcast', event: 'fix', payload: fix });
    },
    stop: teardown(channel),
  };
}
