import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import {
  InfoCard,
  MetricTile,
  PremiumPanel,
  PrimaryButton,
  ScreenShell,
  SectionHeader,
  StatusBadge,
  StatusPill,
} from '../components/MobilePrimitives';
import { useAuth } from '../providers/AuthProvider';
import { useLanguage } from '../contexts/LanguageContext';
import { apiClient } from '../lib/api';
import type { RootStackParamList } from '../navigation/types';
import { colors, radii, spacing } from '../theme';

type NavProp = NativeStackNavigationProp<RootStackParamList>;

interface VehicleRecord {
  id: string;
  vehicle_id: string;
  vehicle_type: string;
  plate_number: string;
  capacity: number;
  registration_status: string;
  make?: string | null;
  model?: string | null;
  year?: number | null;
}

interface DriverTripRecord {
  id: string;
  from: string;
  to: string;
  date: string;
  time: string;
  seats: number;
  price: number;
  trip_status?: string;
}

interface TripBookingRecord {
  booking_id: string;
  passenger_name?: string;
  seats_requested: number;
  booking_status: string;
  amount: number;
}

const DriverScreen = React.memo(function DriverScreen() {
  const { user } = useAuth();
  const navigation = useNavigation<NavProp>();
  const { t } = useLanguage();

  const [loading, setLoading] = useState(true);
  const [trustCompleted, setTrustCompleted] = useState(0);
  const [trustTotal, setTrustTotal] = useState(4);
  const [driverApproved, setDriverApproved] = useState(false);
  const [vehicles, setVehicles] = useState<VehicleRecord[]>([]);
  const [trips, setTrips] = useState<DriverTripRecord[]>([]);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const [fromCity, setFromCity] = useState('Amman');
  const [toCity, setToCity] = useState('Aqaba');
  const [tripDate, setTripDate] = useState(new Date(Date.now() + 86_400_000).toISOString().slice(0, 10));
  const [tripTime, setTripTime] = useState('09:00');
  const [seats, setSeats] = useState('3');
  const [price, setPrice] = useState('10');
  const [acceptsPackages, setAcceptsPackages] = useState(true);
  const [tripNote, setTripNote] = useState('');

  const [selectedTripBookings, setSelectedTripBookings] = useState<{ tripId: string; items: TripBookingRecord[] } | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadDriverWorkspace = useCallback(async () => {
    if (!user?.id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [trustRes, vehiclesRes, tripsRes] = await Promise.allSettled([
        apiClient.get<{ status?: { completedSteps?: number; totalSteps?: number; steps?: { driverDocuments?: { state?: string } } } }>('trust/status'),
        apiClient.get<{ vehicles?: VehicleRecord[] }>('vehicles'),
        apiClient.get<DriverTripRecord[]>(`trips/user/${encodeURIComponent(user.id)}`),
      ]);

      if (trustRes.status === 'fulfilled' && trustRes.value.data?.status) {
        const st = trustRes.value.data.status;
        setTrustCompleted(Number(st.completedSteps ?? 0));
        setTrustTotal(Number(st.totalSteps ?? 4));
        setDriverApproved(st.steps?.driverDocuments?.state === 'completed');
      }
      if (vehiclesRes.status === 'fulfilled' && Array.isArray(vehiclesRes.value.data?.vehicles)) {
        setVehicles(vehiclesRes.value.data.vehicles);
      }
      if (tripsRes.status === 'fulfilled' && Array.isArray(tripsRes.value.data)) {
        setTrips(tripsRes.value.data);
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadDriverWorkspace();
  }, [loadDriverWorkspace]);

  useFocusEffect(
    useCallback(() => {
      void loadDriverWorkspace();
    }, [loadDriverWorkspace]),
  );

  const handlePublishTrip = useCallback(async () => {
    const seatsNum = Number(seats);
    const priceNum = Number(price);
    if (!fromCity.trim() || !toCity.trim() || !/^\d{4}-\d{2}-\d{2}$/.test(tripDate)) {
      Alert.alert(t('driver.missingTitle'), t('driver.missingBody'));
      return;
    }
    if (!Number.isInteger(seatsNum) || seatsNum < 1 || seatsNum > 8 || !Number.isFinite(priceNum) || priceNum < 0) {
      Alert.alert(t('driver.invalidTitle'), t('driver.invalidBody'));
      return;
    }

    const primaryCar = vehicles[0]
      ? [vehicles[0].make, vehicles[0].model].filter(Boolean).join(' ') || vehicles[0].vehicle_type
      : '';

    setPublishing(true);
    try {
      const res = await apiClient.post('trips', {
        from: fromCity.trim(),
        to: toCity.trim(),
        date: tripDate.trim(),
        time: tripTime.trim(),
        seats: seatsNum,
        price: priceNum,
        acceptsPackages,
        packageCapacity: 'medium',
        carModel: primaryCar,
        note: tripNote.trim() || undefined,
      });
      if (res.error) throw new Error(res.error);
      setShowPublishModal(false);
      await loadDriverWorkspace();
      Alert.alert(t('driver.publishedTitle'), t('driver.publishedBody'));
    } catch (err) {
      Alert.alert(t('driver.publishFailedTitle'), err instanceof Error ? err.message : t('driver.publishFailedBody'));
    } finally {
      setPublishing(false);
    }
  }, [acceptsPackages, fromCity, loadDriverWorkspace, price, seats, t, toCity, tripDate, tripNote, tripTime, vehicles]);

  const runTripLifecycle = useCallback(async (tripId: string, action: 'start' | 'complete' | 'cancel') => {
    setBusyAction(tripId);
    try {
      const res = action === 'cancel'
        ? await apiClient.post('cancellations/trips', { tripId, reason: 'Cancelled by driver from console' })
        : await apiClient.post(`trips/${encodeURIComponent(tripId)}/${action}`, {});
      if (res.error) throw new Error(res.error);
      await loadDriverWorkspace();
      Alert.alert(
        t('driver.updatedTitle'),
        t(action === 'start' ? 'driver.tripStarted' : action === 'complete' ? 'driver.tripCompleted' : 'driver.tripCancelled'),
      );
    } catch (err) {
      Alert.alert(t('driver.errorTitle'), err instanceof Error ? err.message : t('driver.tripUpdateFailed'));
    } finally {
      setBusyAction(null);
    }
  }, [loadDriverWorkspace, t]);

  // Start, finish and cancel change money and passenger state, so each one asks first.
  const handleTripLifecycle = useCallback((tripId: string, action: 'start' | 'complete' | 'cancel') => {
    const copy = {
      start: { title: t('driver.confirmStartTitle'), body: t('driver.confirmStartBody'), label: t('driver.start') },
      complete: { title: t('driver.confirmCompleteTitle'), body: t('driver.confirmCompleteBody'), label: t('driver.finish') },
      cancel: { title: t('driver.confirmCancelTitle'), body: t('driver.confirmCancelBody'), label: t('driver.cancel') },
    }[action];
    Alert.alert(copy.title, copy.body, [
      { text: t('driver.keep'), style: 'cancel' },
      {
        text: copy.label,
        style: action === 'cancel' ? 'destructive' : 'default',
        onPress: () => void runTripLifecycle(tripId, action),
      },
    ]);
  }, [runTripLifecycle, t]);

  const openTripBookings = useCallback(async (tripId: string) => {
    setBusyAction(tripId);
    try {
      const res = await apiClient.get<TripBookingRecord[]>(`trips/${encodeURIComponent(tripId)}/bookings`);
      setSelectedTripBookings({
        tripId,
        items: Array.isArray(res.data) ? res.data : [],
      });
    } catch {
      Alert.alert(t('driver.errorTitle'), t('driver.loadBookingsFailed'));
    } finally {
      setBusyAction(null);
    }
  }, [t]);

  const handleBookingDecision = useCallback(async (bookingId: string, decision: 'confirmed' | 'cancelled') => {
    setBusyAction(bookingId);
    try {
      const res = await apiClient.put(`bookings/${encodeURIComponent(bookingId)}`, {
        status: decision,
        reason: decision === 'cancelled' ? 'Declined by driver' : undefined,
      });
      if (res.error) throw new Error(res.error);
      if (selectedTripBookings) {
        await openTripBookings(selectedTripBookings.tripId);
      }
      await loadDriverWorkspace();
    } catch (err) {
      Alert.alert(t('driver.errorTitle'), err instanceof Error ? err.message : t('driver.bookingUpdateFailed'));
    } finally {
      setBusyAction(null);
    }
  }, [loadDriverWorkspace, openTripBookings, selectedTripBookings, t]);

  const readinessPercent = Math.round((trustCompleted / Math.max(trustTotal, 1)) * 100);
  const statusTone = driverApproved ? colors.green : readinessPercent >= 50 ? colors.amber : colors.red;

  return (
    <ScreenShell testID="driver-screen">
      <FlatList<DriverTripRecord>
        data={trips}
        keyExtractor={(trip: DriverTripRecord) => trip.id}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <>
            <View style={styles.statusRow}>
              <StatusPill
                label={driverApproved ? t('driver.approved') : t('driver.readiness', { percent: readinessPercent })}
                tone={statusTone}
                icon="shield-checkmark"
              />
              <StatusPill label={t('driver.vehiclesCount', { count: vehicles.length })} tone={colors.teal} icon="car" />
            </View>

            <SectionHeader
              eyebrow={t('driver.eyebrow')}
              title={t('driver.title')}
              body={t('driver.body')}
            />

            <View style={styles.metricRow}>
              <MetricTile label={t('driver.trustSteps')} value={`${trustCompleted}/${trustTotal}`} tone={statusTone} />
              <MetricTile label={t('driver.myTrips')} value={String(trips.length)} tone={colors.blue} />
            </View>

            <View style={styles.actionStack}>
              <PrimaryButton
                label={t('driver.publishTrip')}
                icon="add-circle"
                tone={colors.teal}
                onPress={() => setShowPublishModal(true)}
                testID="driver-publish-ride-button"
              />
              <PrimaryButton
                label={t('driver.trustCta')}
                icon="shield"
                variant="outline"
                tone={colors.blue}
                onPress={() => navigation.navigate('TrustCenter')}
              />
            </View>

            <PremiumPanel>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.panelTitle}>{t('driver.myVehicles')}</Text>
                <PrimaryButton
                  label={t('driver.addVehicle')}
                  variant="outline"
                  tone={colors.teal}
                  onPress={() => navigation.navigate('VehicleForm', {})}
                  testID="driver-add-vehicle-btn"
                />
              </View>
              {loading ? (
                <ActivityIndicator color={colors.teal} />
              ) : vehicles.length === 0 ? (
                <InfoCard
                  icon="car-sport"
                  title={t('driver.noVehicleTitle')}
                  body={t('driver.noVehicleBody')}
                  tone={colors.amber}
                />
              ) : (
                vehicles.map(v => (
                  <Pressable
                    key={v.vehicle_id}
                    style={styles.itemRow}
                    onPress={() => navigation.navigate('VehicleForm', { vehicleId: v.vehicle_id })}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle}>
                        {[v.make, v.model].filter(Boolean).join(' ') || v.vehicle_type}
                      </Text>
                      <Text style={styles.itemSub}>{t('driver.plateLine', { plate: v.plate_number, capacity: v.capacity })}</Text>
                    </View>
                    <StatusBadge
                      label={v.registration_status}
                      tone={v.registration_status === 'approved' ? colors.green : colors.amber}
                    />
                  </Pressable>
                ))
              )}
            </PremiumPanel>

            <Text style={styles.panelTitle}>{t('driver.publishedTrips', { count: trips.length })}</Text>
          </>
        }
        ListEmptyComponent={
          <InfoCard
            icon="navigate"
            title={t('driver.noTripsTitle')}
            body={t('driver.noTripsBody')}
            tone={colors.muted}
          />
        }
        renderItem={({ item: trip }: { item: DriverTripRecord }) => (
          <View style={styles.tripCard}>
            <View style={styles.itemRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>{trip.from} ← {trip.to}</Text>
                <Text style={styles.itemSub}>{t('driver.tripLine', { date: trip.date, time: trip.time, seats: trip.seats, price: trip.price })}</Text>
              </View>
              <StatusBadge label={trip.trip_status ?? 'open'} tone={colors.teal} />
            </View>
            <View style={styles.tripActions}>
              <PrimaryButton label={t('driver.requests')} variant="outline" tone={colors.blue} loading={busyAction === trip.id} onPress={() => void openTripBookings(trip.id)} />
              <PrimaryButton label={t('driver.start')} variant="outline" tone={colors.teal} loading={busyAction === trip.id} onPress={() => handleTripLifecycle(trip.id, 'start')} />
              <PrimaryButton label={t('driver.finish')} variant="outline" tone={colors.green} loading={busyAction === trip.id} onPress={() => handleTripLifecycle(trip.id, 'complete')} />
              <PrimaryButton label={t('driver.cancel')} variant="outline" tone={colors.red} loading={busyAction === trip.id} onPress={() => handleTripLifecycle(trip.id, 'cancel')} />
            </View>
          </View>
        )}
      />

      <Modal visible={showPublishModal} transparent animationType="slide" onRequestClose={() => setShowPublishModal(false)}>
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={styles.modalScroll}>
            <View style={styles.modalCard}>
              <Text style={styles.panelTitle}>{t('driver.publishModalTitle')}</Text>
              <TextInput style={styles.input} placeholder={t('driver.fromPlaceholder')} placeholderTextColor={colors.muted} value={fromCity} onChangeText={setFromCity} />
              <TextInput style={styles.input} placeholder={t('driver.toPlaceholder')} placeholderTextColor={colors.muted} value={toCity} onChangeText={setToCity} />
              <View style={styles.rowFields}>
                <TextInput style={[styles.input, styles.half]} placeholder={t('driver.datePlaceholder')} placeholderTextColor={colors.muted} value={tripDate} onChangeText={setTripDate} />
                <TextInput style={[styles.input, styles.half]} placeholder={t('driver.timePlaceholder')} placeholderTextColor={colors.muted} value={tripTime} onChangeText={setTripTime} />
              </View>
              <View style={styles.rowFields}>
                <TextInput style={[styles.input, styles.half]} placeholder={t('driver.seatsPlaceholder')} placeholderTextColor={colors.muted} keyboardType="number-pad" value={seats} onChangeText={setSeats} />
                <TextInput style={[styles.input, styles.half]} placeholder={t('driver.pricePlaceholder')} placeholderTextColor={colors.muted} keyboardType="decimal-pad" value={price} onChangeText={setPrice} />
              </View>
              <View style={styles.switchRow}>
                <Text style={styles.itemTitle}>{t('driver.acceptPackages')}</Text>
                <Switch value={acceptsPackages} onValueChange={setAcceptsPackages} />
              </View>
              <TextInput style={styles.input} placeholder={t('driver.notePlaceholder')} placeholderTextColor={colors.muted} value={tripNote} onChangeText={setTripNote} />
              <View style={styles.tripActions}>
                <PrimaryButton label={t('driver.cancel')} variant="outline" onPress={() => setShowPublishModal(false)} />
                <PrimaryButton label={t('driver.publishNow')} tone={colors.teal} loading={publishing} onPress={() => void handlePublishTrip()} />
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      <Modal visible={selectedTripBookings !== null} transparent animationType="fade" onRequestClose={() => setSelectedTripBookings(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.panelTitle}>{t('driver.passengerRequests')}</Text>
            {selectedTripBookings?.items.length ? (
              selectedTripBookings.items.map(b => (
                <View key={b.booking_id} style={styles.tripCard}>
                  <Text style={styles.itemTitle}>{t('driver.bookingLine', { name: b.passenger_name ?? t('driver.passengerFallback'), seats: b.seats_requested, amount: b.amount })}</Text>
                  <Text style={styles.itemSub}>{t('driver.statusLine', { status: b.booking_status })}</Text>
                  {b.booking_status === 'pending_driver' && (
                    <View style={styles.tripActions}>
                      <PrimaryButton label={t('driver.accept')} tone={colors.green} loading={busyAction === b.booking_id} onPress={() => void handleBookingDecision(b.booking_id, 'confirmed')} />
                      <PrimaryButton label={t('driver.reject')} tone={colors.red} loading={busyAction === b.booking_id} onPress={() => void handleBookingDecision(b.booking_id, 'cancelled')} />
                    </View>
                  )}
                </View>
              ))
            ) : (
              <Text style={styles.itemSub}>{t('driver.noBookings')}</Text>
            )}
            <PrimaryButton label={t('driver.close')} variant="outline" onPress={() => setSelectedTripBookings(null)} />
          </View>
        </View>
      </Modal>
    </ScreenShell>
  );
});

const styles = StyleSheet.create({
  scroll: { gap: spacing.md, paddingBottom: spacing.xxl },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  metricRow: { flexDirection: 'row', gap: spacing.sm },
  actionStack: { gap: spacing.xs },
  sectionHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
  panelTitle: { fontSize: 16, fontWeight: '800', color: colors.ink, marginBottom: spacing.xs },
  itemRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.line },
  itemTitle: { fontSize: 14, fontWeight: '700', color: colors.ink },
  itemSub: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  tripCard: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.line, gap: spacing.xs },
  tripActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: 4 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.65)', justifyContent: 'center', padding: spacing.md },
  modalScroll: { flexGrow: 1, justifyContent: 'center' },
  modalCard: { backgroundColor: colors.card, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.line, padding: spacing.lg, gap: spacing.sm },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: radii.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, color: colors.ink, backgroundColor: colors.surface },
  rowFields: { flexDirection: 'row', gap: spacing.xs },
  half: { flex: 1 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
});

export default DriverScreen;
