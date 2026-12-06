import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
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
      Alert.alert('بيانات ناقصة', 'أدخل المدن وتاريخاً بصيغة YYYY-MM-DD.');
      return;
    }
    if (!Number.isInteger(seatsNum) || seatsNum < 1 || seatsNum > 8 || !Number.isFinite(priceNum) || priceNum < 0) {
      Alert.alert('قيم غير صالحة', 'أدخل عدد مقاعد (1-8) وسعراً صحيحاً.');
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
        packageCapacity: acceptsPackages ? 'medium' : 'none',
        carModel: primaryCar,
        note: tripNote.trim() || undefined,
      });
      if (res.error) throw new Error(res.error);
      setShowPublishModal(false);
      await loadDriverWorkspace();
      Alert.alert('تم النشر', 'تم نشر رحلتك بنجاح وهي متاحة للركاب.');
    } catch (err) {
      Alert.alert('تعذر النشر', err instanceof Error ? err.message : 'تحقق من توثيق حساب السائق.');
    } finally {
      setPublishing(false);
    }
  }, [acceptsPackages, fromCity, loadDriverWorkspace, price, seats, toCity, tripDate, tripNote, tripTime, vehicles]);

  const handleTripLifecycle = useCallback(async (tripId: string, action: 'start' | 'complete' | 'cancel') => {
    setBusyAction(tripId);
    try {
      const res = action === 'cancel'
        ? await apiClient.post('cancellations/trips', { tripId, reason: 'Cancelled by driver from console' })
        : await apiClient.post(`trips/${encodeURIComponent(tripId)}/${action}`, {});
      if (res.error) throw new Error(res.error);
      await loadDriverWorkspace();
      Alert.alert('تم التحديث', `تم ${action === 'start' ? 'بدء' : action === 'complete' ? 'إكمال' : 'إلغاء'} الرحلة.`);
    } catch (err) {
      Alert.alert('خطأ', err instanceof Error ? err.message : 'تعذر تحديث الرحلة.');
    } finally {
      setBusyAction(null);
    }
  }, [loadDriverWorkspace]);

  const openTripBookings = useCallback(async (tripId: string) => {
    setBusyAction(tripId);
    try {
      const res = await apiClient.get<TripBookingRecord[]>(`trips/${encodeURIComponent(tripId)}/bookings`);
      setSelectedTripBookings({
        tripId,
        items: Array.isArray(res.data) ? res.data : [],
      });
    } catch {
      Alert.alert('خطأ', 'تعذر جلب حجوزات هذه الرحلة.');
    } finally {
      setBusyAction(null);
    }
  }, []);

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
      Alert.alert('خطأ', err instanceof Error ? err.message : 'تعذر تحديث الحجز.');
    } finally {
      setBusyAction(null);
    }
  }, [loadDriverWorkspace, openTripBookings, selectedTripBookings]);

  const readinessPercent = Math.round((trustCompleted / Math.max(trustTotal, 1)) * 100);
  const statusTone = driverApproved ? colors.green : readinessPercent >= 50 ? colors.amber : colors.red;

  return (
    <ScreenShell testID="driver-screen">
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.statusRow}>
          <StatusPill
            label={driverApproved ? 'سائق معتمد' : `جاهزية ${readinessPercent}%`}
            tone={statusTone}
            icon="shield-checkmark"
          />
          <StatusPill label={`${vehicles.length} مركبة`} tone={colors.teal} icon="car" />
        </View>

        <SectionHeader
          eyebrow="مركز السائق"
          title="إدارة المركبات والرحلات"
          body="سجّل مركباتك، انشر رحلات بين المحافظات، وأدر طلبات الركاب والطرود."
        />

        <View style={styles.metricRow}>
          <MetricTile label="خطوات الثقة" value={`${trustCompleted}/${trustTotal}`} tone={statusTone} />
          <MetricTile label="رحلاتي" value={String(trips.length)} tone={colors.blue} />
        </View>

        <View style={styles.actionStack}>
          <PrimaryButton
            label="نشر رحلة جديدة"
            icon="add-circle"
            tone={colors.teal}
            onPress={() => setShowPublishModal(true)}
            testID="driver-publish-ride-button"
          />
          <PrimaryButton
            label="مركز الثقة وتوثيق الرخصة"
            icon="shield"
            variant="outline"
            tone={colors.blue}
            onPress={() => navigation.navigate('TrustCenter')}
          />
        </View>

        <PremiumPanel>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.panelTitle}>مركباتي</Text>
            <PrimaryButton
              label="+ إضافة مركبة"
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
              title="لم تُضف مركبة بعد"
              body="أضف تفاصيل مركبتك ورقم اللوحة لتتمكن من قبول الركاب."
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
                  <Text style={styles.itemSub}>لوحة {v.plate_number} • {v.capacity} مقاعد</Text>
                </View>
                <StatusBadge
                  label={v.registration_status}
                  tone={v.registration_status === 'approved' ? colors.green : colors.amber}
                />
              </Pressable>
            ))
          )}
        </PremiumPanel>

        <PremiumPanel>
          <Text style={styles.panelTitle}>رحلاتي المنشورة ({trips.length})</Text>
          {trips.length === 0 ? (
            <InfoCard
              icon="navigate"
              title="لا توجد رحلات حالياً"
              body="اضغط على نشر رحلة جديدة لعرض خط سيرك أمام المسافرين."
              tone={colors.muted}
            />
          ) : (
            trips.map(t => (
              <View key={t.id} style={styles.tripCard}>
                <View style={styles.itemRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>{t.from} ← {t.to}</Text>
                    <Text style={styles.itemSub}>{t.date} • {t.time} • {t.seats} مقاعد • {t.price} JOD</Text>
                  </View>
                  <StatusBadge label={t.trip_status ?? 'open'} tone={colors.teal} />
                </View>
                <View style={styles.tripActions}>
                  <PrimaryButton label="الطلبات" variant="outline" tone={colors.blue} loading={busyAction === t.id} onPress={() => void openTripBookings(t.id)} />
                  <PrimaryButton label="بدء" variant="outline" tone={colors.teal} loading={busyAction === t.id} onPress={() => void handleTripLifecycle(t.id, 'start')} />
                  <PrimaryButton label="إنهاء" variant="outline" tone={colors.green} loading={busyAction === t.id} onPress={() => void handleTripLifecycle(t.id, 'complete')} />
                  <PrimaryButton label="إلغاء" variant="outline" tone={colors.red} loading={busyAction === t.id} onPress={() => void handleTripLifecycle(t.id, 'cancel')} />
                </View>
              </View>
            ))
          )}
        </PremiumPanel>
      </ScrollView>

      <Modal visible={showPublishModal} transparent animationType="slide" onRequestClose={() => setShowPublishModal(false)}>
        <View style={styles.modalBackdrop}>
          <ScrollView contentContainerStyle={styles.modalScroll}>
            <View style={styles.modalCard}>
              <Text style={styles.panelTitle}>نشر رحلة جديدة</Text>
              <TextInput style={styles.input} placeholder="من (مثال: Amman)" placeholderTextColor={colors.muted} value={fromCity} onChangeText={setFromCity} />
              <TextInput style={styles.input} placeholder="إلى (مثال: Aqaba)" placeholderTextColor={colors.muted} value={toCity} onChangeText={setToCity} />
              <View style={styles.rowFields}>
                <TextInput style={[styles.input, styles.half]} placeholder="YYYY-MM-DD" placeholderTextColor={colors.muted} value={tripDate} onChangeText={setTripDate} />
                <TextInput style={[styles.input, styles.half]} placeholder="09:00" placeholderTextColor={colors.muted} value={tripTime} onChangeText={setTripTime} />
              </View>
              <View style={styles.rowFields}>
                <TextInput style={[styles.input, styles.half]} placeholder="المقاعد (3)" placeholderTextColor={colors.muted} keyboardType="number-pad" value={seats} onChangeText={setSeats} />
                <TextInput style={[styles.input, styles.half]} placeholder="السعر للمقعد (JOD)" placeholderTextColor={colors.muted} keyboardType="decimal-pad" value={price} onChangeText={setPrice} />
              </View>
              <View style={styles.switchRow}>
                <Text style={styles.itemTitle}>قبول الطرود مع الرحلة</Text>
                <Switch value={acceptsPackages} onValueChange={setAcceptsPackages} />
              </View>
              <TextInput style={styles.input} placeholder="ملاحظات للركاب (اختياري)" placeholderTextColor={colors.muted} value={tripNote} onChangeText={setTripNote} />
              <View style={styles.tripActions}>
                <PrimaryButton label="إلغاء" variant="outline" onPress={() => setShowPublishModal(false)} />
                <PrimaryButton label="نشر الآن" tone={colors.teal} loading={publishing} onPress={() => void handlePublishTrip()} />
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      <Modal visible={selectedTripBookings !== null} transparent animationType="fade" onRequestClose={() => setSelectedTripBookings(null)}>
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.panelTitle}>طلبات الركاب للرحلة</Text>
            {selectedTripBookings?.items.length ? (
              selectedTripBookings.items.map(b => (
                <View key={b.booking_id} style={styles.tripCard}>
                  <Text style={styles.itemTitle}>{b.passenger_name ?? 'راكب'} ({b.seats_requested} مقعد • {b.amount} JOD)</Text>
                  <Text style={styles.itemSub}>الحالة: {b.booking_status}</Text>
                  {b.booking_status === 'pending_driver' && (
                    <View style={styles.tripActions}>
                      <PrimaryButton label="قبول" tone={colors.green} loading={busyAction === b.booking_id} onPress={() => void handleBookingDecision(b.booking_id, 'confirmed')} />
                      <PrimaryButton label="رفض" tone={colors.red} loading={busyAction === b.booking_id} onPress={() => void handleBookingDecision(b.booking_id, 'cancelled')} />
                    </View>
                  )}
                </View>
              ))
            ) : (
              <Text style={styles.itemSub}>لا توجد حجوزات حتى الآن.</Text>
            )}
            <PrimaryButton label="إغلاق" variant="outline" onPress={() => setSelectedTripBookings(null)} />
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
