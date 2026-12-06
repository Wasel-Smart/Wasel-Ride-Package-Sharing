import api from '../utils/api';

export interface SosDispatchPayload {
  tripId?: string;
  latitude?: number;
  longitude?: number;
  accuracyMeters?: number;
  reason?: string;
}

export interface SosDispatchResult {
  incidentId: string;
  dispatchedAt: string;
  status: 'dispatched' | 'queued_offline';
  message: string;
}

function getCurrentPosition(): Promise<GeolocationPosition | null> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(pos),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 4000, maximumAge: 10000 },
    );
  });
}

/**
 * Dispatches an emergency SOS alert with optional live geolocation to the
 * Wasel Trust & Safety operations desk.
 */
export async function dispatchEmergencySos(
  payload: SosDispatchPayload = {},
): Promise<SosDispatchResult> {
  const position = await getCurrentPosition();
  const body: SosDispatchPayload = {
    ...payload,
    latitude: payload.latitude ?? position?.coords.latitude,
    longitude: payload.longitude ?? position?.coords.longitude,
    accuracyMeters: payload.accuracyMeters ?? position?.coords.accuracy,
  };

  const response = await api.post('/v1/safety/sos', body);
  return response as SosDispatchResult;
}
