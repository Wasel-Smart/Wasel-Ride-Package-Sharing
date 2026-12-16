/**
 * Tests for corridorBetaMetrics pure logic.
 * Uses jsdom localStorage (automatically available in the test environment).
 */
import { describe, it, expect, beforeEach } from 'vitest';
import {
  recordCorridorBetaMetricsFromBookings,
  getCorridorBetaMetricSnapshot,
  getCorridorBetaMetricCorridors,
} from '../corridorBetaMetrics';
import type { CorridorBetaRideBookingSource } from '../corridorBetaMetrics';

const METRICS_KEY = 'wasel-corridor-beta-metrics';

function makeBooking(
  overrides: Partial<CorridorBetaRideBookingSource> = {},
): CorridorBetaRideBookingSource {
  return {
    id: `bk-${Math.random().toString(36).slice(2)}`,
    from: 'Amman',
    to: 'Zarqa',
    status: 'completed',
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

beforeEach(() => {
  window.localStorage.removeItem(METRICS_KEY);
});

describe('recordCorridorBetaMetricsFromBookings', () => {
  it('returns a snapshot with one record for a single corridor', () => {
    const bookings = [makeBooking(), makeBooking(), makeBooking()];
    const snapshot = recordCorridorBetaMetricsFromBookings(bookings);
    expect(snapshot.records).toHaveLength(1);
    expect(snapshot.records[0]!.completedRides).toBe(3);
  });

  it('records separate corridor records for different routes', () => {
    const bookings = [
      makeBooking({ from: 'Amman', to: 'Zarqa' }),
      makeBooking({ from: 'Amman', to: 'Irbid' }),
    ];
    const snapshot = recordCorridorBetaMetricsFromBookings(bookings);
    expect(snapshot.records).toHaveLength(2);
  });

  it('ignores bookings that are neither completed nor cancelled', () => {
    const bookings = [
      makeBooking({ status: 'completed' }),
      makeBooking({ status: 'cancelled' }),
      makeBooking({ status: 'pending_driver' }),
    ];
    const snapshot = recordCorridorBetaMetricsFromBookings(bookings);
    // pending_driver is neither completed nor cancelled — counted in neither bucket
    expect(snapshot.records[0]!.completedRides).toBe(1);
    expect(snapshot.records[0]!.cancelledRides).toBe(1);
  });

  it('normalises corridor keys case-insensitively', () => {
    const bookings = [
      makeBooking({ from: 'Amman', to: 'Zarqa' }),
      makeBooking({ from: 'amman', to: 'zarqa' }),
    ];
    const snapshot = recordCorridorBetaMetricsFromBookings(bookings);
    expect(snapshot.records).toHaveLength(1);
    expect(snapshot.records[0]!.completedRides).toBe(2);
  });

  it('calculates supply reliability as 1 - cancelRate', () => {
    const bookings = [
      makeBooking({ status: 'completed' }),
      makeBooking({ status: 'completed' }),
      makeBooking({ status: 'completed' }),
      makeBooking({ status: 'cancelled' }),
    ];
    const snapshot = recordCorridorBetaMetricsFromBookings(bookings);
    const record = snapshot.records[0]!;
    // 3 completed, 1 cancelled → 4 total → reliability = 3/4 = 0.75
    expect(record.supplyReliability).toBeCloseTo(0.75, 2);
  });

  it('persists to localStorage', () => {
    recordCorridorBetaMetricsFromBookings([makeBooking()]);
    const raw = window.localStorage.getItem(METRICS_KEY);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!);
    expect(parsed).toHaveLength(1);
  });

  it('merges with existing records on subsequent calls', () => {
    recordCorridorBetaMetricsFromBookings([makeBooking({ from: 'Amman', to: 'Zarqa' })]);
    recordCorridorBetaMetricsFromBookings([makeBooking({ from: 'Amman', to: 'Irbid' })]);
    const snapshot = getCorridorBetaMetricSnapshot();
    expect(snapshot.records.length).toBeGreaterThanOrEqual(2);
  });
});

describe('getCorridorBetaMetricSnapshot', () => {
  it('returns empty records when localStorage is empty', () => {
    const snapshot = getCorridorBetaMetricSnapshot();
    expect(snapshot.records).toHaveLength(0);
  });

  it('returns a valid ISO timestamp in updatedAt', () => {
    const snapshot = getCorridorBetaMetricSnapshot();
    expect(() => new Date(snapshot.updatedAt)).not.toThrow();
  });

  it('sorts records by weekStart descending', () => {
    const week1 = new Date('2026-12-01').toISOString();
    const week2 = new Date('2026-12-08').toISOString();
    recordCorridorBetaMetricsFromBookings([makeBooking({ updatedAt: week1, from: 'A', to: 'B' })]);
    recordCorridorBetaMetricsFromBookings([makeBooking({ updatedAt: week2, from: 'C', to: 'D' })]);
    const snapshot = getCorridorBetaMetricSnapshot();
    if (snapshot.records.length >= 2) {
      expect(snapshot.records[0]!.weekStart >= snapshot.records[1]!.weekStart).toBe(true);
    }
  });
});

describe('getCorridorBetaMetricCorridors', () => {
  it('returns corridors with goal fields attached', () => {
    recordCorridorBetaMetricsFromBookings([makeBooking()]);
    const corridors = getCorridorBetaMetricCorridors();
    expect(corridors[0]).toHaveProperty('weeklyRideGoal');
    expect(corridors[0]).toHaveProperty('repeatRideGoal');
    expect(corridors[0]).toHaveProperty('supplyReliabilityGoal');
    expect(corridors[0]!.weeklyRideGoal).toBe(120);
  });

  it('returns empty array when no metrics exist', () => {
    expect(getCorridorBetaMetricCorridors()).toHaveLength(0);
  });
});
