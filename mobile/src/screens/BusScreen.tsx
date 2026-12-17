import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, View } from 'react-native';
import {
  InfoCard,
  MetricTile,
  PremiumPanel,
  PrimaryButton,
  RoutePreview,
  ScreenShell,
  SectionHeader,
  StateNotice,
  StatusPill,
} from '../components/MobilePrimitives';
import { useLanguage } from '../contexts/LanguageContext';
import { useOffline } from '../hooks/useOffline';
import { apiClient } from '../lib/api';
import { offlineService } from '../services/offline';
import { busService } from '../services/busService';
import { createOfflineAction } from '../utils/offlineQueue';
import { colors, radii, spacing } from '../theme';

interface BusRoute {
  id: string;
  from: string;
  to: string;
  departure: string;
  seats: number;
  priceJod: number;
  operator: string;
  arrivalEstimate?: string;
  routeCode?: string;
}

const CACHE_KEY = 'bus_routes_v1';
const CACHE_TTL = 10 * 60 * 1000; // 10 minutes

const FALLBACK_ROUTES: BusRoute[] = [
  { id: 'f1', from: 'عمّان', to: 'إربد', departure: '08:00', seats: 12, priceJod: 2.5, operator: 'JETT', arrivalEstimate: '09:30', routeCode: 'JT-001' },
  { id: 'f2', from: 'عمّان', to: 'العقبة', departure: '07:30', seats: 8, priceJod: 7.0, operator: 'JETT', arrivalEstimate: '11:15', routeCode: 'JT-002' },
  { id: 'f3', from: 'عمّان', to: 'الزرقاء', departure: '09:15', seats: 20, priceJod: 1.0, operator: 'Hijazi', arrivalEstimate: '10:00', routeCode: 'HJ-010' },
  { id: 'f4', from: 'عمّان', to: 'مادبا', departure: '10:00', seats: 15, priceJod: 1.5, operator: 'Hijazi', arrivalEstimate: '10:45', routeCode: 'HJ-011' },
  { id: 'f5', from: 'عمّان', to: 'البتراء', departure: '06:30', seats: 30, priceJod: 9.0, operator: 'JETT', arrivalEstimate: '10:00', routeCode: 'JT-050' },
  { id: 'f6', from: 'إربد', to: 'عمّان', departure: '12:00', seats: 18, priceJod: 2.5, operator: 'JETT', arrivalEstimate: '13:30', routeCode: 'JT-003' },
  { id: 'f7', from: 'العقبة', to: 'عمّان', departure: '14:00', seats: 6, priceJod: 7.0, operator: 'JETT', arrivalEstimate: '17:45', routeCode: 'JT-004' },
  { id: 'f8', from: 'عمّان', to: 'السلط', departure: '11:30', seats: 22, priceJod: 1.2, operator: 'Hijazi', arrivalEstimate: '12:15', routeCode: 'HJ-020' },
];

type FetchState = 'idle' | 'loading' | 'success' | 'error' | 'cached';

async function fetchBusRoutes(): Promise<BusRoute[]> {
  const routes = await busService.searchRoutes();
  return routes.map((row): BusRoute => ({
    id: row.routeId,
    from: row.origin,
    to: row.destination,
    departure: row.departureTime,
    seats: row.availableSeats,
    priceJod: row.price,
    operator: row.operator,
    arrivalEstimate: row.arrivalTime,
    routeCode: row.routeId,
  }));
}

