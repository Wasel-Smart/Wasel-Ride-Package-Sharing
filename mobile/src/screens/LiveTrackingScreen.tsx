import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { Alert, Animated, Linking, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, PROVIDER_DEFAULT, PROVIDER_GOOGLE } from 'react-native-maps';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { apiClient } from '../lib/api';
import { locationTracking } from '../services/location';
import { InfoCard, MetricTile, PrimaryButton, ScreenShell, StatusPill } from '../components/MobilePrimitives';
import { colors, radii, shadows, spacing, typography } from '../theme';

interface DriverLocation {
  latitude: number;
  longitude: number;
  heading?: number;
  speed?: number;
  timestamp: string;
}

interface LiveRideData {
  id: string;
  driverId: string;
  driverName: string;
  driverRating: number;
  driverPhone?: string;
  vehicleModel: string;
  licensePlate: string;
  status: 'matching' | 'driver_en_route' | 'driver_arrived' | 'in_progress';
  eta: string;
  distance: string;
  fare: string;
  driverLocation?: DriverLocation;
}

const fetchLiveRide = async (rideId: string): Promise<LiveRideData | null> => {
  const response = await apiClient.get<{ snapshot?: Record<string, unknown> | null }>(`live-trip?tripId=${encodeURIComponent(rideId)}`);
  if (response.error) throw new Error(response.error);
  const s = response.data?.snapshot;
  if (!s) return null;
  const driver = (s.driver && typeof s.driver === 'object' ? s.driver : {}) as Record<string, unknown>;
  const vehicle = (s.vehicle && typeof s.vehicle === 'object' ? s.vehicle : {}) as Record<string, unknown>;
  const pos = (s.driverPosition && typeof s.driverPosition === 'object' ? s.driverPosition : null) as { lat?: number; lng?: number } | null;
  return {
    id: String(s.tripId ?? rideId),
    driverId: String(driver.id ?? ''),
    driverName: String(driver.name ?? 'Wasel Driver'),
    driverRating: Number(driver.rating ?? 0),
    driverPhone: driver.phone ? String(driver.phone) : undefined,
    vehicleModel: String(vehicle.model ?? 'Assigned vehicle'),
    licensePlate: String(vehicle.plate ?? ''),
    status: s.status === 'en_route' ? 'in_progress' : s.status === 'driver_arrived' ? 'driver_arrived' : 'driver_en_route',
    eta: s.timeLeftMinutes ? `${s.timeLeftMinutes} min` : String(s.estimatedArrival ?? 'En route'),
    distance: s.totalDistanceKm ? `${s.totalDistanceKm} km` : 'Active corridor',
    fare: `${Number(s.price ?? 0).toFixed(2)} JOD`,
    driverLocation: pos?.lat && pos?.lng
      ? {
          latitude: Number(pos.lat),
          longitude: Number(pos.lng),
          timestamp: new Date().toISOString(),
        }
      : undefined,
  };
};

