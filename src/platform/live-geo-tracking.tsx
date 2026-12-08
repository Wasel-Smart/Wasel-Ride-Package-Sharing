/**
 * Live Geo-Streaming Integration
 * Production-ready driver location tracking with WebSocket real-time updates
 */

import { geoStream, type DriverLocation } from './geo-stream-realtime';
import { telemetry } from './telemetry';
import { productionMetricsCollector } from './production-metrics';
import { useCallback, useLayoutEffect, useState } from 'react';
import { tx } from '../locales/tx';
import { sanitizeLogMessage } from '../utils/sanitization';

// ============================================================================
// DRIVER LOCATION MANAGER
// ============================================================================

class DriverLocationManager {
  private activeDrivers: Map<string, DriverLocation> = new Map();
  private locationHistory: Map<string, DriverLocation[]> = new Map();
  private readonly MAX_HISTORY = 50;

  updateDriverLocation(location: DriverLocation): void {
    // Store current location
    this.activeDrivers.set(location.driverId, location);

    // Update history
    if (!this.locationHistory.has(location.driverId)) {
      this.locationHistory.set(location.driverId, []);
    }

    const history = this.locationHistory.get(location.driverId) ?? [];
    if (history.length === 0) {
      this.locationHistory.set(location.driverId, history);
    }
    history.push(location);

    if (history.length > this.MAX_HISTORY) {
      history.shift();
    }

    // Track metrics
    productionMetricsCollector.recordMetric('driver.location_update', 1);
    telemetry.recordMetric('driver.location_update', 1, 'count', {
      driverId: location.driverId,
      status: location.status,
    });
  }

  getDriverLocation(driverId: string): DriverLocation | undefined {
    return this.activeDrivers.get(driverId);
  }

  getDriverHistory(driverId: string): DriverLocation[] {
    return this.locationHistory.get(driverId) || [];
  }

  getNearbyDrivers(
    lat: number,
    lng: number,
    radiusKm: number,
    status?: 'available' | 'on_trip' | 'offline',
  ): DriverLocation[] {
    const nearby: DriverLocation[] = [];

    for (const location of this.activeDrivers.values()) {
      if (status && location.status !== status) {continue;}

      const distance = this.calculateDistance(lat, lng, location.lat, location.lng);
      if (distance <= radiusKm) {
        nearby.push(location);
      }
    }

    return nearby.sort((a, b) => {
      const distA = this.calculateDistance(lat, lng, a.lat, a.lng);
      const distB = this.calculateDistance(lat, lng, b.lat, b.lng);
      return distA - distB;
    });
  }

  private calculateDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const R = 6371; // Earth radius in km
    const dLat = this.toRad(lat2 - lat1);
    const dLng = this.toRad(lng2 - lng1);

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.toRad(lat1)) *
        Math.cos(this.toRad(lat2)) *
        Math.sin(dLng / 2) *
        Math.sin(dLng / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  private toRad(degrees: number): number {
    return (degrees * Math.PI) / 180;
  }

  getActiveDriverCount(): number {
    return this.activeDrivers.size;
  }

  getAvailableDriverCount(): number {
    return Array.from(this.activeDrivers.values()).filter(d => d.status === 'available').length;
  }
}

export const driverLocationManager = new DriverLocationManager();

// ============================================================================
// REACT HOOKS FOR LIVE TRACKING
// ============================================================================

/**
 * Hook to track drivers in a specific area
 */
export function useLiveDriverTracking(
  lat: number,
  lng: number,
  radiusKm: number,
): {
  drivers: DriverLocation[];
  isConnected: boolean;
  error: Error | null;
} {
  const [drivers, setDrivers] = useState<DriverLocation[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [error, setError] = useState<Error | null>(null);

  useLayoutEffect(() => {
    try {
      setError(null);
      setIsConnected(true);

      const unsubscribe = geoStream?.subscribeToArea(lat, lng, radiusKm, updatedDrivers => {
        setDrivers(updatedDrivers);

        // Update local manager
        updatedDrivers.forEach(driver => {
          driverLocationManager.updateDriverLocation(driver);
        });
      }) ?? (() => () => {});

      return () => {
        unsubscribe();
        setIsConnected(false);
      };
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error(String(cause)));
      setIsConnected(false);
      return undefined;
    }
  }, [lat, lng, radiusKm]);

  return { drivers, isConnected, error };
}

/**
 * Hook to track a specific driver
 */
