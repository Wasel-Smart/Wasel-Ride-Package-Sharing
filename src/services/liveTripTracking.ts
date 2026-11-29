import { supabase } from '../utils/supabase/client';
import { API_ENDPOINTS, apiGet } from '../utils/api';

type LatLng = {
  lat: number;
  lng: number;
};

type LiveTripStatus =
  'en_route_to_pickup' | 'driver_arrived' | 'en_route' | 'arriving' | 'completed';

export interface LiveTripSnapshot {
  bookingId: string;
  tripId: string;
  status: LiveTripStatus;
  from: string;
  fromAr?: string;
  fromCoord: LatLng;
  to: string;
  toAr?: string;
  toCoord: LatLng;
  driver: {
    id: string;
    name: string;
    nameAr?: string;
    rating: number;
    trips: number;
    img: string;
    phone: string;
    initials: string;
  };
  vehicle: {
    model: string;
    color: string;
    plate: string;
    year: number;
  };
  price: number;
  startedAt: string;
  estimatedArrival: string;
  totalDistanceKm: number;
  passengers: number;
  shareCode: string;
  progress: number;
  timeLeftMinutes: number;
  driverPosition: LatLng;
  waypoints: Array<{
    label: string;
    coord: LatLng;
  }>;
  heartbeatAt: string | null;
  telemetryFresh: boolean;
}

async function fetchLiveTripSnapshot(): Promise<LiveTripSnapshot | null> {
  const response = await apiGet<{ snapshot: LiveTripSnapshot | null }>(API_ENDPOINTS.LIVE_TRIP);
  return response.snapshot ?? null;
}

export function subscribeToLiveTripPresence(
  authUserId: string,
  onSnapshot: (snapshot: LiveTripSnapshot | null) => void,
): () => void {
  if (!supabase || !authUserId) {
    onSnapshot(null);
    return () => {};
  }

  let active = true;
  let refreshing: Promise<void> | null = null;
  let queued = false;

  const refresh = () => {
    if (!active) {return;}
    if (refreshing) {
      queued = true;
      return;
    }

    refreshing = fetchLiveTripSnapshot()
      .then(snapshot => {
        if (active) {
          onSnapshot(snapshot);
        }
      })
      .catch(() => {
        if (active) {
          onSnapshot(null);
        }
      })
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
    .channel(`live-trip-presence-${authUserId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'bookings' }, refresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'trips' }, refresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'trip_presence' }, refresh)
    .subscribe();

  return () => {
    active = false;
    if (!supabase) {throw new Error('Supabase not configured');}
    void supabase.removeChannel(channel);
  };
}

// -- Stale heartbeat detection --
const HEARTBEAT_STALE_MS = 60_000;

export function isHeartbeatStale(snapshot: LiveTripSnapshot): boolean {
  if (!snapshot.heartbeatAt) { return true; }
  return Date.now() - new Date(snapshot.heartbeatAt).getTime() > HEARTBEAT_STALE_MS;
}

// -- Driver position interpolation --

export function interpolateDriverPosition(
  fromPos: { lat: number; lng: number },
  toPos: { lat: number; lng: number },
  fraction: number,
): { lat: number; lng: number } {
  const f = Math.max(0, Math.min(1, fraction));
  return { lat: fromPos.lat + (toPos.lat - fromPos.lat) * f, lng: fromPos.lng + (toPos.lng - fromPos.lng) * f };
}

export function getSmoothedDriverPosition(
  previous: LiveTripSnapshot,
  current: LiveTripSnapshot,
): { lat: number; lng: number } {
  if (!previous.heartbeatAt || !current.heartbeatAt) { return current.driverPosition; }
  const prevTime = new Date(previous.heartbeatAt).getTime();
  const currTime = new Date(current.heartbeatAt).getTime();
  const elapsed = Date.now() - currTime;
  const interval = currTime - prevTime;
  if (interval <= 0) { return current.driverPosition; }
  return interpolateDriverPosition(previous.driverPosition, current.driverPosition, Math.min(elapsed / interval, 1));
}

// -- Share-trip URL builder --

export function buildShareTripUrl(shareCode: string): string {
  const base = typeof window !== 'undefined' ? window.location.origin : 'https://wasel14.online';
  return base + '/track/' + encodeURIComponent(shareCode);
}