const BusScreen = React.memo(function BusScreen() {
  const { t } = useLanguage();
  const { isOnline, queueSize } = useOffline();
  const [routes, setRoutes] = useState<BusRoute[]>([]);
  const [fetchState, setFetchState] = useState<FetchState>('idle');
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [selectedRoute, setSelectedRoute] = useState<BusRoute | null>(null);
  const [booking, setBooking] = useState(false);
  const [booked, setBooked] = useState<string | null>(null);

  const loadRoutes = useCallback(async (forceRefresh = false) => {
    setFetchError(null);

    // Try cache first unless forcing refresh
    if (!forceRefresh) {
      const cached = await offlineService.getCachedData<BusRoute[]>(CACHE_KEY);
      if (cached && cached.length > 0) {
        setRoutes(cached);
        setFetchState('cached');
        return;
      }
    }

    if (!isOnline) {
      // Offline and no cache → use fallback
      setRoutes(FALLBACK_ROUTES);
      setFetchState('cached');
      return;
    }

    setFetchState('loading');
    try {
      const live = await fetchBusRoutes();
      setRoutes(live);
      setFetchState('success');
      await offlineService.cacheData(CACHE_KEY, live, CACHE_TTL);
    } catch (err) {
      // Fall back to cache or fallback data
      const cached = await offlineService.getCachedData<BusRoute[]>(CACHE_KEY);
      if (cached && cached.length > 0) {
        setRoutes(cached);
        setFetchState('cached');
      } else {
        setRoutes(FALLBACK_ROUTES);
        setFetchState('error');
        setFetchError(err instanceof Error ? err.message : 'ما قدرنا نحمّل خطوط الباصات. بنعرض بيانات تجريبية.');
      }
    }
  }, [isOnline]);

  useEffect(() => {
    void loadRoutes();
  }, [loadRoutes]);

  const filtered = routes.filter(
    r =>
      r.from.toLowerCase().includes(search.toLowerCase()) ||
      r.to.toLowerCase().includes(search.toLowerCase()) ||
      r.operator.toLowerCase().includes(search.toLowerCase()) ||
      (r.routeCode ?? '').toLowerCase().includes(search.toLowerCase()),
  );

  const bookRoute = useCallback(async (route: BusRoute) => {
    setBooking(true);
    try {
      const bookingPayload = {
        routeId: route.id,
        travelDate: new Date().toISOString().slice(0, 10),
        seats: 1,
        departureTime: route.departure,
      };
      if (!isOnline) {
        await offlineService.queueOfflineAction(
          createOfflineAction({
            type: 'BUS_BOOKING',
            payload: bookingPayload,
          }),
        );
        setBooked(route.id);
        setSelectedRoute(null);
        return;
      }

      const result = await busService.bookRoute(bookingPayload);
      setBooked(result.ticketCode || result.bookingId || route.id);
      setSelectedRoute(null);
    } catch {
      const res = await apiClient.post<{ ticketCode?: string; bookingId?: string }>('bus/bookings', {
        routeId: route.id,
        travelDate: new Date().toISOString().slice(0, 10),
        seats: 1,
        departureTime: route.departure,
      });
      if (!res.error && res.data) {
        setBooked(res.data.ticketCode || res.data.bookingId || route.id);
        setSelectedRoute(null);
      }
    } finally {
      setBooking(false);
    }
  }, [isOnline]);

  const statusLabel =
    fetchState === 'loading' ? t('busScreen.loadingLabel') :
    fetchState === 'success' ? t('busScreen.liveLabel') :
    fetchState === 'cached' ? t('busScreen.cachedLabel') :
    fetchState === 'error' ? t('busScreen.errorLabel') : t('busScreen.loadingLabel');

  const statusTone =
    fetchState === 'loading' ? colors.blue :
    fetchState === 'success' ? colors.green :
    fetchState === 'cached' ? colors.amber :
    colors.red;

  return (
    <ScreenShell testID="bus-screen">
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <View style={styles.statusRow}>
          <StatusPill
            label={statusLabel}
            tone={statusTone}
            icon={fetchState === 'loading' ? 'cloud-download' : fetchState === 'success' ? 'bus' : 'archive'}
          />
          <StatusPill
            label={t('busScreen.countLabel').replace('{count}', String(filtered.length))}
            tone={colors.teal}
            icon="map"
          />
        </View>

        <SectionHeader
          eyebrow={t('busScreen.eyebrow')}
          title={t('busScreen.title')}
          body={t('busScreen.body')}
        />

        <View style={styles.metrics}>
          <MetricTile label="الخطوط" value={String(routes.length)} tone={colors.teal} />
          <MetricTile label="بالانتظار" value={String(queueSize)} tone={queueSize ? colors.amber : colors.green} />
          <MetricTile label="العملة" value="JOD" tone={colors.gold} />
        </View>

        {fetchState === 'loading' ? (
          <StateNotice
            icon="cloud-download"
            title="جاري جلب المواعيد المباشرة"
            body="بنحمّل خطوط الباصات من مشغلين أردنيين موثوقين..."
            loading
            tone={colors.blue}
          />
        ) : null}

        {fetchState === 'error' ? (
          <StateNotice
            icon="warning"
            title="ما قدرنا نحمّل الخطوط المباشرة"
            body={fetchError ?? 'بنعرض خطوط تجريبية. حدّث لما تكون متصل.'}
            tone={colors.amber}
            testID="bus-fetch-error"
          />
        ) : null}

        <View style={styles.searchRow}>
          <PremiumPanel style={styles.searchPanel}>
            <TextInput
              placeholder={t('busScreen.searchPlaceholder')}
              placeholderTextColor={colors.muted}
              style={styles.input}
              value={search}
              onChangeText={setSearch}
              autoCapitalize="words"
              testID="bus-search-input"
            />
          </PremiumPanel>
          <PrimaryButton
            label=""
            icon="refresh"
            tone={isOnline ? colors.blue : colors.muted}
            disabled={!isOnline || fetchState === 'loading'}
            onPress={() => loadRoutes(true)}
            testID="bus-refresh-button"
          />
        </View>

        {booked ? (
          <StateNotice
            icon="checkmark-circle"
            title={t('busScreen.confirmedTitle')}
            body={t('busScreen.confirmedBody')}
            tone={colors.green}
            testID="bus-booking-confirmed"
          />
        ) : null}

        {selectedRoute ? (
          <PremiumPanel tone="dark">
            <SectionHeader
              eyebrow={`${selectedRoute.operator} · ${selectedRoute.routeCode ?? ''}`}
              title={`${selectedRoute.from} → ${selectedRoute.to}`}
              body={`المغادرة ${selectedRoute.departure}${selectedRoute.arrivalEstimate ? ` · الوصول تقريباً ${selectedRoute.arrivalEstimate}` : ''} · ${selectedRoute.seats} مقاعد · ${selectedRoute.priceJod} JOD`}
              tone="dark"
            />
            <View style={styles.bookRow}>
              <PrimaryButton
                label={booking ? t('busScreen.loadingLabel') : t('busScreen.confirmButton')}
                icon="checkmark"
                tone={colors.teal}
                loading={booking}
                onPress={() => void bookRoute(selectedRoute)}
                testID="confirm-bus-booking"
              />
              <PrimaryButton
                label={t('busScreen.cancelButton')}
                icon="close"
                tone={colors.muted}
                onPress={() => setSelectedRoute(null)}
              />
            </View>
          </PremiumPanel>
        ) : null}

        {filtered.length === 0 && fetchState !== 'loading' ? (
          <StateNotice
            icon="bus"
            title={t('busScreen.emptyTitle')}
            body={t('busScreen.emptyBody')}
            tone={colors.muted}
          />
        ) : null}

        {filtered.map(route => (
          <View key={route.id}>
            <RoutePreview
              from={`${route.from} ${route.departure}`}
              to={`${route.to}${route.arrivalEstimate ? ` ~${route.arrivalEstimate}` : ''}`}
              eta={`${route.seats} مقاعد`}
              distance={`${route.priceJod} JOD`}
              tone={booked === route.id ? colors.green : colors.teal}
            />
            {!selectedRoute && (
              <PrimaryButton
                label={booked === route.id ? `محجوز - ${route.from} → ${route.to}` : `احجز · ${route.operator} · ${route.from} → ${route.to} ${route.departure}`}
                icon={booked === route.id ? 'checkmark-circle' : 'bus'}
                tone={booked === route.id ? colors.green : colors.blue}
                onPress={() => setSelectedRoute(route)}
                testID={`book-route-${route.id}`}
              />
            )}
          </View>
        ))}

        <InfoCard
          icon="time"
          title="حجز بدون إنترنت"
          body="حجوزات الباص بتنحفظ محلياً بدون إنترنت وبتتزامن تلقائياً لما يرجع الاتصال."
          tone={colors.amber}
        />
        <InfoCard
          icon="shield-checkmark"
          title="مشغلون موثقون"
          body="الخطوط مأخوذة من JETT ومشغلين أردنيين مرخصين عبر API مباشر."
          tone={colors.green}
        />
      </ScrollView>
    </ScreenShell>
  );
});

const styles = StyleSheet.create({
  scroll: { gap: spacing.lg, paddingBottom: spacing.xxl },
  statusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'space-between' },
  metrics: { flexDirection: 'row', gap: spacing.sm },
  searchRow: { flexDirection: 'row', gap: spacing.sm, alignItems: 'center' },
  searchPanel: { flex: 1, padding: 0 },
  input: {
    backgroundColor: colors.surfaceAlt,
    borderColor: colors.line,
    borderRadius: radii.lg,
    borderWidth: 1,
    color: colors.ink,
    fontSize: 16,
    fontWeight: '700',
    minHeight: 54,
    paddingHorizontal: spacing.md,
  },
  bookRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md, flexWrap: 'wrap' },
});

export default BusScreen;
