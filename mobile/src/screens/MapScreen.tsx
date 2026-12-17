import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { ActivityIndicator, FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_DEFAULT } from 'react-native-maps';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';

import {
  InfoCard,
  PremiumPanel,
  PrimaryButton,
  ScreenShell,
  SectionHeader,
  StatusPill,
} from '../components/MobilePrimitives';
import { apiClient } from '../lib/api';
import type { RootStackParamList } from '../navigation/types';
import { colors, radii, spacing } from '../theme';

type CityId = 'amman' | 'irbid' | 'zarqa' | 'aqaba' | 'salt' | 'karak' | 'mafraq' | 'jerash' | 'madaba' | 'ramtha';

interface CityNode {
  id: CityId;
  name: string;
  shortName: string;
  latitude: number;
  longitude: number;
  isCapital: boolean;
  region: 'north' | 'central' | 'south';
}

interface LiveCorridor {
  id: string;
  from: string;
  to: string;
  priceJod: number;
  demand: number;
  seatsTotal: number;
  seatsBooked: number;
}

const JORDAN_CITIES: CityNode[] = [
  { id: 'amman', name: 'Amman', shortName: 'AMM', latitude: 31.9539, longitude: 35.9106, isCapital: true, region: 'central' },
  { id: 'irbid', name: 'Irbid', shortName: 'IRB', latitude: 32.5568, longitude: 35.8469, isCapital: false, region: 'north' },
  { id: 'zarqa', name: 'Zarqa', shortName: 'ZAR', latitude: 32.0728, longitude: 36.088, isCapital: false, region: 'central' },
  { id: 'aqaba', name: 'Aqaba', shortName: 'AQJ', latitude: 29.5321, longitude: 35.0063, isCapital: false, region: 'south' },
  { id: 'salt', name: 'As-Salt', shortName: 'SLT', latitude: 32.0392, longitude: 35.7272, isCapital: false, region: 'central' },
  { id: 'karak', name: 'Al-Karak', shortName: 'KRK', latitude: 31.1853, longitude: 35.7048, isCapital: false, region: 'south' },
  { id: 'mafraq', name: 'Mafraq', shortName: 'MFQ', latitude: 32.3429, longitude: 36.208, isCapital: false, region: 'north' },
  { id: 'jerash', name: 'Jerash', shortName: 'JRS', latitude: 32.2747, longitude: 35.8961, isCapital: false, region: 'north' },
  { id: 'madaba', name: 'Madaba', shortName: 'MDB', latitude: 31.7197, longitude: 35.7939, isCapital: false, region: 'central' },
  { id: 'ramtha', name: 'Ar-Ramtha', shortName: 'RMT', latitude: 32.5587, longitude: 36.0069, isCapital: false, region: 'north' },
];

const INITIAL_REGION = {
  latitude: 31.4,
  longitude: 35.8,
  latitudeDelta: 3.6,
  longitudeDelta: 2.2,
};

function findCityCoord(cityName: string): CityNode | undefined {
  const norm = cityName.toLowerCase();
  return JORDAN_CITIES.find(c => norm.includes(c.name.toLowerCase()) || norm.includes(c.id));
}

