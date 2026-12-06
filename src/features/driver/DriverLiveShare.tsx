import { useEffect, useState } from 'react';
import { MapPin, Radio } from 'lucide-react';
import { toast } from 'sonner';
import { tripsAPI, type TripSearchResult } from '../../services/trips';
import { useDriverLocationBroadcast } from '../../hooks/useDriverLocationBroadcast';
import { DS, r } from '../../pages/waselServiceShared';

/**
 * Lets a driver share live GPS with the riders booked on one of their trips.
 * Position is only sent while a trip is explicitly selected and sharing is on;
 * navigating away or switching off releases the GPS watch immediately.
 */
export function DriverLiveShare({ disabled = false }: { disabled?: boolean }) {
  const [trips, setTrips] = useState<TripSearchResult[] | null>(null);
  const [sharingTripId, setSharingTripId] = useState<string | null>(null);
  const state = useDriverLocationBroadcast(sharingTripId, !disabled && Boolean(sharingTripId));

  useEffect(() => {
    let active = true;
    tripsAPI
      .getDriverTrips()
      .then(list => {
        if (active) {setTrips(Array.isArray(list) ? list.slice(0, 3) : []);}
      })
      .catch(() => {
        if (active) {setTrips([]);}
      });
    return () => {
      active = false;
    };
  }, []);

  // Going offline must stop sharing.
  useEffect(() => {
    if (disabled) {setSharingTripId(null);}
  }, [disabled]);

  // Surface permission problems instead of silently showing "sharing".
  useEffect(() => {
    if (state === 'denied') {
      toast.error('Location permission is blocked', {
        description: 'Allow location access in your browser settings to share your position.',
      });
      setSharingTripId(null);
    } else if (state === 'unsupported') {
      toast.error('This device cannot share location');
      setSharingTripId(null);
    }
  }, [state]);

  if (!trips || trips.length === 0) {return null;}

  return (
    <div
      style={{
        background: 'var(--card)',
        border: `1px solid ${DS.border}`,
        borderRadius: r(16),
        padding: '16px 20px',
        marginBottom: 18,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
        <Radio size={16} color={DS.cyan} />
        <div style={{ color: 'var(--foreground)', fontWeight: 800, fontSize: '0.9rem' }}>
          Share live location with riders
        </div>
      </div>
      <div style={{ display: 'grid', gap: 8 }}>
        {trips.map(trip => {
          const sharing = sharingTripId === trip.id;
          return (
            <div
              key={trip.id}
              style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}
            >
              <MapPin size={14} color={DS.muted} />
              <div style={{ flex: 1, minWidth: 160, color: DS.sub, fontSize: '0.8rem' }}>
                {trip.from} → {trip.to} · {trip.date} {trip.time}
              </div>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setSharingTripId(sharing ? null : trip.id)}
                aria-pressed={sharing}
                style={{
                  height: 36,
                  padding: '0 16px',
                  borderRadius: 999,
                  border: `1px solid ${sharing ? DS.green : DS.border}`,
                  background: sharing ? `${DS.green}16` : 'var(--secondary)',
                  color: sharing ? DS.green : 'var(--foreground)',
                  fontWeight: 800,
                  fontSize: '0.76rem',
                  cursor: disabled ? 'not-allowed' : 'pointer',
                  opacity: disabled ? 0.5 : 1,
                }}
              >
                {sharing ? (state === 'live' ? 'Sharing · tap to stop' : 'Starting…') : 'Start sharing'}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
