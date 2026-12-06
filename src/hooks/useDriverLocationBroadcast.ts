import { useEffect, useState } from 'react';
import { createDriverLocationPublisher } from '../services/realtimeHub';

export type BroadcastState = 'idle' | 'live' | 'denied' | 'unsupported';

/**
 * Driver side of live tracking. While `enabled` and a `tripId` is set, streams
 * the device position to the rider over the `driver-location:<tripId>` channel
 * (throttled to one fix every 3s). Stops and releases GPS on unmount/disable.
 *
 * Mount this on the driver's active-trip screen:
 *   const state = useDriverLocationBroadcast(trip.id, trip.status === 'in_progress');
 */
export function useDriverLocationBroadcast(
  tripId: string | null | undefined,
  enabled: boolean,
): BroadcastState {
  const [state, setState] = useState<BroadcastState>('idle');

  useEffect(() => {
    if (!enabled || !tripId) {
      setState('idle');
      return undefined;
    }
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setState('unsupported');
      return undefined;
    }

    const publisher = createDriverLocationPublisher(tripId);
    const watchId = navigator.geolocation.watchPosition(
      pos => {
        setState('live');
        publisher.publish({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          heading: pos.coords.heading ?? undefined,
          speed: pos.coords.speed ?? undefined,
          ts: Date.now(),
        });
      },
      err => {
        if (err.code === err.PERMISSION_DENIED) {setState('denied');}
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 },
    );

    return () => {
      navigator.geolocation.clearWatch(watchId);
      publisher.stop();
      setState('idle');
    };
  }, [tripId, enabled]);

  return state;
}
