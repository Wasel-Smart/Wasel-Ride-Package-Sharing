import { useEffect, useMemo, useState } from 'react';

import { apiClient } from '../../lib/api';
import { rideLifecycle, type AvailableTrip } from '../../services/ride';

/**
 * Dashboard data.
 *
 * Real data: the focus corridor (seats / price) comes from the live trip search
 * that the old Home screen already used (Amman → Aqaba).
 *
 * Not yet backed by an API: network yield, pressure lane, CO₂ savings, cargo
 * capacity and the unread-notification count. Until endpoints exist these show
 * the reference sample values in development builds only (so the screen can be
 * reviewed against the design) and "—" in release builds, so end users are never
 * shown invented financial figures. Flip `USE_SAMPLE_METRICS` to change that.
 */
export const USE_SAMPLE_METRICS: boolean = __DEV__;

export interface DashboardMetrics {
  yieldJod: number | null;
  yieldDeltaPct: number | null;
  yieldSeries: readonly number[] | null;
  pressureLane: { from: string; to: string; corridors: number } | null;
  pressureSeries: readonly number[] | null;
  co2Tons: number | null;
  co2DeltaPct: number | null;
  co2Series: readonly number[] | null;
  unreadNotifications: number;
}

export interface CorridorSnapshot {
  seatsAvailable: number | null;
  seatsTotal: number;
  cargoKg: number | null;
  pricePerSeatJod: number | null;
  highDemand: boolean;
}

const SAMPLE_METRICS: DashboardMetrics = {
  yieldJod: 1058.42,
  yieldDeltaPct: 12,
  yieldSeries: [3, 5, 4, 6, 5, 7, 6, 8, 7, 9, 8, 11, 10, 12, 14, 16],
  pressureLane: { from: 'Amman', to: 'Aqaba', corridors: 2 },
  pressureSeries: [4, 6, 5, 4, 6, 7, 5, 6, 8, 7, 9, 8, 10, 9, 11, 13],
  co2Tons: 12.5,
  co2DeltaPct: 18,
  co2Series: [2, 3, 2, 4, 3, 5, 4, 5, 6, 5, 7, 6, 8, 9, 8, 11],
  unreadNotifications: 3,
};

const EMPTY_METRICS: DashboardMetrics = {
  yieldJod: null,
  yieldDeltaPct: null,
  yieldSeries: null,
  pressureLane: null,
  pressureSeries: null,
  co2Tons: null,
  co2DeltaPct: null,
  co2Series: null,
  unreadNotifications: 0,
};

const SAMPLE_CORRIDOR: CorridorSnapshot = {
  seatsAvailable: 3,
  seatsTotal: 4,
  cargoKg: 120,
  pricePerSeatJod: 22,
  highDemand: true,
};

const EMPTY_CORRIDOR: CorridorSnapshot = {
  seatsAvailable: null,
  seatsTotal: 4,
  cargoKg: null,
  pricePerSeatJod: null,
  highDemand: false,
};

/**
 * Merges the live trip (if any) into the base corridor snapshot.
 * "High demand" is derived, not assumed: at least one seat on the trip is
 * already taken. Exported for unit testing.
 */
export function buildCorridor(
  base: CorridorSnapshot,
  trip: Pick<AvailableTrip, 'seats' | 'price'> | null,
): CorridorSnapshot {
  if (!trip) return base;
  return {
    ...base,
    seatsAvailable: trip.seats,
    pricePerSeatJod: trip.price,
    highDemand: trip.seats < base.seatsTotal,
  };
}

export function useDashboardData(isOnline: boolean): {
  metrics: DashboardMetrics;
  corridor: CorridorSnapshot;
  trip: AvailableTrip | null;
} {
  const [trip, setTrip] = useState<AvailableTrip | null>(null);
  /** null = not loaded yet; once the API answers, the real value always wins (even 0). */
  const [unreadCount, setUnreadCount] = useState<number | null>(null);
  const [corridorCount, setCorridorCount] = useState<number | null>(null);

  useEffect(() => {
    if (!isOnline) return undefined;
    let cancelled = false;
    rideLifecycle
      .searchTrips('عمّان', 'العقبة', 1)
      .then(trips => {
        if (!cancelled && trips.length > 0) setTrip(trips[0] ?? null);
      })
      .catch(() => {
        /* Silent fallback if offline or backend missing */
      });

    Promise.allSettled([
      apiClient.get<{ notifications?: Array<{ read?: boolean; is_read?: boolean }> }>('notifications'),
      apiClient.get<{ corridors?: unknown[] }>('mobility-os/public-snapshot'),
    ]).then(([notifRes, mobRes]) => {
      if (cancelled) return;
      if (notifRes.status === 'fulfilled' && Array.isArray(notifRes.value.data?.notifications)) {
        const unread = notifRes.value.data.notifications.filter(n => !n.read && !n.is_read).length;
        setUnreadCount(unread);
      }
      if (mobRes.status === 'fulfilled' && Array.isArray(mobRes.value.data?.corridors)) {
        setCorridorCount(mobRes.value.data.corridors.length);
      }
    }).catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [isOnline]);

  const corridor = useMemo<CorridorSnapshot>(
    () => buildCorridor(USE_SAMPLE_METRICS ? SAMPLE_CORRIDOR : EMPTY_CORRIDOR, trip),
    [trip],
  );

  const metrics = useMemo<DashboardMetrics>(() => {
    const base = USE_SAMPLE_METRICS ? SAMPLE_METRICS : EMPTY_METRICS;
    return {
      ...base,
      unreadNotifications: unreadCount ?? base.unreadNotifications,
      pressureLane: corridorCount !== null
        ? { from: 'Amman', to: 'Aqaba', corridors: corridorCount }
        : base.pressureLane,
    };
  }, [corridorCount, unreadCount]);

  return { metrics, corridor, trip };
}
