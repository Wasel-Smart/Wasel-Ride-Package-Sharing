/**
 * Geo-stream throttle (mirrors src/platform/geo-stream.ts on web).
 *
 * Pure functions with no native imports so they can be unit-tested directly.
 * A new GPS fix is only sent to the server when the device moved far enough or enough time
 * has passed, which protects battery life and the realtime backend from a flood of updates.
 */

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface GeoStreamState {
  lastAcceptedAt: number | null;
  lastPoint: GeoPoint | null;
}

export const GEO_CONFIG = {
  urban: { minUpdateIntervalMs: 6_000, minDistanceMeters: 40 },
  highway: { minUpdateIntervalMs: 10_000, minDistanceMeters: 150 },
} as const;

/** Above this speed (m/s, ~72 km/h) the wider highway thresholds apply. */
export const HIGHWAY_SPEED_MPS = 20;

export function haversineMeters(a: GeoPoint, b: GeoPoint): number {
  const R = 6_371_000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

export function shouldEmit(
  state: GeoStreamState,
  next: GeoPoint,
  speedMps: number | null,
  now: number = Date.now(),
): boolean {
  // `lastAcceptedAt` can legitimately be 0 in tests, so compare against null, not falsiness.
  if (!state.lastPoint || state.lastAcceptedAt === null) return true;
  const cfg = (speedMps ?? 0) > HIGHWAY_SPEED_MPS ? GEO_CONFIG.highway : GEO_CONFIG.urban;
  const elapsed = now - state.lastAcceptedAt;
  const dist = haversineMeters(state.lastPoint, next);
  return dist >= cfg.minDistanceMeters || elapsed >= cfg.minUpdateIntervalMs;
}
