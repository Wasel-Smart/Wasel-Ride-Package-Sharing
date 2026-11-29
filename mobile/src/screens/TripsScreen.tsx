import React, { useCallback, useEffect, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import {
  InfoCard,
  MetricTile,
  PremiumPanel,
  PrimaryButton,
  ScreenShell,
  SectionHeader,
  StateNotice,
  StatusPill,
} from '../components/MobilePrimitives';
import { useAuth } from '../providers/AuthProvider';
import { useOffline } from '../hooks/useOffline';
import { rideLifecycle, type Ride } from '../services/ride';
import { colors, spacing } from '../theme';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import type { RootStackParamList } from '../navigation/types';

const STATUS_COLOR: Record<string, string> = {
  completed:   colors.green,
  cancelled:   colors.red,
  in_progress: colors.teal,
  matched:     colors.blue,
  requested:   colors.amber,
};

// ── Trip row ─────────────────────────────────────────────────────────────────

interface TripItemProps {
  trip: Ride;
  rated: boolean;
  onRate: (trip: Ride) => void;
}

const TripItem = React.memo(function TripItem({ trip, rated, onRate }: TripItemProps) {
  return (
    <View style={styles.tripItem}>
      <StateNotice
        icon={
          trip.status === 'completed' ? 'checkmark-circle' :
          trip.status === 'cancelled' ? 'close-circle' : 'car-sport'
        }
        title={`${trip.origin.address} → ${trip.destination.address}`}
        body={`${trip.status.replace('_', ' ')}${trip.fare !== null ? ` · ${trip.fare} JOD` : ''} · ${new Date(trip.requestedAt).toLocaleDateString()}${trip.rating != null ? ` · ⭐ ${trip.rating}` : ''}`}
        tone={STATUS_COLOR[trip.status] ?? colors.muted}
      />
      {trip.status === 'completed' && !rated ? (
        <PrimaryButton
          label="قيّم هذا المشوار"
          icon="star"
          tone={colors.gold}
          onPress={() => onRate(trip)}
          testID={`rate-trip-button-${trip.id}`}
        />
      ) : null}
    </View>
  );
});

// ── Main screen ───────────────────────────────────────────────────────────────

const TripsScreen = React.memo(function TripsScreen() {
  const { user }     = useAuth();
  const { isOnline } = useOffline();
  const navigation   = useNavigation<NativeStackNavigationProp<RootStackParamList>>();

  const [trips,      setTrips]      = useState<Ride[]>([]);
  const [loading,    setLoading]    = useState(false);
  const [activeRide, setActiveRide] = useState<Ride | null>(null);
  const [ratedIds,   setRatedIds]   = useState<Set<string>>(new Set());

  const loadTrips = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [history, active] = await Promise.all([
        rideLifecycle.getRideHistory(20),
        rideLifecycle.getActiveRide(),
      ]);
      setTrips(history);
      setActiveRide(active);
      const completed = history.filter(t => t.status === 'completed');
      const eligibility = await Promise.all(
        completed.map(t => rideLifecycle.canRateRide(t.id).then(can => [t.id, can] as const)),
      );
      setRatedIds(new Set(eligibility.filter(([, can]) => !can).map(([id]) => id)));
    } catch {
      setRatedIds(new Set());
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => { void loadTrips(); }, [loadTrips]);

  const handleCancel = useCallback(async () => {
    if (!activeRide) return;
    await rideLifecycle.cancelRide(activeRide.id, 'User cancelled from mobile');
    setActiveRide(null);
    await loadTrips();
  }, [activeRide, loadTrips]);

  const handleRate = useCallback((trip: Ride) => {
    navigation.navigate('RateRide', {
      rideId:     trip.id,
      driverName: trip.driverName ?? 'سائقك',
      driverId:   trip.driverId,
      tripId:     trip.tripId,
    });
  }, [navigation]);

  const completedCount = trips.filter(t => t.status === 'completed').length;
  const totalFare      = trips.filter(t => t.fare !== null).reduce((s, t) => s + (t.fare ?? 0), 0);

  // ── Static list sections ──────────────────────────────────────────────────

  const ListHeader = (
    <View style={styles.listHeader}>
      <View style={styles.statusRow}>
        <StatusPill label={isOnline ? 'بيانات مباشرة' : 'مشاوير محفوظة'} tone={isOnline ? colors.green : colors.amber} icon={isOnline ? 'cloud-done' : 'cloud-offline'} />
        <StatusPill label={loading ? 'جاري التحميل...' : `${trips.length} مشاوير`} tone={colors.teal} icon="time" />
      </View>

      <SectionHeader eyebrow="مشاويري" title="سجل مشاويرك" body="المشاوير المكتملة والنشطة والملغاة بتظهر هون." />

      <View style={styles.metrics}>
        <MetricTile label="المكتملة"    value={String(completedCount)} tone={colors.green} />
        <MetricTile label="كل المشاوير" value={String(trips.length)}   tone={colors.teal}  />
        <MetricTile label="المدفوع JOD" value={totalFare.toFixed(1)}   tone={colors.gold}  />
      </View>

      {activeRide ? (
        <>
          <SectionHeader
            eyebrow="مشوار نشط"
            title={`${activeRide.origin.address} → ${activeRide.destination.address}`}
            body={`الحالة: ${activeRide.status} · ${activeRide.seats ?? 1} مقاعد`}
          />
          <PremiumPanel tone="dark">
            <StateNotice
              icon="car-sport"
              title="المشوار شغال"
              body={`من ${activeRide.origin.address} إلى ${activeRide.destination.address}`}
              tone={STATUS_COLOR[activeRide.status] ?? colors.teal}
            />
          </PremiumPanel>
          <PrimaryButton
            label="إلغاء المشوار النشط"
            icon="close-circle"
            tone={colors.red}
            onPress={handleCancel}
            testID="cancel-ride-button"
          />
        </>
      ) : null}

      {!user ? (
        <StateNotice icon="person" title="سجّل دخولك لتشوف مشاويرك" body="سجل مشاويرك بظهر هون بعد تسجيل الدخول." tone={colors.amber} />
      ) : loading ? (
        <StateNotice icon="time" title="جاري تحميل المشاوير" body="بنحمّل سجل مشاويرك..." loading tone={colors.blue} />
      ) : trips.length === 0 ? (
        <StateNotice icon="car-outline" title="لسه ما في مشاوير" body="احجز أول مشوار وبظهر هون." tone={colors.muted} />
      ) : null}
    </View>
  );

  const ListFooter = (
    <View style={styles.listFooter}>
      <PrimaryButton label="حدّث المشاوير" icon="refresh" tone={colors.blue} onPress={loadTrips} testID="refresh-trips-button" />
      <InfoCard icon="shield-checkmark" title="وصول بدون إنترنت" body="سجل مشاويرك الأخيرة محفوظ محلياً ومتاح حتى بدون اتصال." tone={colors.green} />
    </View>
  );

  return (
    <ScreenShell testID="trips-screen">
      <FlatList
        data={trips}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={ListHeader}
        ListFooterComponent={ListFooter}
        ListEmptyComponent={null}
        renderItem={({ item }) => (
          <TripItem trip={item} rated={ratedIds.has(item.id)} onRate={handleRate} />
        )}
        initialNumToRender={10}
        maxToRenderPerBatch={10}
        windowSize={5}
        removeClippedSubviews
      />
    </ScreenShell>
  );
});

const styles = StyleSheet.create({
  scroll:     { gap: spacing.lg, paddingBottom: spacing.xxl },
  listHeader: { gap: spacing.lg },
  listFooter: { gap: spacing.lg, marginTop: spacing.lg },
  statusRow:  { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'space-between' },
  metrics:    { flexDirection: 'row', gap: spacing.sm },
  tripItem:   { gap: spacing.sm },
});

export default TripsScreen;