const LiveTrackingScreen = React.memo(function LiveTrackingScreen({ route }: { route: { params: { rideId: string } } }) {
  const { rideId } = route.params as { rideId: string };
  const { t } = useLanguage();
  const [, setUserLocation] = useState<Location.LocationObject | null>(null);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const [socketLoc, setSocketLoc] = useState<DriverLocation | null>(null);
  const [socketUp, setSocketUp] = useState(false);

  useEffect(() => {
    const off = locationTracking.onStatusChange(s => setSocketUp(s === 'connected'));
    return () => {
      off();
    };
  }, []);

  const { data: polledRide, isLoading, error, refetch } = useQuery({
    // Distinct key: useLiveRide caches a different shape under 'live-ride'.
    queryKey: ['live-ride-by-id', rideId],
    queryFn: () => fetchLiveRide(rideId),
    // Position arrives over the socket; REST only reconciles status/ETA while it is up.
    refetchInterval: socketUp ? 15000 : 3000,
    refetchIntervalInBackground: false,
    staleTime: 1000,
    retry: 3,
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 10000),
  });

  const driverId = polledRide?.driverId;
  useEffect(() => {
    if (!driverId) return;
    const leaveRoom = locationTracking.joinTripRoom(rideId);
    const unsubscribe = locationTracking.subscribeToDriver(driverId, loc => {
      setSocketLoc({
        latitude: loc.latitude,
        longitude: loc.longitude,
        heading: loc.heading ?? undefined,
        timestamp: new Date(loc.timestamp).toISOString(),
      });
    });
    return () => {
      leaveRoom();
      unsubscribe();
    };
  }, [driverId, rideId]);

  const ride = polledRide
    ? { ...polledRide, driverLocation: socketLoc ?? polledRide.driverLocation }
    : polledRide;

  useEffect(() => {
    let mounted = true;

    async function loadLocation() {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!mounted || permission.status !== 'granted') {
          return;
        }

        const position = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.High,
        });
        if (mounted) {
          setUserLocation(position);
        }
      } catch (e) {
        console.error('Location error:', e);
      }
    }

    void loadLocation();
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.3,
          duration: 1000,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1000,
          useNativeDriver: true,
        }),
      ]),
    ).start();
  }, [pulseAnim]);

  const callDriver = useCallback(() => {
    if (!ride) return;
    const phone = ride.driverPhone?.replace(/[^\d+]/g, '');
    if (!phone) {
      Alert.alert('اتصال بالسائق', 'رقم السائق غير متاح حالياً. جرّب المراسلة من داخل التطبيق.');
      return;
    }
    Linking.openURL(`tel:${phone}`).catch(() =>
      Alert.alert('اتصال بالسائق', 'تعذّر فتح تطبيق الاتصال.'),
    );
  }, [ride]);

  if (!error && (isLoading || !ride)) {
    return (
      <ScreenShell>
        <View style={styles.loadingContainer}>
          <Ionicons name="car" size={48} color={colors.teal} style={{ marginBottom: 16 }} />
          <Text style={styles.loadingText}>جاري البحث عن السائق...</Text>
        </View>
      </ScreenShell>
    );
  }

  if (error || !ride) {
    return (
      <ScreenShell>
        <View style={styles.errorContainer}>
          <Ionicons name="warning" size={48} color={colors.red} />
          <Text style={styles.errorText}>ما قدرنا نحمّل تفاصيل المشوار</Text>
          <PrimaryButton label="إعادة المحاولة" icon="refresh" tone={colors.teal} onPress={() => refetch()} />
        </View>
      </ScreenShell>
    );
  }

  const statusConfig = {
    matching: { label: 'جاري العثور على سائق', color: colors.amber, icon: 'search' as const },
    driver_en_route: { label: 'السائق بالطريق', color: colors.blue, icon: 'car' as const },
    driver_arrived: { label: 'وصل السائق', color: colors.green, icon: 'checkmark-circle' as const },
    in_progress: { label: 'المشوار شغال', color: colors.teal, icon: 'navigate' as const },
  }[ride.status];

  return (
    <ScreenShell>
      <View style={styles.container}>
        <MapView
          style={StyleSheet.absoluteFill}
          provider={process.env.EXPO_PUBLIC_GOOGLE_MAPS_KEY ? PROVIDER_GOOGLE : PROVIDER_DEFAULT}
          initialRegion={ride.driverLocation ? {
            latitude: ride.driverLocation.latitude,
            longitude: ride.driverLocation.longitude,
            latitudeDelta: 0.02,
            longitudeDelta: 0.02,
          } : {
            latitude: 31.9539,
            longitude: 35.9106,
            latitudeDelta: 0.1,
            longitudeDelta: 0.1,
          }}
          showsUserLocation
          showsMyLocationButton={false}
          pitchEnabled
          rotateEnabled
        >
          {ride.driverLocation && (
            <Marker
              coordinate={{
                latitude: ride.driverLocation.latitude,
                longitude: ride.driverLocation.longitude,
              }}
              anchor={{ x: 0.5, y: 0.5 }}
              rotation={ride.driverLocation.heading ?? 0}
            >
              <Animated.View
                style={[
                  styles.driverMarkerPulse,
                  { transform: [{ scale: pulseAnim }] },
                ]}
              />
              <View style={styles.driverMarker}>
                <Ionicons name="car" size={24} color="#FFFFFF" />
              </View>
            </Marker>
          )}
        </MapView>

        <View style={styles.overlay}>
          <StatusPill
            label={statusConfig.label}
            tone={statusConfig.color}
            icon={statusConfig.icon}
          />

          <View style={styles.driverCard}>
            <View style={styles.driverHeader}>
              <View style={styles.driverAvatar}>
                <Text style={styles.driverAvatarText}>
                  {ride.driverName.split(' ').map(n => n[0]).join('')}
                </Text>
              </View>
              <View style={styles.driverInfo}>
                <Text style={styles.driverName}>{ride.driverName}</Text>
                <Text style={styles.driverVehicle}>{ride.vehicleModel}</Text>
                <Text style={styles.driverPlate}>{ride.licensePlate}</Text>
              </View>
              <View style={styles.driverRating}>
                <Ionicons name="star" size={16} color={colors.gold} />
                <Text style={styles.ratingText}>{ride.driverRating.toFixed(1)}</Text>
              </View>
            </View>
          </View>

          <View style={styles.metrics}>
            <MetricTile label="وقت الوصول" value={ride.eta} tone={colors.blue} />
            <MetricTile label="المسافة" value={ride.distance} tone={colors.teal} />
            <MetricTile label="الأجرة" value={ride.fare} tone={colors.gold} />
          </View>

          <PrimaryButton
            label={`اتصل بـ ${ride.driverName.split(' ')[0]}`}
            icon="call"
            tone={colors.green}
            onPress={callDriver}
          />
        </View>

        <InfoCard
          icon="shield-checkmark"
          title="المشوار قيد التسجيل"
          body="المسار وتفاصيل السائق والأوقات بتنحفظ بأمان لأغراض السلامة."
          tone={colors.green}
        />
      </View>
    </ScreenShell>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bg,
  },
  loadingText: {
    fontSize: 18,
    color: colors.ink,
    fontWeight: '600',
  },
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
    gap: spacing.md,
  },
  errorText: {
    fontSize: 16,
    color: colors.red,
    textAlign: 'center',
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'flex-end',
    padding: spacing.lg,
    gap: spacing.sm,
  },
  driverCard: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.md,
    ...shadows.lift,
  },
  driverHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  driverAvatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.teal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  driverAvatarText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '900',
  },
  driverInfo: {
    flex: 1,
  },
  driverName: {
    color: colors.ink,
    ...typography.lead,
    fontWeight: '900',
  },
  driverVehicle: {
    color: colors.muted,
    fontSize: 13,
    fontWeight: '600',
  },
  driverPlate: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '800',
    textTransform: 'uppercase',
  },
  driverRating: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: `${colors.gold}22`,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    borderRadius: radii.md,
  },
  ratingText: {
    color: colors.gold,
    fontSize: 14,
    fontWeight: '900',
  },
  metrics: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  driverMarkerPulse: {
    position: 'absolute',
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: `${colors.blue}40`,
  },
  driverMarker: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.blue,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 3,
    borderColor: '#FFFFFF',
    ...shadows.lift,
  },
});

export default LiveTrackingScreen;