const MapScreen = React.memo(function MapScreen() {
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { t } = useLanguage();
  const [selectedCity, setSelectedCity] = useState<CityNode>(JORDAN_CITIES[0]);
  const [corridors, setCorridors] = useState<LiveCorridor[]>([]);
  const [openTripCount, setOpenTripCount] = useState<number>(0);
  const [loading, setLoading] = useState(true);

  const loadNetworkData = useCallback(async () => {
    setLoading(true);
    try {
      const [snapshotRes, tripsRes] = await Promise.allSettled([
        apiClient.get<{ corridors?: LiveCorridor[] }>('mobility-os/public-snapshot'),
        apiClient.get<Array<Record<string, unknown>>>('trips?limit=50'),
      ]);

      if (snapshotRes.status === 'fulfilled' && Array.isArray(snapshotRes.value.data?.corridors)) {
        setCorridors(snapshotRes.value.data.corridors);
      }
      if (tripsRes.status === 'fulfilled' && Array.isArray(tripsRes.value.data)) {
        setOpenTripCount(tripsRes.value.data.length);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadNetworkData();
  }, [loadNetworkData]);

  const activeCorridors = useMemo(
    () =>
      corridors.filter(
        c =>
          c.from.toLowerCase().includes(selectedCity.name.toLowerCase()) ||
          c.to.toLowerCase().includes(selectedCity.name.toLowerCase()),
      ),
    [corridors, selectedCity.name],
  );

  return (
    <ScreenShell testID="map-screen">
      <FlatList<LiveCorridor>
        data={activeCorridors}
        keyExtractor={(c: LiveCorridor) => c.id}
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={
          <>
            <View style={styles.headerRow}>
              <StatusPill label={loading ? 'جاري التحديث...' : `${corridors.length} محور نشط`} tone={colors.teal} icon="git-network" />
              <StatusPill label={`${openTripCount} رحلة مفتوحة`} tone={colors.blue} icon="car" />
            </View>

            <SectionHeader
              eyebrow="خريطة الأردن الحية"
              title="شبكة النقل والمحاور"
              body="استعرض خطوط التنقل المشتركة مباشرة واختر المدينة لعرض الرحلات المتاحة."
            />

            <PremiumPanel style={styles.mapPanel}>
              <View style={styles.mapContainer}>
                <MapView
                  provider={PROVIDER_DEFAULT}
                  style={styles.map}
                  initialRegion={INITIAL_REGION}
                  testID="jordan-native-map"
                >
                  {corridors.map(corridor => {
                    const fromCoord = findCityCoord(corridor.from);
                    const toCoord = findCityCoord(corridor.to);
                    if (!fromCoord || !toCoord) return null;
                    return (
                      <Polyline
                        key={corridor.id}
                        coordinates={[
                          { latitude: fromCoord.latitude, longitude: fromCoord.longitude },
                          { latitude: toCoord.latitude, longitude: toCoord.longitude },
                        ]}
                        strokeColor={corridor.demand >= 70 ? colors.amber : colors.teal}
                        strokeWidth={corridor.demand >= 70 ? 4 : 2.5}
                      />
                    );
                  })}

                  {JORDAN_CITIES.map(city => (
                    <Marker
                      key={city.id}
                      coordinate={{ latitude: city.latitude, longitude: city.longitude }}
                      title={city.name}
                      description={`${city.shortName} • ${city.region}`}
                      pinColor={selectedCity.id === city.id ? colors.gold : city.isCapital ? colors.teal : colors.blue}
                      onPress={() => setSelectedCity(city)}
                    />
                  ))}
                </MapView>
                {loading && (
                  <View style={styles.mapOverlayBadge}>
                    <ActivityIndicator size="small" color={colors.teal} />
                  </View>
                )}
              </View>

              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.cityChips}>
                {JORDAN_CITIES.map(city => {
                  const active = city.id === selectedCity.id;
                  return (
                    <Pressable
                      key={city.id}
                      onPress={() => setSelectedCity(city)}
                      style={[styles.cityChip, active && styles.cityChipActive]}
                    >
                      <Text style={[styles.cityChipText, active && styles.cityChipTextActive]}>
                        {city.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </PremiumPanel>

            <View style={styles.cityHeader}>
              <View>
                <Text style={styles.cityTitle}>{selectedCity.name} ({selectedCity.shortName})</Text>
                <Text style={styles.citySubtitle}>{activeCorridors.length} محاور مرتبطة من الشبكة المباشرة</Text>
              </View>
              <PrimaryButton
                label="تحديث"
                variant="outline"
                tone={colors.teal}
                onPress={() => void loadNetworkData()}
              />
            </View>
          </>
        }
        ListEmptyComponent={
          <InfoCard
            icon="navigate"
            title="استكشف الرحلات المتاحة"
            body={`ابحث مباشرة عن رحلات الركاب أو الطرود المتجهة من وإلى ${selectedCity.name}.`}
            tone={colors.blue}
          />
        }
        renderItem={({ item: c }: { item: LiveCorridor }) => (
          <View style={styles.corridorRow}>
            <View style={styles.corridorLeft}>
              <Ionicons name="swap-horizontal" size={18} color={colors.teal} />
              <View>
                <Text style={styles.corridorTitle}>{c.from} ↔ {c.to}</Text>
                <Text style={styles.corridorMeta}>الطلب {c.demand}% • المقاعد المحجوزة {c.seatsBooked}/{c.seatsTotal}</Text>
              </View>
            </View>
            <Text style={styles.corridorPrice}>{c.priceJod.toFixed(1)} JOD</Text>
          </View>
        )}
        ListFooterComponent={
          <PrimaryButton
            label={`البحث والحجز في ${selectedCity.name}`}
            icon="search"
            tone={colors.teal}
            onPress={() => navigation.navigate('AdvancedSearch')}
            testID="map-search-corridor-btn"
          />
        }
      />
    </ScreenShell>
  );
});

const styles = StyleSheet.create({
  scroll: { gap: spacing.md, paddingBottom: spacing.xxl },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  mapPanel: { padding: spacing.xs, gap: spacing.sm },
  mapContainer: { height: 320, borderRadius: radii.lg, overflow: 'hidden', position: 'relative' },
  map: { flex: 1 },
  mapOverlayBadge: {
    position: 'absolute',
    top: spacing.sm,
    right: spacing.sm,
    backgroundColor: 'rgba(15,23,42,0.85)',
    padding: 8,
    borderRadius: radii.pill,
  },
  cityChips: { gap: spacing.xs, paddingHorizontal: spacing.xs, paddingVertical: 4 },
  cityChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  cityChipActive: { borderColor: colors.teal, backgroundColor: `${colors.teal}22` },
  cityChipText: { fontSize: 12, fontWeight: '700', color: colors.textMuted },
  cityChipTextActive: { color: colors.teal },
  cityHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.sm },
  cityTitle: { fontSize: 18, fontWeight: '800', color: colors.ink },
  citySubtitle: { fontSize: 12, color: colors.textMuted, marginTop: 2 },
  corridorRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  corridorLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flex: 1 },
  corridorTitle: { fontSize: 14, fontWeight: '700', color: colors.ink },
  corridorMeta: { fontSize: 12, color: colors.textMuted },
  corridorPrice: { fontSize: 14, fontWeight: '800', color: colors.teal },
});

export default MapScreen;
