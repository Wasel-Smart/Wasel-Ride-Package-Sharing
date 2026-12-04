import { GEO_CONFIG, haversineMeters, shouldEmit, type GeoStreamState } from './geoThrottle';

const origin = { lat: 31.9454, lng: 35.9284 }; // Amman

/** A point `meters` due north of `from` (1 degree of latitude is ~111,195 m on this sphere). */
function northOf(from: { lat: number; lng: number }, meters: number) {
  return { lat: from.lat + meters / 111_195, lng: from.lng };
}

describe('haversineMeters', () => {
  it('is zero for identical points', () => {
    expect(haversineMeters(origin, origin)).toBe(0);
  });

  it('measures one degree of latitude as about 111.2 km', () => {
    const d = haversineMeters({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
    expect(Math.abs(d - 111_195)).toBeLessThan(50);
  });

  it('is symmetric', () => {
    const a = origin;
    const b = { lat: 29.5321, lng: 35.006 }; // Aqaba
    expect(haversineMeters(a, b)).toBeCloseTo(haversineMeters(b, a), 6);
  });
});

describe('shouldEmit', () => {
  const t0 = 1_000_000;
  const accepted: GeoStreamState = { lastAcceptedAt: t0, lastPoint: origin };

  it('always emits the first fix of a session', () => {
    expect(shouldEmit({ lastAcceptedAt: null, lastPoint: null }, origin, 0, t0)).toBe(true);
  });

  it('treats a lastAcceptedAt of 0 as a real timestamp, not as "no fix yet"', () => {
    const state: GeoStreamState = { lastAcceptedAt: 0, lastPoint: origin };
    expect(shouldEmit(state, northOf(origin, 5), 0, 1_000)).toBe(false);
  });

  it('suppresses a tiny, recent movement in the city', () => {
    const { minDistanceMeters, minUpdateIntervalMs } = GEO_CONFIG.urban;
    const next = northOf(origin, minDistanceMeters - 10);
    expect(shouldEmit(accepted, next, 5, t0 + minUpdateIntervalMs - 1_000)).toBe(false);
  });

  it('emits once the device has moved the urban distance threshold', () => {
    const next = northOf(origin, GEO_CONFIG.urban.minDistanceMeters + 10);
    expect(shouldEmit(accepted, next, 5, t0 + 1_000)).toBe(true);
  });

  it('emits a stationary device once the urban interval has elapsed (heartbeat)', () => {
    expect(shouldEmit(accepted, origin, 0, t0 + GEO_CONFIG.urban.minUpdateIntervalMs)).toBe(true);
  });

  it('uses the wider highway thresholds above ~72 km/h', () => {
    const next = northOf(origin, GEO_CONFIG.urban.minDistanceMeters + 10);
    // 50 m is enough in the city but not at highway speed.
    expect(shouldEmit(accepted, next, 30, t0 + 1_000)).toBe(false);
    expect(shouldEmit(accepted, northOf(origin, GEO_CONFIG.highway.minDistanceMeters + 10), 30, t0 + 1_000)).toBe(true);
  });

  it('treats an unknown speed as urban', () => {
    const next = northOf(origin, GEO_CONFIG.urban.minDistanceMeters + 10);
    expect(shouldEmit(accepted, next, null, t0 + 1_000)).toBe(true);
  });
});
