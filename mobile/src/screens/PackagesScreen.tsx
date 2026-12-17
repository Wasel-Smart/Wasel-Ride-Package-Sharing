import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';

import {
  InfoCard,
  PremiumPanel,
  PrimaryButton,
  RoutePreview,
  ScreenShell,
  SectionHeader,
  StateNotice,
  StatusBadge,
  StatusPill,
} from '../components/MobilePrimitives';
import { useOffline } from '../hooks/useOffline';
import { apiClient } from '../lib/api';
import { useAuth } from '../providers/AuthProvider';
import { offlineService } from '../services/offline';
import { colors, radii, spacing } from '../theme';
import { validatePackageRequest } from '../utils/mobileValidation';

type PackageTab = 'send' | 'track' | 'carrier' | 'routes';

interface PackageItem {
  id: string;
  package_id: string;
  tracking_number: string;
  origin_name: string;
  destination_name: string;
  status: string;
  fee_amount: number;
  weight_kg: number;
  escrow_status?: string;
}

interface PackageRoute {
  route_id: string;
  origin_city: string;
  destination_city: string;
  departure_time: string;
  available_weight_kg: number;
  available_slots: number;
  accepted_sizes: string[];
  conditions?: string | null;
  price_per_kg_jod?: number | null;
}

const PackagesScreen = React.memo(function PackagesScreen() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const { isOnline, queueSize } = useOffline();
  const [tab, setTab] = useState<PackageTab>('send');

  const [pickup, setPickup] = useState('عمّان');
  const [dropoff, setDropoff] = useState('إربد');
  const [weight, setWeight] = useState('2');
  const [size, setSize] = useState<'small' | 'medium' | 'large'>('medium');
  const [receiverName, setReceiverName] = useState('');
  const [receiverPhone, setReceiverPhone] = useState('');
  const [declaredValue, setDeclaredValue] = useState('25');
  const [fragile, setFragile] = useState(false);
  const [note, setNote] = useState('طرد صغير');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [quoteFee, setQuoteFee] = useState<number | null>(null);

  const [myPackages, setMyPackages] = useState<PackageItem[]>([]);
  const [carrierPackages, setCarrierPackages] = useState<PackageItem[]>([]);
  const [loadingLists, setLoadingLists] = useState(false);
  const [otpInputs, setOtpInputs] = useState<Record<string, string>>({});
  const [routeFrom, setRouteFrom] = useState('عمّان');
  const [routeTo, setRouteTo] = useState('إربد');
  const [routes, setRoutes] = useState<PackageRoute[]>([]);
  const [loadingRoutes, setLoadingRoutes] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  const validation = useMemo(
    () => validatePackageRequest(pickup, dropoff, weight),
    [dropoff, pickup, weight],
  );
  const canSubmit = validation.valid;

  const refreshLists = useCallback(async () => {
    if (!user?.id || !isOnline) return;
    setLoadingLists(true);
    try {
      const [senderRes, carrierRes] = await Promise.allSettled([
        apiClient.get<PackageItem[]>(`packages/sender/${encodeURIComponent(user.id)}`),
        apiClient.get<PackageItem[]>(`packages/carrier/${encodeURIComponent(user.id)}`),
      ]);
      if (senderRes.status === 'fulfilled' && Array.isArray(senderRes.value.data)) {
        setMyPackages(senderRes.value.data);
      }
      if (carrierRes.status === 'fulfilled' && Array.isArray(carrierRes.value.data)) {
        setCarrierPackages(carrierRes.value.data);
      }
    } finally {
      setLoadingLists(false);
    }
  }, [isOnline, user?.id]);

  useEffect(() => {
    void refreshLists();
  }, [refreshLists]);

  const refreshRoutes = useCallback(async () => {
    if (!isOnline || !routeFrom.trim() || !routeTo.trim()) return;
    setLoadingRoutes(true);
    setRouteError(null);
    try {
      const query = `package-routes?from=${encodeURIComponent(routeFrom.trim())}&to=${encodeURIComponent(routeTo.trim())}&limit=20`;
      const response = await apiClient.get<PackageRoute[] | { routes?: PackageRoute[] }>(query);
      if (response.error) throw new Error(response.error);
      const data = response.data;
      setRoutes(Array.isArray(data) ? data : data?.routes ?? []);
    } catch (err) {
      setRouteError(err instanceof Error ? err.message : 'تعذّر تحميل المسارات');
    } finally {
      setLoadingRoutes(false);
    }
  }, [isOnline, routeFrom, routeTo]);

  useEffect(() => {
    if (tab === 'routes') void refreshRoutes();
  }, [refreshRoutes, tab]);

  useEffect(() => {
    const w = Number(weight);
    if (!isOnline || !Number.isFinite(w) || w <= 0) {
      setQuoteFee(null);
      return;
    }
    apiClient
      .post<{ price?: number }>('trips/calculate-price', { type: 'package', weight: w })
      .then(res => {
        if (typeof res.data?.price === 'number') setQuoteFee(res.data.price);
      })
      .catch(() => undefined);
  }, [isOnline, weight]);

  const createPackageRequest = useCallback(async () => {
    const latestValidation = validatePackageRequest(pickup, dropoff, weight);
    if (!latestValidation.valid) {
      Alert.alert('راجع تفاصيل الطرد', latestValidation.message);
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        origin_name: pickup.trim(),
        destination_name: dropoff.trim(),
        weight: Number(weight),
        weightKg: Number(weight),
        size,
        receiver_name: receiverName.trim() || undefined,
        receiver_phone: receiverPhone.trim() || undefined,
        declared_value: Number(declaredValue) || 0,
        fragile,
        description: note.trim(),
        note: note.trim(),
      };

      if (!isOnline) {
        await offlineService.queueOfflineAction({
          type: 'PACKAGE_REQUEST',
          payload,
        });
        const offlineMsg = 'طلب الطرد انحفظ بدون إنترنت وسيتم رفعه تلقائياً.';
        setResult(offlineMsg);
        Alert.alert('تم الحفظ', offlineMsg);
        return;
      }

      const res = await apiClient.post<{
        package?: PackageItem;
        pickup_verification_code?: string;
        delivery_verification_code?: string;
      }>('packages', payload);

      if (res.error || !res.data?.package) {
        throw new Error(res.error ?? 'تعذّر إنشاء الطرد');
      }

      const pkg = res.data.package;
      if (user?.id && pkg.fee_amount > 0) {
        await apiClient.post(`wallet/${encodeURIComponent(user.id)}/pay`, {
          amount: pkg.fee_amount,
          referenceType: 'package_delivery',
          referenceId: pkg.package_id || pkg.id,
        }).catch(() => undefined);
      }

      const summary = `التتبع: ${pkg.tracking_number} • كود الاستلام: ${res.data.pickup_verification_code ?? '—'} • كود التسليم: ${res.data.delivery_verification_code ?? '—'}`;
      setResult(summary);
      Alert.alert('تم إنشاء الطرد', summary);
      await refreshLists();
    } catch (err) {
      Alert.alert('خطأ', err instanceof Error ? err.message : 'تعذّر إرسال الطرد.');
    } finally {
      setSubmitting(false);
    }
  }, [declaredValue, dropoff, fragile, isOnline, note, pickup, receiverName, receiverPhone, refreshLists, size, user?.id, weight]);

  const handleCarrierOtp = useCallback(async (pkgId: string, action: 'verify-pickup' | 'verify-delivery') => {
    const code = (otpInputs[pkgId] ?? '').trim();
    if (!/^\d{6}$/.test(code)) {
      Alert.alert('رمز غير صالح', 'أدخل رمز التحقق المكوّن من 6 أرقام.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiClient.post(`packages/${encodeURIComponent(pkgId)}/${action}`, { code });
      if (res.error) throw new Error(res.error);
      Alert.alert('تم التحقق', action === 'verify-pickup' ? 'تم تأكيد استلام الطرد بنجاح.' : 'تم تأكيد التسليم النهائي بنجاح.');
      await refreshLists();
    } catch (err) {
      Alert.alert('فشل التحقق', err instanceof Error ? err.message : 'تأكد من صحة الرمز.');
    } finally {
      setSubmitting(false);
    }
  }, [otpInputs, refreshLists]);

  return (
    <ScreenShell
      footer={
        tab === 'send' ? (
          <PrimaryButton
            disabled={!canSubmit || submitting}
            icon="cube"
            label={isOnline ? (quoteFee ? `إرسال طرد (${quoteFee.toFixed(2)} JOD)` : 'أنشئ طلب طرد') : 'احفظ الطلب بدون إنترنت'}
            loading={submitting}
            tone={colors.blue}
            onPress={() => void createPackageRequest()}
            testID="submit-package-button"
          />
        ) : undefined
      }
      testID="packages-screen"
    >
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.statusRow}>
          <StatusPill
            label={isOnline ? 'متصل بالضمان المالي' : 'عهدة بدون إنترنت'}
            tone={isOnline ? colors.green : colors.amber}
            icon={isOnline ? 'cloud-upload' : 'archive'}
          />
          <StatusPill label={`${queueSize} بالانتظار`} tone={queueSize ? colors.amber : colors.teal} />
        </View>

        <View style={styles.tabRow}>
          {([
            ['send', 'إرسال طرد'],
            ['track', `طرودي (${myPackages.length})`],
            ['carrier', `توصيل (${carrierPackages.length})`],
            ['routes', 'مسارات'],
          ] as const).map(([key, label]) => {
            const active = tab === key;
            return (
              <Pressable key={key} onPress={() => setTab(key)} style={[styles.tabBtn, active && styles.tabBtnActive]}>
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>

        {tab === 'send' && (
          <>
            <SectionHeader
              eyebrow="شحن الطرود"
              title="أرسل طرداً مع رمز تسليم مؤمّن"
              body="يحصل المرسل والمستلم على رمز تحقق من 6 أرقام لضمان التسليم الآمن."
            />

            <RoutePreview from={pickup} to={dropoff} eta={quoteFee ? `${quoteFee.toFixed(2)} JOD` : '—'} distance="—" />

            <PremiumPanel>
              <TextInput testID="package-pickup-input" style={styles.input} value={pickup} onChangeText={setPickup} placeholder="مدينة الاستلام" placeholderTextColor={colors.muted} />
              <TextInput testID="package-dropoff-input" style={styles.input} value={dropoff} onChangeText={setDropoff} placeholder="مدينة التسليم" placeholderTextColor={colors.muted} />
              <View style={styles.rowFields}>
                <TextInput testID="package-weight-input" style={[styles.input, styles.half]} value={weight} onChangeText={setWeight} keyboardType="decimal-pad" placeholder="الوزن (كغ)" placeholderTextColor={colors.muted} />
                <TextInput style={[styles.input, styles.half]} value={declaredValue} onChangeText={setDeclaredValue} keyboardType="decimal-pad" placeholder="القيمة (JOD)" placeholderTextColor={colors.muted} />
              </View>
              <View style={styles.tabRow}>
                {(['small', 'medium', 'large'] as const).map(sz => (
                  <Pressable key={sz} onPress={() => setSize(sz)} style={[styles.tabBtn, size === sz && styles.tabBtnActive]}>
                    <Text style={[styles.tabText, size === sz && styles.tabTextActive]}>{sz}</Text>
                  </Pressable>
                ))}
              </View>
              <TextInput style={styles.input} value={receiverName} onChangeText={setReceiverName} placeholder="اسم المستلم (اختياري)" placeholderTextColor={colors.muted} />
              <TextInput style={styles.input} value={receiverPhone} onChangeText={setReceiverPhone} keyboardType="phone-pad" placeholder="هاتف المستلم (+962...)" placeholderTextColor={colors.muted} />
              <TextInput style={styles.input} value={note} onChangeText={setNote} placeholder="وصف المحتوى" placeholderTextColor={colors.muted} />
              <View style={styles.switchRow}>
                <Text style={styles.switchLabel}>محتوى قابل للكسر</Text>
                <Switch value={fragile} onValueChange={setFragile} />
              </View>
            </PremiumPanel>

            {result ? (
              <StateNotice testID="package-request-result" icon="checkmark-circle" title="تم التسجيل" body={result} tone={colors.green} />
            ) : null}
          </>
        )}

        {tab === 'track' && (
          <PremiumPanel>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.panelHeading}>الطرود المرسلة</Text>
              <PrimaryButton label="تحديث" variant="outline" onPress={() => void refreshLists()} />
            </View>
            {loadingLists ? (
              <ActivityIndicator color={colors.teal} />
            ) : myPackages.length === 0 ? (
              <InfoCard icon="cube" title="لا توجد طرود مرسلة" body="أنشئ طلباً جديداً من تبويب إرسال طرد." tone={colors.muted} />
            ) : (
              myPackages.map(p => (
                <View key={p.package_id || p.id} style={styles.pkgCard}>
                  <View style={styles.sectionHeaderRow}>
                    <Text style={styles.pkgTitle}>{p.origin_name} ← {p.destination_name}</Text>
                    <StatusBadge label={p.status} tone={p.status === 'delivered' ? colors.green : colors.blue} />
                  </View>
                  <Text style={styles.pkgMeta}>{p.tracking_number} • {p.weight_kg} كغ • {Number(p.fee_amount ?? 0).toFixed(2)} JOD</Text>
                </View>
              ))
            )}
          </PremiumPanel>
        )}

        {tab === 'carrier' && (
          <PremiumPanel>
            <View style={styles.sectionHeaderRow}>
              <Text style={styles.panelHeading}>طرود بمسؤوليتك</Text>
              <PrimaryButton label="تحديث" variant="outline" onPress={() => void refreshLists()} />
            </View>
            {loadingLists ? (
              <ActivityIndicator color={colors.teal} />
            ) : carrierPackages.length === 0 ? (
              <InfoCard icon="car" title="لا توجد طرود مسندة" body="عند قبول نقل طرد مع رحلتك سيظهر هنا للتحقق برمز OTP." tone={colors.muted} />
            ) : (
              carrierPackages.map(p => {
                const pkgId = p.package_id || p.id;
                return (
                  <View key={pkgId} style={styles.pkgCard}>
                    <View style={styles.sectionHeaderRow}>
                      <Text style={styles.pkgTitle}>{p.origin_name} ← {p.destination_name}</Text>
                      <StatusBadge label={p.status} tone={colors.teal} />
                    </View>
                    <Text style={styles.pkgMeta}>{p.tracking_number}</Text>
                    {p.status !== 'delivered' && (
                      <View style={styles.otpRow}>
                        <TextInput
                          style={[styles.input, { flex: 1 }]}
                          placeholder="أدخل رمز OTP (6 أرقام)"
                          placeholderTextColor={colors.muted}
                          keyboardType="number-pad"
                          maxLength={6}
                          value={otpInputs[pkgId] ?? ''}
                          onChangeText={(val: string) => setOtpInputs(prev => ({ ...prev, [pkgId]: val }))}
                        />
                        <PrimaryButton
                          label={p.status === 'in_transit' ? 'تأكيد التسليم' : 'تأكيد الاستلام'}
                          tone={colors.teal}
                          loading={submitting}
                          onPress={() => void handleCarrierOtp(pkgId, p.status === 'in_transit' ? 'verify-delivery' : 'verify-pickup')}
                        />
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </PremiumPanel>
        )}

        {tab === 'routes' && (
          <PremiumPanel>
            <SectionHeader
              eyebrow="سوق المسارات"
              title="مسارات مفتوحة بين المدن"
              body="ابحث عن سائق يقبل طرودك على مسارك أو انشر مسارك كسائق."
            />
            <View style={styles.rowFields}>
              <TextInput style={[styles.input, styles.half]} value={routeFrom} onChangeText={setRouteFrom} placeholder="من" placeholderTextColor={colors.muted} />
              <TextInput style={[styles.input, styles.half]} value={routeTo} onChangeText={setRouteTo} placeholder="إلى" placeholderTextColor={colors.muted} />
            </View>
            <PrimaryButton label={loadingRoutes ? 'جارٍ البحث…' : 'ابحث عن مسار'} tone={colors.blue} loading={loadingRoutes} onPress={() => void refreshRoutes()} />
            {routeError ? <StateNotice icon="alert-circle" title="تعذّر تحميل المسارات" body={routeError} tone={colors.amber} /> : null}
            {!loadingRoutes && !routeError && routes.length === 0 ? (
              <InfoCard icon="map" title="لا توجد مسارات متاحة" body="جرّب ممرّاً آخر أو عد لاحقاً." tone={colors.muted} />
            ) : null}
            {routes.map(route => (
              <Pressable key={route.route_id} style={styles.routeCard} onPress={() => { setPickup(route.origin_city); setDropoff(route.destination_city); setTab('send'); }}>
                <View style={styles.sectionHeaderRow}>
                  <Text style={styles.pkgTitle}>{route.origin_city} ← {route.destination_city}</Text>
                  <StatusBadge label={`${route.available_slots} خانات`} tone={colors.teal} />
                </View>
                <Text style={styles.pkgMeta}>{new Date(route.departure_time).toLocaleString('ar-JO')} • {route.available_weight_kg} كغ</Text>
                <Text style={styles.pkgMeta}>{route.accepted_sizes.join(' • ')}{route.price_per_kg_jod !== null && route.price_per_kg_jod !== undefined ? ` • ${route.price_per_kg_jod.toFixed(2)} JOD/كغ` : ''}</Text>
                {route.conditions ? <Text style={styles.routeConditions}>{route.conditions}</Text> : null}
              </Pressable>
            ))}
          </PremiumPanel>
        )}
      </ScrollView>
    </ScreenShell>
  );
});

const styles = StyleSheet.create({
  scroll: { gap: spacing.md, paddingBottom: spacing.xxl },
  statusRow: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
  tabRow: { flexDirection: 'row', gap: spacing.xs },
  tabBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  tabBtnActive: { borderColor: colors.blue, backgroundColor: `${colors.blue}20` },
  tabText: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  tabTextActive: { color: colors.blue },
  input: {
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    color: colors.ink,
    backgroundColor: colors.surface,
    marginBottom: spacing.xs,
  },
  rowFields: { flexDirection: 'row', gap: spacing.xs },
  half: { flex: 1 },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 },
  switchLabel: { color: colors.ink, fontSize: 14, fontWeight: '600' },
  sectionHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  panelHeading: { fontSize: 16, fontWeight: '800', color: colors.ink },
  pkgCard: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.line, gap: 6 },
  pkgTitle: { fontSize: 14, fontWeight: '700', color: colors.ink },
  pkgMeta: { fontSize: 12, color: colors.textMuted },
  otpRow: { flexDirection: 'row', gap: spacing.xs, alignItems: 'center', marginTop: 4 },
  routeCard: { paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.line, gap: 5 },
  routeConditions: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
});

export default PackagesScreen;
