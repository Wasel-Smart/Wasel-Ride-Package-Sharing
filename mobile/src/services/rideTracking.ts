/**
 * Ride Tracking Service - Real-time GPS tracking integration.
 * Combines backend /live-trip polling with Socket.io room updates.
 */
import { apiClient } from '../lib/api';
import { locationTracking } from './location';

export interface DriverLocation {
  latitude: number;
  longitude: number;
  heading?: number;
  speed?: number;
  timestamp: string;
}

export interface RideTracking {
  rideId: string;
  driverId: string;
  driverName: string;
  driverRating: number;
  vehicleModel: string;
  licensePlate: string;
  status: 'matching' | 'driver_en_route' | 'driver_arrived' | 'in_progress';
  eta: string;
  distance: string;
  fare: string;
  driverLocation?: DriverLocation;
}

interface TrackingState {
  location: DriverLocation | null;
  eta: string | null;
  status: RideTracking['status'] | null;
  loading: boolean;
  error: string | null;
}

class RideTrackingService {
  private trackingStates = new Map<string, TrackingState>();
  private listeners = new Map<string, Set<(state: TrackingState) => void>>();
  private cleanups = new Map<string, () => void>();

  connectToRide(rideId: string): { state: TrackingState; subscribe: (cb: (state: TrackingState) => void) => () => void } {
    const initialState: TrackingState = {
      location: null,
      eta: null,
      status: null,
      loading: true,
      error: null,
    };
    this.trackingStates.set(rideId, initialState);

    void this.fetchLiveRide(rideId);

    const leaveSocket = locationTracking.joinTripRoom(rideId, loc => {
      const current = this.trackingStates.get(rideId) ?? initialState;
      this.updateTrackingState(rideId, {
        ...current,
        location: {
          latitude: loc.lat,
          longitude: loc.lng,
          heading: loc.heading,
          speed: loc.speed,
          timestamp: new Date(loc.timestamp).toISOString(),
        },
        loading: false,
      });
    });

    const timer = setInterval(() => {
      void this.fetchLiveRide(rideId);
    }, 10_000);

    this.cleanups.set(rideId, () => {
      leaveSocket();
      clearInterval(timer);
    });

    return {
      state: initialState,
      subscribe: (callback: (state: TrackingState) => void) => {
        const existing = this.listeners.get(rideId) ?? new Set();
        existing.add(callback);
        this.listeners.set(rideId, existing);
        callback(this.trackingStates.get(rideId) ?? initialState);

        return () => {
          this.listeners.get(rideId)?.delete(callback);
        };
      },
    };
  }

  private async fetchLiveRide(rideId: string): Promise<void> {
    try {
      const response = await apiClient.get<{ snapshot?: Record<string, unknown> | null }>(
        `live-trip?tripId=${encodeURIComponent(rideId)}`,
      );
      const snap = response.data?.snapshot;
      if (snap) {
        const pos = snap.driverPosition as { lat?: number; lng?: number } | undefined;
        const mappedStatus: RideTracking['status'] =
          snap.status === 'en_route'
            ? 'in_progress'
            : snap.status === 'driver_arrived'
              ? 'driver_arrived'
              : 'driver_en_route';
        this.updateTrackingState(rideId, {
          location: pos?.lat && pos?.lng
            ? {
                latitude: Number(pos.lat),
                longitude: Number(pos.lng),
                timestamp: String(snap.heartbeatAt ?? new Date().toISOString()),
              }
            : null,
          eta: snap.timeLeftMinutes ? `${snap.timeLeftMinutes} min` : null,
          status: mappedStatus,
          loading: false,
          error: null,
        });
      } else {
        this.updateTrackingState(rideId, {
          location: null,
          eta: null,
          status: null,
          loading: false,
          error: response.error ?? 'Failed to load ride data',
        });
      }
    } catch (error) {
      this.updateTrackingState(rideId, {
        location: null,
        eta: null,
        status: null,
        loading: false,
        error: error instanceof Error ? error.message : 'Tracking error',
      });
    }
  }

  private updateTrackingState(rideId: string, state: TrackingState): void {
    this.trackingStates.set(rideId, state);
    this.listeners.get(rideId)?.forEach(listener => listener(state));
  }

  disconnect(rideId: string): void {
    this.cleanups.get(rideId)?.();
    this.cleanups.delete(rideId);
    this.trackingStates.delete(rideId);
    this.listeners.delete(rideId);
  }
}

export const rideTracking = new RideTrackingService();