export function useDriverTracking(driverId: string): {
  location: DriverLocation | null;
  history: DriverLocation[];
  isConnected: boolean;
} {
  const [location, setLocation] = useState<DriverLocation | null>(null);
  const [history, setHistory] = useState<DriverLocation[]>([]);
  const [isConnected, setIsConnected] = useState(false);

  useLayoutEffect(() => {
    if (!driverId) {return;}

    setIsConnected(true);

    const unsubscribe = geoStream?.subscribeToDriver(driverId, updatedLocation => {
      setLocation(updatedLocation);
      driverLocationManager.updateDriverLocation(updatedLocation);
      setHistory(driverLocationManager.getDriverHistory(driverId));
    }) ?? (() => {});

    return () => {
      unsubscribe();
      setIsConnected(false);
    };
  }, [driverId]);

  return { location, history, isConnected };
}

// ============================================================================
// LIVE DRIVER MAP COMPONENT
// ============================================================================

interface LiveDriverMapProps {
  centerLat: number;
  centerLng: number;
  radiusKm: number;
  onDriverSelect?: (driver: DriverLocation) => void;
}

export function LiveDriverMap({
  centerLat,
  centerLng,
  radiusKm,
  onDriverSelect,
}: LiveDriverMapProps) {
  const { drivers, isConnected } = useLiveDriverTracking(centerLat, centerLng, radiusKm);
  const [selectedDriver, setSelectedDriver] = useState<string | null>(null);

  const handleDriverClick = useCallback(
    (driver: DriverLocation) => {
      setSelectedDriver(driver.driverId);
      onDriverSelect?.(driver);
    },
    [onDriverSelect],
  );

  return (
    <div className="relative h-full w-full">
      {/* Connection Status */}
      <div className="absolute right-4 top-4 z-10 flex items-center gap-2 rounded-lg bg-[var(--wasel-card)] px-3 py-2 shadow-lg">
        <div
          className={`h-2 w-2 rounded-full ${
            isConnected ? 'bg-green-500 animate-pulse' : 'bg-red-500'
          }`}
        />
        <span className="text-sm font-medium">
          {isConnected ? 'Live Tracking' : 'Disconnected'}
        </span>
      </div>

      {/* Driver Count */}
      <div className="absolute left-4 top-4 z-10 rounded-lg bg-[var(--wasel-card)] px-3 py-2 shadow-lg">
        <div className="text-sm text-[#95b2c9]">{tx('liveGeoTracking.available_drivers')}</div>
        <div className="text-2xl font-bold">
          {drivers.filter(d => d.status === 'available').length}
        </div>
      </div>

      {/* Map Container */}
      <div className="h-full w-full">
        {/* In production, this would be Leaflet or Google Maps */}
        <MapPlaceholder
          drivers={drivers}
          selectedDriver={selectedDriver}
          onDriverClick={handleDriverClick}
        />
      </div>

      {/* Driver List */}
      <div className="absolute bottom-4 left-4 right-4 z-10 max-h-48 overflow-y-auto rounded-lg bg-[var(--wasel-card)] p-4 shadow-lg">
        <h3 className="mb-2 font-semibold">
          {tx('liveGeoTracking.nearby_drivers')}
          {drivers.length})
        </h3>
        <div className="space-y-2">
          {drivers.map(driver => (
            <DriverCard
              key={driver.driverId}
              driver={driver}
              isSelected={selectedDriver === driver.driverId}
              onClick={() => { void handleDriverClick(driver); }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

function MapPlaceholder({
  drivers,
  selectedDriver,
  onDriverClick,
}: {
  drivers: DriverLocation[];
  selectedDriver: string | null;
  onDriverClick: (driver: DriverLocation) => void;
}) {
  return (
    <div className="flex h-full items-center justify-center bg-[#050B12]">
      <div className="text-center">
        <div className="text-4xl">🗺️</div>
        <div className="mt-2 text-[#95b2c9]">{tx('liveGeoTracking.live_driver_map')}</div>
        <div className="mt-1 text-sm text-[#95b2c9]">
          {drivers.length} {tx('liveGeoTracking.drivers_tracked')}
        </div>
        {selectedDriver ? (
          <div className="mt-1 text-xs text-[var(--wasel-cyan)]">
            {tx('liveGeoTracking.selected_driver')}
            {selectedDriver}
          </div>
        ) : null}
        {drivers.length > 0 ? (
          <button
            type="button"
            className="mt-3 rounded bg-[var(--wasel-cyan)] px-3 py-1 text-xs font-medium text-[var(--wasel-ink)]"
            onClick={() => {
              const nearest = drivers[0];
              if (nearest) {onDriverClick(nearest);}
            }}
          >
            {tx('liveGeoTracking.select_nearest_driver')}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function DriverCard({
  driver,
  isSelected,
  onClick,
}: {
  driver: DriverLocation;
  isSelected: boolean;
  onClick: () => void;
}) {
  const statusColor = {
    available: 'bg-[var(--wasel-brand-lime)]/15 text-[var(--wasel-brand-lime)]',
    on_trip: 'bg-[var(--wasel-brand-cyan)]/15 text-[var(--wasel-brand-cyan)]',
    offline: 'bg-[#050B12] text-[#95b2c9]',
  };

  return (
    <button
      onClick={() => { void onClick(); }}
      className={`w-full rounded-lg border-2 p-2 text-left transition-all ${
        isSelected
          ? 'border-[var(--wasel-cyan)] bg-[var(--wasel-cyan)]/10'
          : 'border-transparent bg-[#050B12] hover:bg-[#050B12]'
      }`}
    >
      <div className="flex items-center justify-between">
        <div>
          <div className="font-medium">
            {tx('trips.driver')}
            {driver.driverId.slice(-6)}
          </div>
          <div className="text-xs text-[#95b2c9]">
            {driver.speed ? `${Math.round(driver.speed)} km/h` : 'Stationary'}
          </div>
        </div>
        <span
          className={`rounded-full px-2 py-1 text-xs font-medium ${statusColor[driver.status]}`}
        >
          {driver.status}
        </span>
      </div>
    </button>
  );
}

// ============================================================================
// DRIVER TRACKING COMPONENT (for active trips)
// ============================================================================

interface DriverTrackingProps {
  driverId: string;
  showHistory?: boolean;
}

export function DriverTracking({ driverId, showHistory = false }: DriverTrackingProps) {
  const { location, history, isConnected } = useDriverTracking(driverId);

  if (!location) {
    return (
      <div className="flex items-center justify-center p-8">
        <div className="text-center">
          <div className="text-4xl">📍</div>
          <div className="mt-2 text-[#95b2c9]">
            {tx('liveGeoTracking.waiting_for_driver_location')}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Current Location */}
      <div className="rounded-lg bg-[var(--wasel-card)] p-4 shadow">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="font-semibold">{tx('liveGeoTracking.driver_location')}</h3>
          <div
            className={`flex items-center gap-1 text-sm ${
              isConnected ? 'text-green-600' : 'text-red-600'
            }`}
          >
            <div
              className={`h-2 w-2 rounded-full ${isConnected ? 'bg-green-500' : 'bg-red-500'}`}
            />
            {isConnected ? 'Live' : 'Offline'}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <div className="text-sm text-[#95b2c9]">{tx('liveGeoTracking.latitude')}</div>
            <div className="font-mono">{location.lat.toFixed(6)}</div>
          </div>
          <div>
            <div className="text-sm text-[#95b2c9]">{tx('liveGeoTracking.longitude')}</div>
            <div className="font-mono">{location.lng.toFixed(6)}</div>
          </div>
          <div>
            <div className="text-sm text-[#95b2c9]">{tx('liveGeoTracking.speed')}</div>
            <div>{location.speed ? `${Math.round(location.speed)} km/h` : 'Stationary'}</div>
          </div>
          <div>
            <div className="text-sm text-[#95b2c9]">{tx('liveGeoTracking.heading')}</div>
            <div>{location.heading ? `${Math.round(location.heading)}°` : 'N/A'}</div>
          </div>
        </div>
      </div>

      {/* Location History */}
      {showHistory && history.length > 0 && (
        <div className="rounded-lg bg-[var(--wasel-card)] p-4 shadow">
          <h3 className="mb-2 font-semibold">{tx('liveGeoTracking.location_history')}</h3>
          <div className="max-h-48 space-y-2 overflow-y-auto">
            {history.reverse().map((loc, index) => (
              <div key={index} className="flex justify-between border-b py-2 text-sm">
                <span className="font-mono text-[#95b2c9]">
                  {new Date(loc.timestamp).toLocaleTimeString()}
                </span>
                <span>
                  {loc.lat.toFixed(4)}, {loc.lng.toFixed(4)}
                </span>
                <span className="text-[#95b2c9]">
                  {loc.speed ? `${Math.round(loc.speed)} km/h` : '-'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// AUTO-START GEO STREAMING IN PRODUCTION
// ============================================================================

if (typeof window !== 'undefined' && import.meta.env.MODE === 'production' && geoStream) {
  geoStream
    .connect()
    .then(() => {
      console.info('✅ Live geo-streaming connected');

      // Track connection metrics
      telemetry.recordMetric('geo_stream.connected', 1, 'count');
    })
    .catch(error => {
      console.error('❌ Failed to connect geo-streaming:', sanitizeLogMessage(error));
      telemetry.recordMetric('geo_stream.connection_error', 1, 'count');
    });
}

